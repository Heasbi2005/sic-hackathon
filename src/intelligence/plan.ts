/**
 * Plan orchestrator — runs the deterministic pipeline and records a stage log.
 * The stage log is produced by the actual execution; nothing is pre-scripted.
 */

import {
  ALGORITHM_VERSION,
  CALCULATION_VERSION,
  NUMERIC_PRECISION,
  RULESET_VERSION,
  mergeConfigs,
  resolveConfig,
  resolveProductConfig,
  validateConfig,
  type ConfigPolicy,
  type DeepPartialConfig,
} from './config';
import { canonicalJson, compareIds, formatQty, moneyForQuantity, stableHash } from './decimal';
import { stableHashStrong } from './hashing';
import { computeProductMetrics } from './metrics';
import { summarizeMoney } from './metricDictionary';
import {
  allocateFindingQuantities,
  generateCandidates,
  materializeAction,
  selectCandidateEntries,
} from './actions';
import { comparePriority } from './priority';
import { evaluateRules } from './rules';
import { fitElasticities } from './pricing';
import {
  buildSnapshot,
  daysBetween,
  type InventorySnapshot,
  type SnapshotInput,
} from './snapshot';
import type {
  ConditionType,
  DataQualityWarning,
  InventoryPlan,
  InventoryPlanAction,
  PlanSummary,
  ResolvedRuleConfig,
  StageRecord,
} from './types';

export interface PlanBuildInput {
  data: SnapshotInput;
  analysisDate: string;
  timezone?: string;
  tenantId: string;
  createdBy: string;
  planId: string;
  configPolicy?: ConfigPolicy;
}

interface StageRunner {
  stages: StageRecord[];
  run<T>(stage: string, fn: () => T, detail: (result: T) => string): T;
}

function createStageRunner(): StageRunner {
  const stages: StageRecord[] = [];
  return {
    stages,
    run<T>(stage: string, fn: () => T, detail: (result: T) => string): T {
      const started = Date.now();
      try {
        const result = fn();
        stages.push({ stage, status: 'completed', durationMs: Date.now() - started, detail: detail(result) });
        return result;
      } catch (error) {
        stages.push({
          stage,
          status: 'failed',
          durationMs: Date.now() - started,
          detail: error instanceof Error ? error.message.slice(0, 300) : 'unknown error',
        });
        throw error;
      }
    },
  };
}

const CONDITION_ORDER: Record<ConditionType, number> = {
  expired_stock: 0,
  expiry_risk: 1,
  replenishment_shortage: 2,
  overstock: 3,
  slow_moving: 4,
  dead_stock: 5,
  margin_floor_breach: 6,
  warehouse_imbalance: 7,
};

const UNVALIDATED_BLOCKS = [
  'demand',
  'inventory',
  'replenishment',
  'expiry',
  'pricing',
  'margin',
  'financial',
] as const;

function validateConfigOrThrow(
  config: ResolvedRuleConfig,
  policy?: ConfigPolicy,
): ResolvedRuleConfig {
  const problems = validateConfig(config);
  if (problems.length) throw new Error(`Invalid rules configuration: ${problems.join('; ')}`);
  if (!policy) return config;

  // Per-product and per-category overrides are resolved *after* the tenant check
  // and were previously never validated, so a policy could set
  // `products.P1.replenishment.leadTimeDays = -5` (or a service level of 2) and
  // the engine would happily compute with it. Validate each override against the
  // fully-resolved config the engine will actually use.
  const check = (label: string, resolved: ResolvedRuleConfig) => {
    const issues = validateConfig(resolved);
    if (issues.length) problems.push(`${label}: ${issues.join('; ')}`);
  };
  const hasOverride = (block: unknown) =>
    !!block && typeof block === 'object' &&
    Object.keys(block as object).some(key => (UNVALIDATED_BLOCKS as readonly string[]).includes(key));

  for (const [category, override] of Object.entries(policy.categories || {})) {
    if (!override || !hasOverride(override)) continue;
    check(`category "${category}"`, resolveProductConfig(policy, category, ''));
  }
  for (const [productId, override] of Object.entries(policy.products || {})) {
    if (!override || !hasOverride(override)) continue;
    // The category is unknown here; validate on top of the tenant layer only, so
    // the report names the product's own invalid value rather than its
    // category's.
    check(`product "${productId}"`, mergeConfigs(config, override as DeepPartialConfig));
  }
  if (problems.length) throw new Error(`Invalid rules configuration: ${problems.join('; ')}`);
  return config;
}

