/**
 * Inventory Intelligence — shared domain types.
 *
 * Pure data structures only. No I/O, no framework imports. The same types are
 * used by the deterministic engine, the API layer, the tests and the UI.
 *
 * Numeric conventions (see docs/intelligence/MATHEMATICAL_MODEL.md):
 *   - money is stored in integer minor units (cents / piastres)
 *   - quantities are stored in integer milli-units (1 unit = 1000 milli-units)
 *   - demand rates are stored in integer micro-units per day (1 unit/day = 1e6)
 * Nothing in the decision layer uses floating-point money arithmetic.
 */

import type { MoneySummary } from './metricDictionary';

export type DataQualityStatus =
  | 'validated'
  | 'partially_validated'
  | 'insufficient_data'
  | 'blocked';

export type PriorityClass = 'critical' | 'high' | 'medium' | 'low';

export type PlanStatus =
  | 'proposed'
  | 'partially_reviewed'
  | 'reviewed'
  | 'superseded';

export type PlanActionStatus =
  | 'proposed'
  | 'accepted'
  | 'rejected'
  | 'awaiting_approval'
  | 'approved'
  | 'executed'
  | 'failed'
  | 'expired'
  | 'stale';

export type ConditionType =
  | 'expired_stock'
  | 'expiry_risk'
  | 'overstock'
  | 'slow_moving'
  | 'dead_stock'
  | 'replenishment_shortage'
  | 'warehouse_imbalance'
  | 'margin_floor_breach';

export type ActionType =
  | 'price_reduction'
  | 'supplier_return'
  | 'warehouse_transfer'
  | 'replenish'
  | 'stop_replenishment'
  | 'quarantine_disposal'
  | 'promotion_review'
  | 'margin_review'
  | 'hold_review';

export interface EvidenceItem {
  label: string;
  value: string;
  source: string;
}

export interface TraceInput {
  name: string;
  value: string;
  unit: string;
}

export interface CalculationTrace {
  formula: string;
  inputs: TraceInput[];
  result: string;
  precision: string;
}

export interface FinancialImpact {
  /** Book value of the quantity the action touches. Never presented as cash. */
  inventoryValueAtRiskCents: number;
  /**
   * ⚠️ MEANING DEPENDS ON THE ACTION TYPE — never aggregate it.
   *
   * price_reduction / promotion  → expectedSoldUnits × proposedPrice  (revenue)
   * supplier_return              → the supplier refund                   (cash)
   * replenish                    → unitMargin × shortfall               (profit)
   * transfer / disposal          → qty × selling price                  (book value)
   *
   * This is the raw engine output and it is kept for the trace. Anything
   * user-facing must go through `metricForAction` / `summarizeMoney` in
   * metricDictionary.ts, which name the kind before showing a number.
   */
  potentialRecoveryCents: number;
  /** Net benefit used for ranking. Basis explains what it assumes. */
  netBenefitCents: number;
  benefitBasis: 'modeled' | 'conditional_unknown_demand';
  operatingCostCents: number;
  /** Book value protected if the action succeeds (not a realized saving). */
  avoidedLossCents: number;
  currentPriceCents: number | null;
  unitCostCents: number | null;
  minimumPriceCents: number | null;
  proposedPriceCents: number | null;
  proposedDiscountPct: number | null;
  requiredUnitsToRecoverCost: number | null;
  demandImpact: 'unknown' | 'modeled';
  notes: string[];
}

/** The exact state an action was computed from, used for stale detection. */
export interface ActionSourceState {
  productAvailableMilli: number;
  productPriceCents: number | null;
  productCostCents: number | null;
  batchRemainingMilli: number | null;
  batchExpiryDate: string | null;
}

export interface PriorityAssessment {
  class: PriorityClass;
  score: number;
  expiryRisk: number;
  financialExposure: number;
  shortageImpact: number;
  operationalUrgency: number;
  rule: string;
}

export interface InventoryPlanAction {
  /** Deterministic action id: same inputs produce the same id. */
  id: string;
  planId: string;
  productId: string;
  productName: string;
  sku: string;
  category: string;
  batchId: string | null;
  batchNumber: string | null;
  warehouseId: string | null;
  condition: ConditionType;
  actionType: ActionType;
  priority: PriorityAssessment;
  status: PlanActionStatus;
  proposedQuantityMilli: number | null;
  proposedPriceCents: number | null;
  financial: FinancialImpact;
  evidence: EvidenceItem[];
  calculationTrace: CalculationTrace;
  assumptions: string[];
  dataQuality: DataQualityStatus;
  approvalRequired: boolean;
  executionSupported: boolean;
  executionNote: string;
  sourceState: ActionSourceState;
  /** Prepared, non-secret payload for supported execution paths. */
  executionPayload?: Record<string, unknown>;
  executedAt?: string;
  executedBy?: string;
  executionResult?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  staleReason?: string;
}

export interface StageRecord {
  stage: string;
  status: 'completed' | 'failed';
  durationMs: number;
  detail: string;
}

export interface PlanSummary {
  productsAnalyzed: number;
  productsRequiringAttention: number;
  criticalIssues: number;
  actionsProposed: number;
  actionsByCondition: Record<string, number>;
  totalInventoryValueAtRiskCents: number;
  /**
   * Money grouped by what it measures. Replaces the old
   * `totalPotentialRecoveryCents`, which added sales revenue to gross profit to
   * a supplier refund to book value — one number with four meanings. There is no
   * single plan total any more, by design; see metricDictionary.ts.
   */
  money: MoneySummary;
  totalNetBenefitCents: number;
  dataQualityWarnings: number;
  expiredBatchCount: number;
  batchesAnalyzed: number;
}

