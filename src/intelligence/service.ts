/**
 * src/intelligence/service.ts — plan entry points shared by every caller.
 *
 * The engine itself (`plan.ts`) is pure and synchronous. This module holds the
 * small amount of glue that used to live only inside the REST handler, so the
 * HTTP route and the agent's intelligence tools produce *identical* plans from
 * identical data instead of drifting apart over time.
 *
 * Determinism note: `analysisDate` is always supplied by the caller. This module
 * never reads the clock, so the same data + date + config yields the same plan
 * hash through either entry point.
 */

import { generatePlan, type PlanBuildInput } from './plan';
import { runScenario } from './scenario';
import { originLattice, runBacktest, type BacktestOptions, type BacktestReport } from './backtest';
import { runRobustAnalysis, type RobustReport } from './robust';
import { buildSnapshot } from './snapshot';
import { SYSTEM_CONFIG } from './config';
import {
  fitElasticities,
  type ElasticityRejection,
} from './pricing';
import type { InventoryPlan, ScenarioRequest, ScenarioResult } from './types';

/** The slice of the app store the planner needs (all optional-safe). */
export interface PlanningData {
  products?: unknown;
  stockOutInvoices?: unknown;
  purchaseInvoices?: unknown;
  returns?: unknown;
  movements?: unknown;
}

export interface BuildPlanOptions {
  tenantId: string;
  createdBy: string;
  planId: string;
  analysisDate: string;
  timezone?: string;
}

/** Adapts loose app-store collections into the engine's typed snapshot input. */
export function toPlanInput(data: PlanningData, options: BuildPlanOptions): PlanBuildInput {
  const source = data as Record<string, unknown>;
  return {
    data: {
      products: (source.products as PlanBuildInput['data']['products']) || [],
      stockOutInvoices: (source.stockOutInvoices as PlanBuildInput['data']['stockOutInvoices']) || [],
      purchaseInvoices: (source.purchaseInvoices as PlanBuildInput['data']['purchaseInvoices']) || [],
      returns: (source.returns as PlanBuildInput['data']['returns']) || [],
      movements: (source.movements as PlanBuildInput['data']['movements']) || [],
    },
    analysisDate: options.analysisDate,
    timezone: options.timezone,
    tenantId: options.tenantId,
    createdBy: options.createdBy,
    planId: options.planId,
  };
}

/**
 * Computes a plan in memory. Nothing is persisted — persistence stays an
 * explicit, authorized concern of the REST handler.
 */
export function computePlan(data: PlanningData, options: BuildPlanOptions): InventoryPlan {
  return generatePlan(toPlanInput(data, options));
}

/** Runs a hypothetical scenario over the same data. Always non-persisted. */
export function computeScenario(
  data: PlanningData,
  request: ScenarioRequest,
  options: BuildPlanOptions,
  basePlan: InventoryPlan | null = null,
): ScenarioResult {
  return runScenario(request, toPlanInput(data, options), basePlan, options.planId);
}

/** One-line, UI-safe summary of a plan used by the agent and the plan list. */
export function planSummaryOf(plan: InventoryPlan) {
  return {
    id: plan.id,
    createdAt: plan.createdAt,
    analysisDate: plan.analysisDate,
    planHash: plan.planHash,
    snapshotHash: plan.snapshotHash,
    status: plan.status,
    rulesetVersion: plan.rulesetVersion,
    algorithmVersion: plan.algorithmVersion,
    calculationVersion: plan.calculationVersion,
    configurationVersion: plan.configurationVersion,
    summary: plan.summary,
  };
}

/**
 * Walk-forward evaluation of the engine over the tenant's own history.
 *
 * This is the only honest answer to "are these decisions good?" — it replays the
 * planner at past origins and scores it against what actually happened. Pure and
 * clock-free: pass the origins explicitly.
 */
export function computeBacktest(
  data: PlanningData,
  options: { origins?: string[]; endDate: string; originCount?: number; stepDays?: number; horizonDays?: number },
): BacktestReport {
  const origins =
    options.origins && options.origins.length > 0
      ? options.origins
      : originLattice(options.endDate, options.originCount ?? 6, options.stepDays ?? 30);
  const backtestOptions: BacktestOptions = {
    origins,
    horizonDays: options.horizonDays,
  };
  return runBacktest(toPlanInput(data, {
    tenantId: 'backtest',
    createdBy: 'backtest',
    planId: 'backtest',
    analysisDate: options.endDate,
  }).data, backtestOptions);
}