function capabilityWarnings(): DataQualityWarning[] {
  return [
    {
      code: 'no_warehouse_dimension',
      message:
        'Stock is recorded per product, not per warehouse. Inter-warehouse transfer actions are not generated.',
      severity: 'warning',
    },
    {
      code: 'no_reservations',
      message:
        'The audited schema has no reserved/blocked stock fields. Available stock is used as recorded by the inventory engine.',
      severity: 'info',
    },
    {
      code: 'no_open_purchase_orders',
      message:
        'Outstanding purchase orders and incoming quantities are not stored. Replenishment is not netted against incoming stock.',
      severity: 'warning',
    },
    {
      code: 'no_price_elasticity',
      message:
        'No price-elasticity model exists. Discount recommendations state break-even quantities and label demand impact as unknown.',
      severity: 'info',
    },
    {
      code: 'no_supplier_return_policy',
      message:
        'Supplier return windows and policies are not stored. Supplier-return actions are disabled until configured.',
      severity: 'info',
    },
  ];
}

function summarize(actions: InventoryPlanAction[], snapshot: InventorySnapshot, warnings: DataQualityWarning[]): PlanSummary {
  const products = new Set(actions.map(action => action.productId));
  const byCondition: Record<string, number> = {};
  for (const action of actions) byCondition[action.condition] = (byCondition[action.condition] || 0) + 1;
  const expiredBatchCount = snapshot.products.reduce(
    (sum, product) => sum + product.batches.filter(batch => batch.daysRemaining !== null && batch.daysRemaining < 0).length,
    0,
  );
  return {
    productsAnalyzed: snapshot.totals.productsAnalyzed,
    productsRequiringAttention: products.size,
    criticalIssues: actions.filter(action => action.priority.class === 'critical').length,
    actionsProposed: actions.length,
    actionsByCondition: byCondition,
    totalInventoryValueAtRiskCents: actions.reduce(
      (sum, action) => sum + action.financial.inventoryValueAtRiskCents,
      0,
    ),
    // Money is grouped by what it measures, never summed across kinds.
    money: summarizeMoney(actions),
    totalNetBenefitCents: actions.reduce((sum, action) => sum + action.financial.netBenefitCents, 0),
    dataQualityWarnings: warnings.length,
    expiredBatchCount,
    batchesAnalyzed: snapshot.totals.batchesAnalyzed,
  };
}