export interface DataQualityWarning {
  code: string;
  message: string;
  productId?: string;
  batchId?: string;
  severity: 'blocking' | 'warning' | 'info';
}

export interface ResolvedRuleConfig {
  configVersion: string;
  demand: {
    observationDays: number;
    weeklyWeights: number[] | null;
    treatStockoutAsSuppressed: boolean;
    /** CV below this is classified X (steady demand). */
    variabilityXMax: number;
    /** CV below this (but at/above X) is classified Y; above is Z. */
    variabilityYMax: number;
  };
  expiry: {
    warningDays: number;
    criticalDays: number;
    categoryWarningDays: Record<string, number>;
  };
  margin: {
    minimumGrossMarginPct: number;
    maxDiscountPct: number;
  };
  pricing: {
    /**
     * Frozen own-price elasticities, per product. Produced by the Learn stage
     * (`fitElasticities`) and consumed read-only by the decide path, so a plan
     * stays a pure function of (snapshot, frozen coefficients, config).
     */
    elasticityByProduct: Record<string, number>;
    /** Minimum weekly buckets required before an elasticity may be fitted. */
    minimumBuckets: number;
    /** Minimum r² before a fitted slope is treated as evidence rather than noise. */
    minimumR2: number;
  };
  inventory: {
    targetCoverDays: number;
    slowMovingCoverDays: number;
    slowMovingVelocityThreshold: number;
    deadStockDays: number;
    highExposureCents: number;
    /** Annual holding cost as a fraction of unit cost. Used by EOQ only. */
    holdingCostPctPerYear: number;
  };
  replenishment: {
    leadTimeDays: number;
    /** Fallback safety-stock days, used when demand variance is unavailable. */
    safetyDays: number;
    roundToCarton: boolean;
    /** 'statistical' = z·σ·√L. 'policy' = fixed safetyDays (legacy behaviour). */
    safetyStockMethod: 'statistical' | 'policy';
    /**
     * Which service promise the safety stock targets.
     * - `cycle`: probability of no stockout in a replenishment cycle (classic α).
     * - `fill`: fraction of units actually served (β) — what buyers mean.
     * Defaults to `cycle`, so enabling this never changes a plan silently.
     */
    serviceLevelMetric: 'cycle' | 'fill';
    /** Target cycle service level, e.g. 0.95. Determines the z value. */
    cycleServiceLevel: number;
    /** Target fill rate, e.g. 0.95, used when `serviceLevelMetric = 'fill'`. */
    fillRateTarget: number;
    /**
     * Fixed cost of placing one order, cents. 0 disables the economic order
     * quantity model and keeps the coverage-based target (default).
     */
    orderingCostCents: number;
  };
  supplierReturns: {
    enabled: boolean;
    flatReturnCostCents: number;
  };
  transfers: {
    enabled: boolean;
    costPerUnitCents: number;
  };
  approvals: {
    financialThresholdCents: number;
  };
  rounding: {
    money: 'half_up_to_cent';
    quantity: 'half_up_to_milli_unit';
  };
}

export interface InventoryPlan {
  id: string;
  tenantId: string;
  createdBy: string;
  createdAt: string;
  analysisDate: string;
  timezone: string;
  status: PlanStatus;
  snapshotAt: string;
  snapshotHash: string;
  /**
   * Fast in-run plan identity (FNV-1a 64). Used to compare plans computed in the
   * same process. NOT the audit value — use `decisionHash` for that.
   */
  planHash: string;
  /**
   * SHA-256 of the decision content only (quantities, prices, priority class,
   * versions). This is what an approval references; presentation changes do not
   * invalidate it. Set by `sealPlan`.
   */
  decisionHash?: string;
  /** SHA-256 of the whole stored artifact, for tamper evidence. Set by `sealPlan`. */
  artifactHash?: string;
  rulesetVersion: string;
  configurationVersion: string;
  algorithmVersion: string;
  calculationVersion: string;
  numericPrecision: string;
  config: ResolvedRuleConfig;
  /** Explicit tenant/category/product policy overrides used for this plan. */
  configPolicy?: unknown;
  summary: PlanSummary;
  dataQuality: DataQualityWarning[];
  stages: StageRecord[];
  actions: InventoryPlanAction[];
  supersedesPlanId?: string;
  supersededByPlanId?: string;
  /**
   * Which earlier review decisions this run reused, and which it had to drop
   * because the evidence moved. Stored on the record so the explanation survives
   * a page reload — a decision that silently disappears is the defect this
   * exists to prevent.
   */
  reviewCarry?: ReviewCarry;
}

export interface ReviewCarry {
  carried: Array<{
    actionId: string;
    status: string;
    fromPlanId: string;
    reviewedAt?: string;
    reviewedBy?: string;
    executedAt?: string;
    executedBy?: string;
  }>;
  notCarried: Array<{
    actionId: string;
    previousStatus: string;
    fromPlanId: string;
    reason: string;
  }>;
}

export interface PlanListEntry {
  id: string;
  createdAt: string;
  analysisDate: string;
  snapshotHash: string;
  planHash: string;
  status: PlanStatus;
  summary: PlanSummary;
  criticalIssues: number;
}

export interface ScenarioRequest {
  base?: 'latest' | string;
  analysisDate?: string;
  priceChangePct?: { productId: string; pct: number }[];
  additionalOrderUnits?: { productId: string; units: number }[];
  stopReplenishmentFor?: string[];
}

export interface ScenarioResult {
  scenarioPlan: InventoryPlan;
  basePlanId: string | null;
  deltas: {
    actionsProposed: number;
    inventoryValueAtRiskCents: number;
    /** Change in the count of actions that could be priced, not a money mix. */
    pricedActions: number;
    netBenefitCents: number;
  };
  assumptions: string[];
  persisted: false;
}
