/**
 * src/intelligence/robust.ts — quantile / regime scenario analysis (Phase 4).
 *
 * ## Why this is different from `scenario.ts`
 *
 * `scenario.ts` answers "what if I type a different number". That is a
 * *sensitivity* tool: it perturbs one input and shows the delta. It cannot
 * answer "how wrong can this plan be, and how do I choose between plans under
 * that uncertainty".
 *
 * This module answers the decision-theoretic question. For each product it
 * builds a fixed **quantile lattice** from the observed demand distribution:
 * the low regime sells the p10 daily rate, the base regime the expected rate,
 * the high regime p90. The engine is re-run per regime, so each regime is a
 * complete, internally consistent plan rather than one perturbed number.
 *
 * ## Determinism
 *
 * The lattice comes from nearest-rank selection over an already-sorted integer
 * series: no sampling, no seeds, no interpolation, no clock. Fixed regimes in a
 * fixed order. The same snapshot always produces the same lattice and the same
 * per-scenario plan hashes.
 *
 * ## Honesty rules
 *
 *   - A product with no variance evidence (no sales, or fewer than two selling
 *     days) gets **no** low/high regime. It is never assigned an invented
 *     upside; it appears only in the base scenario.
 *   - Regimes are demand-only. Cost, price and lead time stay at their recorded
 *     values, and the report says so.
 *   - Regret is computed **per product**, comparing that product's action value
 *     across regimes. Summing regret across products would add incomparable
 *     scales and is deliberately not done.
 *   - The scenario "value" is the engine's own signed positioning figure, and
 *     its definition is stated in `assumptions`. It is not a profit forecast.
 */

import { SYSTEM_CONFIG } from './config';
import { quantileNearestRank, roundHalfUp } from './decimal';
import { generatePlan } from './plan';
import type { MoneySummary } from './metricDictionary';
import { buildSnapshot, type SnapshotInput } from './snapshot';
import type { InventoryPlan, InventoryPlanAction, ResolvedRuleConfig } from './types';

export type Regime = 'low' | 'base' | 'high';

/** Fixed regime order. Never derived from time or input order. */
export const REGIMES: readonly Regime[] = ['low', 'base', 'high'];

/** Quantile used for the low and high demand regimes. */
export const SCENARIO_QUANTILE = 0.1;

export interface LatticePoint {
  productId: string;
  productName: string;
  regime: Regime;
  /** Daily rate this scenario plans against, micro-units/day. */
  dailyRateMicro: number;
  /** The product's measured rate, for comparison. */
  baseRateMicro: number;
  /** True when the rate came from the observed series (low/high only). */
  derivedFromSeries: boolean;
}

export interface RegimeResult {
  regime: Regime;
  planHash: string;
  actionsProposed: number;
  inventoryValueAtRiskCents: number;
  money: MoneySummary;
  /** Signed positioning value; see `assumptions[3]`. */
  scenarioValueCents: number;
  actionsAdded: string[];
  actionsRemoved: string[];
}

export interface ProductRegret {
  productId: string;
  productName: string;
  /**
   * Worst-case shortfall versus the best achievable value for this product
   * across the regimes, in cents. 0 = this plan was best in every scenario.
   */
  maxRegretCents: number;
  worstRegime: Regime;
  /** Value the plan achieves per regime, for this product. */
  valueByRegime: Record<Regime, number>;
}

export interface RobustReport {
  analysisDate: string;
  scenarios: Record<Regime, RegimeResult>;
  /** Per-product regret, worst first. */
  regrets: ProductRegret[];
  /** Equal-weighted mean scenario value across the three regimes. */
  expectedValueCents: number;
  /** Largest per-product regret found. */
  worstCaseRegretCents: number;
  /** Number of products that received a derived low/high regime. */
  productsWithLattice: number;
  lattice: LatticePoint[];
  assumptions: string[];
  notes: string[];
}

/**
 * Per-action value used for regret comparisons.
 *
 * `netBenefitCents` is negative for a markdown (recovery minus book value) and
 * zero for a hold, so it ranks actions on one axis. Recovery is added back
 * scaled by the risk the action leaves exposed, which keeps the sign meaningful:
 * an action that recovers value scores higher, and one that leaves stock at risk
 * scores lower.
 */
function actionValueCents(action: InventoryPlanAction): number {
  return action.financial.netBenefitCents + action.financial.potentialRecoveryCents;
}

/**
 * Builds the regime lattice from the snapshot's own demand metrics.
 *
 * The snapshot is the authority: it already applied censoring, so quantiles come
 * from selling days only and a product that was simply unavailable is not
 * mistaken for one with volatile demand.
 */
