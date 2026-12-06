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
  /** Recovery if the exact proposed quantity sells at the proposed price. */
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
  totalPotentialRecoveryCents: number;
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
  inventory: {
    targetCoverDays: number;
    slowMovingCoverDays: number;
    slowMovingVelocityThreshold: number;
    deadStockDays: number;
    highExposureCents: number;
  };
  replenishment: {
    leadTimeDays: number;
    safetyDays: number;
    roundToCarton: boolean;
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
  planHash: string;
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
    potentialRecoveryCents: number;
    netBenefitCents: number;
  };
  assumptions: string[];
  persisted: false;
}