export function assertPlanInvariants(plan: InventoryPlan): void {
  const actionIds = new Set<string>();
  for (const action of plan.actions) {
    if (actionIds.has(action.id)) throw new Error(`Duplicate action id ${action.id}`);
    actionIds.add(action.id);
    if (action.proposedQuantityMilli !== null && action.proposedQuantityMilli < 0) {
      throw new Error(`Negative quantity on action ${action.id}`);
    }
    if (
      action.proposedQuantityMilli !== null &&
      action.proposedQuantityMilli > action.sourceState.productAvailableMilli &&
      !['quarantine_disposal', 'replenish', 'stop_replenishment'].includes(action.actionType)
    ) {
      throw new Error(`Action ${action.id} exceeds available stock`);
    }
    if (action.actionType === 'price_reduction') {
      if (action.proposedPriceCents === null || action.financial.minimumPriceCents === null) {
        throw new Error(`Price action ${action.id} missing price or floor`);
      }
      if (action.proposedPriceCents < action.financial.minimumPriceCents) {
        throw new Error(`Action ${action.id} violates the minimum price floor`);
      }
      if (action.proposedPriceCents > (action.financial.currentPriceCents ?? 0)) {
        throw new Error(`Action ${action.id} raises the price instead of discounting`);
      }
    }
    if (action.condition === 'expired_stock' && action.actionType === 'price_reduction') {
      throw new Error(`Action ${action.id} attempts to sell expired stock`);
    }
  }

  // Canonical allocation invariant: selected physical actions may never claim
  // more than the recorded stock, even when batch-level and product-level
  // findings refer to the same units.
  const physicalActions = plan.actions.filter(
    action =>
      action.proposedQuantityMilli !== null &&
      !['replenish', 'stop_replenishment', 'margin_review'].includes(action.actionType),
  );
  const byProduct = new Map<string, { quantity: number; available: number }>();
  const byBatch = new Map<string, { quantity: number; available: number }>();
  for (const action of physicalActions) {
    const quantity = action.proposedQuantityMilli || 0;
    const productEntry = byProduct.get(action.productId) || {
      quantity: 0,
      available: action.sourceState.productAvailableMilli,
    };
    productEntry.quantity += quantity;
    byProduct.set(action.productId, productEntry);

    if (action.batchId) {
      const key = `${action.productId}:${action.batchId}`;
      const batchEntry = byBatch.get(key) || {
        quantity: 0,
        available: Math.min(
          action.sourceState.batchRemainingMilli ?? quantity,
          action.sourceState.productAvailableMilli,
        ),
      };
      batchEntry.quantity += quantity;
      byBatch.set(key, batchEntry);
    }
  }
  for (const [productId, entry] of byProduct) {
    if (entry.quantity > entry.available) {
      throw new Error(`Allocated quantity for product ${productId} exceeds available stock`);
    }
  }
  for (const [key, entry] of byBatch) {
    if (entry.quantity > entry.available) {
      throw new Error(`Allocated quantity for batch ${key} exceeds batch availability`);
    }
  }
}

/**
 * The decision content of a plan: everything an approval is actually about.
 *
 * Deliberately excludes presentation — evidence labels, traces, assumptions and
 * the human-readable summary. Rewording an explanation must not invalidate an
 * approval, and including it meant a copy edit changed the "decision hash".
 */
export function decisionContent(plan: InventoryPlan) {
  return {
    snapshotHash: plan.snapshotHash,
    rulesetVersion: plan.rulesetVersion,
    configurationVersion: plan.configurationVersion,
    algorithmVersion: plan.algorithmVersion,
    calculationVersion: plan.calculationVersion,
    actions: [...plan.actions]
      .sort((a, b) => compareIds(a.id, b.id))
      .map(action => ({
        id: action.id,
        productId: action.productId,
        batchId: action.batchId,
        condition: action.condition,
        actionType: action.actionType,
        quantity: action.proposedQuantityMilli,
        price: action.proposedPriceCents,
        priorityClass: action.priority.class,
      })),
  };
}

/**
 * SHA-256 over the decision content. This is the value approvals reference and
 * the value `planHash` holds. Sync FNV was insufficient: an audited approval
 * backed by a 64-bit non-cryptographic hash is a weak claim.
 */
export async function computeDecisionHash(plan: InventoryPlan): Promise<string> {
  return stableHashStrong(decisionContent(plan));
}

/**
 * Fields that are BY DESIGN different on every run: wall-clock stamps and
 * measured stage durations. They are excluded from the artifact hash and listed
 * in `VOLATILE_PLAN_FIELDS` so the exclusion is a stated decision rather than a
 * hidden `delete`.
 */
export const VOLATILE_PLAN_FIELDS = ['createdAt', 'snapshotAt', 'stages', 'artifactHash', 'decisionHash', 'planHash'] as const;

/**
 * SHA-256 over the plan's DERIVED content — everything the engine computed from
 * (snapshot, config), presentation included.
 *
 * Excluding the volatile fields is what makes this a verification hash at all:
 * including `createdAt`/`snapshotAt`/`stages` meant two runs on identical inputs
 * produced different artifact hashes, so the hash could never confirm that a
 * stored record matched a recomputation. It still changes when a decision, an
 * evidence row, a trace or an assumption changes — which is what tamper-evidence
 * needs — and `decisionHash` remains the narrower identity that ignores
 * presentation.
 */
export async function computeArtifactHash(plan: InventoryPlan): Promise<string> {
  const content: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(plan)) {
    if ((VOLATILE_PLAN_FIELDS as readonly string[]).includes(key)) continue;
    content[key] = value;
  }
  return stableHashStrong(content);
}