export function buildLattice(
  snapshotProducts: ReadonlyArray<{
    id: string;
    name: string;
    demand: { expectedDailyRateMicro: number; sellingSeriesMilli: number[]; stdDevDailyMilli: number };
  }>,
): LatticePoint[] {
  const points: LatticePoint[] = [];
  const ordered = [...snapshotProducts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const product of ordered) {
    const baseRateMicro = product.demand.expectedDailyRateMicro;
    const series = product.demand.sellingSeriesMilli;
    const hasEvidence = series.length >= 2 && product.demand.stdDevDailyMilli > 0;

    points.push({
      productId: product.id,
      productName: product.name,
      regime: 'base',
      dailyRateMicro: baseRateMicro,
      baseRateMicro,
      derivedFromSeries: false,
    });
    if (!hasEvidence) continue;

    const sorted = [...series].sort((a, b) => a - b);
    const lowUnits = quantileNearestRank(sorted, SCENARIO_QUANTILE);
    const highUnits = quantileNearestRank(sorted, 1 - SCENARIO_QUANTILE);
    // milli-units/day -> micro-units/day
    const toMicro = (milli: number) => roundHalfUp(milli * 1000);

    points.push({
      productId: product.id,
      productName: product.name,
      regime: 'low',
      dailyRateMicro: toMicro(lowUnits),
      baseRateMicro,
      derivedFromSeries: true,
    });
    points.push({
      productId: product.id,
      productName: product.name,
      regime: 'high',
      dailyRateMicro: toMicro(highUnits),
      baseRateMicro,
      derivedFromSeries: true,
    });
  }
  return points;
}

export interface RobustOptions {
  analysisDate: string;
  timezone?: string;
  tenantId?: string;
  createdBy?: string;
  config?: ResolvedRuleConfig;
}

function summarise(plan: InventoryPlan): Omit<RegimeResult, 'regime' | 'actionsAdded' | 'actionsRemoved'> {
  return {
    planHash: plan.planHash,
    actionsProposed: plan.summary.actionsProposed,
    inventoryValueAtRiskCents: plan.summary.totalInventoryValueAtRiskCents,
    // Grouped by kind: this used to be one number mixing revenue, profit,
    // cash back and book value. See metricDictionary.ts.
    money: plan.summary.money,
    scenarioValueCents: plan.actions.reduce((sum, action) => sum + actionValueCents(action), 0),
  };
}

/**
 * Runs the engine under every regime and reports plan quality plus regret.
 * Nothing is persisted: this is analysis, always.
 */