/**
 * Quantile/regime analysis: re-plans under low/base/high demand regimes and
 * reports per-product minimax regret. Non-persisted analysis.
 */
export function computeRobustAnalysis(
  data: PlanningData,
  options: { analysisDate: string; timezone?: string; tenantId?: string; createdBy?: string },
): RobustReport {
  return runRobustAnalysis(
    toPlanInput(data, {
      tenantId: options.tenantId ?? 'robust',
      createdBy: options.createdBy ?? 'robust',
      planId: 'robust',
      analysisDate: options.analysisDate,
      timezone: options.timezone,
    }).data,
    { analysisDate: options.analysisDate, timezone: options.timezone },
  );
}

/**
 * Price-elasticity analysis: fit each product's own-price elasticity from the
 * realised weekly prices in the data and report the frozen coefficients.
 *
 * Non-persisted, like the backtest and regime analysis. The point of returning
 * the *rejections* as well as the fits is that "no elasticity available" is a
 * fact the user deserves to see — an absent coefficient must never be silently
 * rendered as "price doesn't matter".
 */
export function computePriceElasticity(
  data: PlanningData,
  options: { analysisDate: string; timezone?: string; minimumBuckets?: number; minimumR2?: number },
): ElasticityReport {
  const input = toPlanInput(data, {
    tenantId: 'pricing',
    createdBy: 'pricing',
    planId: 'pricing',
    analysisDate: options.analysisDate,
    timezone: options.timezone,
  });
  const snapshot = buildSnapshot(input.data, options.analysisDate, SYSTEM_CONFIG);
  const { fits, rejections } = fitElasticities(snapshot.priceBuckets, {
    minimumBuckets: options.minimumBuckets ?? SYSTEM_CONFIG.pricing.minimumBuckets,
    minimumR2: options.minimumR2 ?? SYSTEM_CONFIG.pricing.minimumR2,
  });
  const products = snapshot.products
    .filter(product => fits.has(product.id) || rejections.has(product.id))
    .map(product => {
      const fit = fits.get(product.id);
      const rejection = rejections.get(product.id);
      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        elasticity: fit ? fit.elasticity : null,
        r2: fit ? fit.r2 : null,
        observations: fit ? fit.observations : (rejection ? null : 0),
        dataHash: fit ? fit.dataHash : null,
        rejection: rejection ? rejection.rejection : null,
        reason: rejection ? rejection.reason : fit ? `fitted over ${fit.observations} weekly buckets, r² ${fit.r2}` : 'not enough price history',
      };
    });
  return {
    analysisDate: options.analysisDate,
    priceBuckets: snapshot.priceBuckets.length,
    products,
    fitted: fits.size,
    rejected: rejections.size,
    capabilityAvailable: fits.size > 0,
    assumptions: [
      'Elasticity is fitted on this product\'s own realised weekly prices only; no cross-product or competitor prices are observed.',
      'A rejected fit is reported as a rejection, never replaced by a default elasticity.',
      'Weekly buckets weight each observation by its revenue, so an almost empty week cannot dominate the slope.',
    ],
    notes: [
      fits.size > 0
        ? `${fits.size} product(s) have a credible own-price elasticity; markdowns for those products are modelled rather than assumed.`
        : 'No product has enough price variation for an elasticity; every markdown will be reported as an assumption.',
    ],
  };
}

export interface ProductElasticityReport {
  productId: string;
  productName: string;
  sku: string;
  elasticity: number | null;
  r2: number | null;
  observations: number | null;
  dataHash: number | null;
  rejection: ElasticityRejection | null;
  reason: string;
}

export interface ElasticityReport {
  analysisDate: string;
  priceBuckets: number;
  products: ProductElasticityReport[];
  fitted: number;
  rejected: number;
  capabilityAvailable: boolean;
  assumptions: string[];
  notes: string[];
}