/** Fast, synchronous identity used only to compare plans within one run. */
export function computePlanHash(plan: InventoryPlan): string {
  return stableHash({
    snapshotHash: plan.snapshotHash,
    rulesetVersion: plan.rulesetVersion,
    configurationVersion: plan.configurationVersion,
    algorithmVersion: plan.algorithmVersion,
    calculationVersion: plan.calculationVersion,
    config: plan.config,
    configPolicy: plan.configPolicy ?? null,
    actions: plan.actions.map(action => ({
      id: action.id,
      productId: action.productId,
      batchId: action.batchId,
      condition: action.condition,
      actionType: action.actionType,
      quantity: action.proposedQuantityMilli,
      price: action.proposedPriceCents,
      priority: action.priority,
      financial: action.financial,
      trace: action.calculationTrace,
      evidence: action.evidence,
      assumptions: action.assumptions,
      dataQuality: action.dataQuality,
    })),
    summary: plan.summary,
  });
}

export function generatePlan(input: PlanBuildInput): InventoryPlan {
  const stageRunner = createStageRunner();
  const timezone = input.timezone || 'Africa/Cairo';
  const tenantConfig = stageRunner.run(
    'Validate configuration',
    () => validateConfigOrThrow(resolveConfig(input.configPolicy), input.configPolicy),
    config => `${config.configVersion} (validated with no problems)`,
  );

  const snapshot = stageRunner.run(
    'Read and validate inventory snapshot',
    () =>
      buildSnapshot(
        input.configPolicy ? { ...input.data, configPolicy: input.configPolicy } : input.data,
        input.analysisDate,
        tenantConfig,
        timezone,
      ),
    value =>
      `${value.totals.productsAnalyzed} products, ${value.totals.batchesAnalyzed} batches, ${value.warnings.length} data warnings`,
  );

  // LEARN → FREEZE. Fit the elasticities once, from the snapshot's realised
  // weekly prices, and freeze them into config. The decide path below only reads
  // `config.pricing.elasticityByProduct`, so the plan remains a pure function of
  // (snapshot, frozen coefficients, config) — the regression is not part of the
  // decision and cannot drift between two runs on the same data.
  const pricingStage = stageRunner.run(
    'Fit price elasticities (frozen)',
    () => {
      const { fits, rejections } = fitElasticities(snapshot.priceBuckets, {
        minimumBuckets: tenantConfig.pricing.minimumBuckets,
        minimumR2: tenantConfig.pricing.minimumR2,
      });
      const elasticityByProduct: Record<string, number> = {};
      for (const [productId, fit] of fits) elasticityByProduct[productId] = fit.elasticity;
      return { fits, rejections, elasticityByProduct };
    },
    value =>
      `${value.fits.size} accepted, ${value.rejections.size} rejected, ${snapshot.priceBuckets.length} weekly price buckets`,
  );

  const analyses = stageRunner.run(
    'Calculate deterministic metrics',
    () =>
      snapshot.products.map(product => {
        const resolved = resolveProductConfig(input.configPolicy, product.category, product.id);
        // Frozen elasticity overrides whatever the policy carried: it is derived
        // from THIS snapshot's evidence, and a stale stored coefficient must not
        // silently outlive the data it was fitted on.
        const config: ResolvedRuleConfig = {
          ...resolved,
          pricing: {
            ...resolved.pricing,
            elasticityByProduct: pricingStage.elasticityByProduct,
          },
        };
        const agingDays = product.lastStockInAt
          ? Math.max(0, daysBetween(product.lastStockInAt, input.analysisDate))
          : null;
        return { product, config, metrics: computeProductMetrics(product, config, agingDays) };
      }),
    value => `${value.filter(entry => entry.metrics.daysOfCover !== null).length} products with demand coverage`,
  );

  const rawFindings = stageRunner.run(
    'Evaluate deterministic rules',
    () => analyses.flatMap(({ product, config, metrics }) => evaluateRules(product, metrics, config)),
    value => `${value.length} condition findings`,
  );

  const findings = stageRunner.run(
    'Allocate quantities across overlapping findings',
    () => allocateFindingQuantities(rawFindings),
    value => `${value.length} findings claim disjoint physical quantities`,
  );

  const selected = stageRunner.run(
    'Generate and compare candidate actions',
    () => {
      const merged: Array<{
        candidate: ReturnType<typeof generateCandidates>[number];
        finding: (typeof findings)[number];
      }> = [];
      for (const finding of findings) {
        const entry = analyses.find(item => item.product.id === finding.product.id);
        const config = entry?.config || tenantConfig;
        for (const candidate of generateCandidates(finding, config)) merged.push({ candidate, finding });
      }
      return selectCandidateEntries(merged);
    },
    value => `${value.length} deterministic actions selected from all feasible candidates`,
  );

  const actions = stageRunner.run(
    'Apply constraints and rank actions',
    () => {
      const materialized = selected.map(({ candidate, finding }) => {
        const entry = analyses.find(item => item.product.id === finding.product.id);
        return materializeAction(input.planId, candidate, entry?.config || tenantConfig);
      });
      return materialized.sort(
        (a, b) =>
          comparePriority(a.priority, b.priority) ||
          CONDITION_ORDER[a.condition] - CONDITION_ORDER[b.condition] ||
          compareIds(a.productId, b.productId) ||
          compareIds(String(a.batchId || ''), String(b.batchId || '')) ||
          compareIds(a.actionType, b.actionType),
      );
    },
    value => `${value.length} actions ranked`,
  );

  const warnings = [...capabilityWarnings(), ...snapshot.warnings];
  const summary = stageRunner.run(
    'Calculate financial impact and summary',
    () => summarize(actions, snapshot, warnings),
    value => `${value.actionsProposed} actions, ${value.dataQualityWarnings} warnings`,
  );

  const plan: InventoryPlan = {
    id: input.planId,
    tenantId: input.tenantId,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
    analysisDate: input.analysisDate,
    timezone,
    status: 'proposed',
    snapshotAt: new Date().toISOString(),
    snapshotHash: snapshot.hash,
    planHash: '',
    rulesetVersion: RULESET_VERSION,
    configurationVersion: tenantConfig.configVersion,
    algorithmVersion: ALGORITHM_VERSION,
    calculationVersion: CALCULATION_VERSION,
    numericPrecision: NUMERIC_PRECISION,
    config: tenantConfig,
    configPolicy: input.configPolicy,
    summary,
    dataQuality: warnings,
    stages: stageRunner.stages,
    actions,
  };
  stageRunner.run(
    'Prepare action plan',
    () => {
      assertPlanInvariants(plan);
      plan.planHash = computePlanHash(plan);
      return plan.planHash;
    },
    hash => `plan hash ${hash}`,
  );
  return plan;
}