export function runRobustAnalysis(data: SnapshotInput, options: RobustOptions): RobustReport {
  const { analysisDate } = options;

  // One snapshot for the lattice; the same date everything else uses.
  const baseSnapshot = buildSnapshot(data, analysisDate, options.config ?? defaultConfig());
  const lattice = buildLattice(baseSnapshot.products);

  const overridesByRegime: Record<Regime, Record<string, number>> = { low: {}, base: {}, high: {} };
  for (const point of lattice) {
    if (point.regime === 'base') continue;
    overridesByRegime[point.regime][point.productId] = point.dailyRateMicro;
  }

  const plans: Record<Regime, InventoryPlan> = {} as Record<Regime, InventoryPlan>;
  for (const regime of REGIMES) {
    const overrides = overridesByRegime[regime];
    plans[regime] = generatePlan({
      data: Object.keys(overrides).length ? { ...data, demandRateOverrides: overrides } : data,
      analysisDate,
      tenantId: options.tenantId ?? 'robust',
      createdBy: options.createdBy ?? 'robust',
      planId: `robust-${regime}-${analysisDate}`,
      timezone: options.timezone,
      configPolicy: undefined,
    });
  }

  const baseIds = new Set(plans.base.actions.map((action) => action.id));
  const scenarios = {} as Record<Regime, RegimeResult>;
  for (const regime of REGIMES) {
    const plan = plans[regime];
    const summary = summarise(plan);
    const ids = new Set(plan.actions.map((action) => action.id));
    scenarios[regime] = {
      regime,
      ...summary,
      actionsAdded: [...ids].filter((id) => !baseIds.has(id)).sort(),
      actionsRemoved: [...baseIds].filter((id) => !ids.has(id)).sort(),
    };
  }

  // ---------------------------------------------------------------------
  // True minimax regret: a 3x3 cross-evaluation.
  //
  // Each candidate plan is evaluated under EACH regime, not only its own. An
  // earlier version compared each regime's plan only against its own outcome,
  // which measures how much value varies between scenarios — not regret. Regret
  // requires asking "if demand turns out to be X, how much worse is the decision
  // I am holding than the best decision I could have held?".
  //
  // A plan's actions are matched across regimes by (productId, actionType),
  // which is stable when only the demand rate changes; an action that no longer
  // applies under a regime contributes nothing.
  // ---------------------------------------------------------------------
  const valueUnder = (plan: InventoryPlan, regime: Regime): Map<string, number> => {
    const source = plans[regime];
    const byKey = new Map<string, InventoryPlanAction>();
    for (const action of source.actions) byKey.set(`${action.productId}|${action.actionType}`, action);

    const out = new Map<string, number>();
    for (const productId of new Set(plan.actions.map((action) => action.productId))) {
      let total = 0;
      for (const action of plan.actions) {
        if (action.productId !== productId) continue;
        const match = byKey.get(`${action.productId}|${action.actionType}`);
        if (match) total += actionValueCents(match);
      }
      out.set(productId, total);
    }
    return out;
  };

  const matrix = {} as Record<Regime, Map<string, number>>;
  for (const regime of REGIMES) matrix[regime] = valueUnder(plans.base, regime);

  const productIds = [...new Set(lattice.map((point) => point.productId))].sort();
  const regrets: ProductRegret[] = [];
  for (const productId of productIds) {
    const valueByRegime = {} as Record<Regime, number>;
    for (const regime of REGIMES) valueByRegime[regime] = matrix[regime].get(productId) ?? 0;

    // Worst case over regimes of (best achievable for that regime − what this
    // plan achieves under it). The "best achievable" is the maximum across the
    // three candidate plans evaluated under the same regime.
    let worstRegret = 0;
    let worstRegime: Regime = 'base';
    for (const regime of REGIMES) {
      const candidates = REGIMES.map((candidatePlanRegime) => {
        const evaluated = valueUnder(plans[candidatePlanRegime], regime);
        return evaluated.get(productId) ?? 0;
      });
      const bestForRegime = Math.max(...candidates, 0);
      const regret = bestForRegime - valueByRegime[regime];
      if (regret > worstRegret) {
        worstRegret = regret;
        worstRegime = regime;
      }
    }
    if (worstRegret > 0) {
      const name = lattice.find((point) => point.productId === productId)?.productName ?? productId;
      regrets.push({ productId, productName: name, maxRegretCents: worstRegret, worstRegime, valueByRegime });
    }
  }
  regrets.sort(
    (a, b) => b.maxRegretCents - a.maxRegretCents || (a.productId < b.productId ? -1 : 1),
  );

  const values = REGIMES.map((regime) => scenarios[regime].scenarioValueCents);
  const expectedValueCents = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

  const productsWithLattice = new Set(
    lattice.filter((point) => point.derivedFromSeries).map((point) => point.productId),
  ).size;

  const assumptions = [
    'Regimes are demand-only scenarios: cost, selling price and lead time are held at their recorded values.',
    `Low and high regimes plan against the ${SCENARIO_QUANTILE * 100}th and ${(1 - SCENARIO_QUANTILE) * 100}th percentile of each product's observed selling-day demand; the base regime uses the expected rate.`,
    'Scenario value = netBenefit + potentialRecovery summed over the chosen actions. It ranks actions on one axis; it is not a profit forecast.',
    'The three regimes are weighted equally when reporting an expected value: a stated convention, not a probability estimate.',
    'Products without variance evidence appear only in the base regime; no upside is invented for them.',
  ];

  const notes: string[] = [];
  if (productsWithLattice === 0) {
    notes.push(
      'No product had enough demand history to build low/high regimes, so all three scenarios equal the base plan. This is a statement about the data, not about risk.',
    );
  }
  if (productsWithLattice > 0 && regrets.length === 0) {
    notes.push('The selection does not change across regimes for any product, so regret is zero everywhere.');
  }
  if (regrets.length > 0) {
    notes.push(
      `${regrets.length} product(s) would have been better served by a different choice under at least one regime; the worst is ${regrets[0].productName}.`,
    );
  }

  return {
    analysisDate,
    scenarios,
    regrets,
    expectedValueCents,
    worstCaseRegretCents: regrets.length ? regrets[0].maxRegretCents : 0,
    productsWithLattice,
    lattice,
    assumptions,
    notes,
  };
}


/** Default config, so callers cannot silently run without one. */
function defaultConfig(): ResolvedRuleConfig {
  return SYSTEM_CONFIG;
}