/**
 * Adds the auditable identities to a finished plan.
 *
 * Separate from `generatePlan` because WebCrypto is async while the engine is
 * synchronous by design; the deterministic core stays pure and the strong hash
 * is applied at the boundary that persists the plan.
 */
export async function sealPlan(plan: InventoryPlan): Promise<InventoryPlan> {
  const sealed = { ...plan };
  sealed.decisionHash = await computeDecisionHash(sealed);
  sealed.artifactHash = await computeArtifactHash(sealed);
  return sealed;
}

/** Stable digest of a plan's decision content (excludes status/timestamps). */
export function planDigest(plan: InventoryPlan): string {
  return canonicalJson({
    planHash: plan.planHash,
    snapshotHash: plan.snapshotHash,
    actions: plan.actions.map(action => ({
      id: action.id,
      status: action.status,
      quantity: action.proposedQuantityMilli,
      price: action.proposedPriceCents,
    })),
  });
}

export function planActionQuantityLabel(action: InventoryPlanAction): string {
  return action.proposedQuantityMilli === null ? 'n/a' : formatQty(action.proposedQuantityMilli);
}

export function totalAtRisk(plan: InventoryPlan): number {
  return plan.actions.reduce((sum, action) => sum + action.financial.inventoryValueAtRiskCents, 0);
}

export function estimatedRecovery(plan: InventoryPlan): number {
  return plan.actions.reduce((sum, action) => sum + action.financial.potentialRecoveryCents, 0);
}

export function valueAtCost(productQuantityMilli: number, unitCostCents: number): number {
  return moneyForQuantity(unitCostCents, productQuantityMilli);
}
