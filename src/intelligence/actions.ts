/**
 * Candidate action generation and the deterministic optimizer.
 *
 * The optimizer is an exact greedy selection for the modeled action space:
 * candidate actions are separable per condition, and mutually exclusive units
 * of one product/batch may only appear in one selected action. Selection is by
 * (net benefit, deterministic preference, id), so ties cannot resolve randomly.
 */

import {
  clamp,
  formatMoney,
  formatQty,
  fromMilli,
  moneyForQuantity,
  priceAfterDiscountCents,
  roundHalfUp,
  stableHash,
} from './decimal';
import type { Finding } from './rules';
import type { SnapshotProduct } from './snapshot';
import type {
  ActionType,
  CalculationTrace,
  FinancialImpact,
  InventoryPlanAction,
  PlanActionStatus,
  PriorityAssessment,
  ResolvedRuleConfig,
} from './types';

export interface Candidate {
  actionType: ActionType;
  finding: Finding;
  quantityMilli: number | null;
  priceCents: number | null;
  financial: FinancialImpact;
  trace: CalculationTrace;
  assumptions: string[];
  approvalRequired: boolean;
  executionSupported: boolean;
  executionNote: string;
  executionPayload?: Record<string, unknown>;
  /** Units covered by the same exclusivity constraint compete with each other. */
  exclusivityKey: string;
  preference: number;
}

const ACTION_PREFERENCE: Record<ActionType, number> = {
  supplier_return: 0,
  warehouse_transfer: 1,
  price_reduction: 2,
  quarantine_disposal: 3,
  replenish: 4,
  stop_replenishment: 5,
  promotion_review: 6,
  margin_review: 7,
  hold_review: 8,
};

function conditionalImpact(params: {
  product: SnapshotProduct;
  quantityMilli: number;
  unitCostCents: number;
  unitPriceCents: number | null;
  currentPriceCents: number | null;
  minimumPriceCents: number | null;
  proposedDiscountPct: number | null;
  operatingCostCents?: number;
  notes: string[];
}): FinancialImpact {
  const inventoryValueAtRiskCents = moneyForQuantity(params.unitCostCents, params.quantityMilli);
  const potentialRecoveryCents = params.unitPriceCents === null
    ? 0
    : moneyForQuantity(params.unitPriceCents, params.quantityMilli);
  const operatingCostCents = params.operatingCostCents || 0;
  return {
    inventoryValueAtRiskCents,
    potentialRecoveryCents,
    netBenefitCents: potentialRecoveryCents - inventoryValueAtRiskCents - operatingCostCents,
    benefitBasis: 'conditional_unknown_demand',
    operatingCostCents,
    avoidedLossCents: inventoryValueAtRiskCents,
    currentPriceCents: params.currentPriceCents,
    unitCostCents: params.unitCostCents,
    minimumPriceCents: params.minimumPriceCents,
    proposedPriceCents: params.unitPriceCents,
    proposedDiscountPct: params.proposedDiscountPct,
    requiredUnitsToRecoverCost:
      params.unitPriceCents && params.unitPriceCents > 0
        ? Math.min(
            Math.ceil(fromMilli(params.quantityMilli)),
            Math.ceil(inventoryValueAtRiskCents / params.unitPriceCents),
          )
        : null,
    demandImpact: 'unknown',
    notes: params.notes,
  };
}

function priceReductionCandidate(
  finding: Finding,
  config: ResolvedRuleConfig,
  quantityMilli: number,
): Candidate | null {
  const product = finding.product;
  if (!product.hasCost || !product.hasPrice) return null;
  if (finding.metrics.dailyRate <= 0) return null;
  if (quantityMilli <= 0) return null;
  const floor = finding.metrics.marginFloorCents;
  const allowed = finding.metrics.maxAllowedDiscountPct;
  if (floor === null || allowed === null || allowed <= 0 || floor > product.priceCents) return null;

  const discountPct = Math.min(config.margin.maxDiscountPct, allowed);
  if (discountPct <= 0) return null;
  const rawPrice = priceAfterDiscountCents(product.priceCents, discountPct);
  const proposedPrice = Math.max(floor, rawPrice);
  if (proposedPrice >= product.priceCents) return null;
  const actualDiscount = roundHalfUp((1 - proposedPrice / product.priceCents) * 10000) / 100;

  const financial = conditionalImpact({
    product,
    quantityMilli,
    unitCostCents: product.costCents,
    unitPriceCents: proposedPrice,
    currentPriceCents: product.priceCents,
    minimumPriceCents: floor,
    proposedDiscountPct: actualDiscount,
    notes: [
      'No price-elasticity model exists in the source data; the demand impact of this markdown is unknown.',
      'Recovery is conditional on the full proposed quantity selling at the proposed price.',
      `Minimum permitted price floor: ${formatMoney(floor)} (margin ${config.margin.minimumGrossMarginPct}%).`,
    ],
  });

  return {
    actionType: 'price_reduction',
    finding,
    quantityMilli,
    priceCents: proposedPrice,
    financial,
    exclusivityKey: `${product.id}:${finding.batch?.batch.id || 'product'}:units`,
    preference: ACTION_PREFERENCE.price_reduction,
    approvalRequired: financial.inventoryValueAtRiskCents >= config.approvals.financialThresholdCents,
    executionSupported: true,
    executionNote:
      'Executes as a product sale-price update through the authorized product workflow after approval.',
    executionPayload: { productId: product.id, salePrice: fromCentsSafe(proposedPrice) },
    trace: {
      formula: 'minimumPrice = cost / (1 − M); discount = min(policyMaxDiscount, 1 − minimumPrice/currentPrice); proposedPrice = max(minimumPrice, currentPrice × (1 − discount))',
      inputs: [
        { name: 'unitCost', value: formatMoney(product.costCents), unit: 'currency' },
        { name: 'currentPrice', value: formatMoney(product.priceCents), unit: 'currency' },
        { name: 'minimumGrossMarginPct', value: String(config.margin.minimumGrossMarginPct), unit: '%' },
        { name: 'minimumPermittedPrice', value: formatMoney(floor), unit: 'currency' },
        { name: 'maxFeasibleDiscount', value: `${allowed}%`, unit: '%' },
        { name: 'policyMaxDiscount', value: `${config.margin.maxDiscountPct}%`, unit: '%' },
      ],
      result: `${formatQty(quantityMilli)} ${product.unit} proposed at ${formatMoney(proposedPrice)} (${actualDiscount}% off ${formatMoney(product.priceCents)})`,
      precision: config.rounding.money,
    },
    assumptions: [
      'Demand does not increase because of the discount (no elasticity data).',
      'The proposed quantity is the measured at-risk quantity for this condition.',
      'The markdown is applied to the product sale price, not to a single invoice.',
    ],
  };
}

function fromCentsSafe(cents: number): number {
  return roundHalfUp(cents) / 100;
}

function supplierReturnCandidate(
  finding: Finding,
  config: ResolvedRuleConfig,
): Candidate | null {
  if (!config.supplierReturns.enabled) return null;
  const batch = finding.batch?.batch;
  if (!batch || !batch.id) return null;
  const returnable = Math.min(finding.atRiskMilli, batch.returnableMilli || 0);
  if (returnable < 1000) return null;
  const product = finding.product;
  const unitCost = batch.unitCostCents || product.costCents;
  if (unitCost <= 0) return null;
  const quantityMilli = Math.floor(returnable / 1000) * 1000;
  const refund = moneyForQuantity(unitCost, quantityMilli);
  const operatingCost = config.supplierReturns.flatReturnCostCents +
    moneyForQuantity(config.transfers.costPerUnitCents, quantityMilli);
  const netBenefit = refund - operatingCost;
  if (netBenefit <= 0) return null;

  return {
    actionType: 'supplier_return',
    finding,
    quantityMilli,
    priceCents: null,
    exclusivityKey: `${product.id}:${batch.id}:units`,
    preference: ACTION_PREFERENCE.supplier_return,
    approvalRequired: true,
    executionSupported: true,
    executionNote:
      'Executes through the existing authorized supplier-return workflow; no policy window is configured so eligibility uses the recorded purchase line.',
    executionPayload: {
      productId: product.id,
      quantity: Math.floor(quantityMilli / 1000),
      supplierName: batch.supplierName || product.name,
      reason: 'Inventory intelligence: excess expiring stock return',
      originalInvoiceId: batch.purchaseInvoiceId || undefined,
      originalItemId: batch.purchaseItemId || undefined,
      batchNumber: batch.batchNumber || undefined,
      settlementMode: 'credit',
    },
    financial: {
      inventoryValueAtRiskCents: moneyForQuantity(unitCost, quantityMilli),
      potentialRecoveryCents: refund,
      netBenefitCents: netBenefit,
      benefitBasis: 'modeled',
      operatingCostCents: operatingCost,
      avoidedLossCents: moneyForQuantity(unitCost, quantityMilli),
      currentPriceCents: product.priceCents || null,
      unitCostCents: unitCost,
      minimumPriceCents: null,
      proposedPriceCents: null,
      proposedDiscountPct: null,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'unknown',
      notes: [
        'Refund is valued at recorded unit cost (supplier credit), not at selling price.',
        'Supplier return deadlines and policies are not stored in the source data.',
      ],
    },
    trace: {
      formula: 'netReturnBenefit = quantity × unitCost − flatReturnCost − quantity × transferCostPerUnit',
      inputs: [
        { name: 'quantity', value: formatQty(quantityMilli), unit: product.unit },
        { name: 'unitCost', value: formatMoney(unitCost), unit: 'currency' },
        { name: 'flatReturnCost', value: formatMoney(config.supplierReturns.flatReturnCostCents), unit: 'currency' },
      ],
      result: `${formatMoney(refund)} − ${formatMoney(operatingCost)} = ${formatMoney(netBenefit)} net return benefit`,
      precision: config.rounding.money,
    },
    assumptions: [
      'Supplier accepts the returned quantity as a credit at the recorded unit cost.',
      'No return-window policy is configured; an operator must confirm eligibility before execution.',
    ],
  };
}

function holdCandidate(finding: Finding, reason: string): Candidate {
  const product = finding.product;
  return {
    actionType: 'hold_review',
    finding,
    quantityMilli: finding.atRiskMilli || null,
    priceCents: null,
    exclusivityKey: `${product.id}:${finding.batch?.batch.id || 'product'}:units`,
    preference: ACTION_PREFERENCE.hold_review,
    approvalRequired: false,
    executionSupported: true,
    executionNote: 'No inventory operation is required; execution only acknowledges the review decision.',
    financial: conditionalImpact({
      product,
      quantityMilli: finding.atRiskMilli,
      unitCostCents: product.costCents,
      unitPriceCents: null,
      currentPriceCents: product.priceCents || null,
      minimumPriceCents: finding.metrics.marginFloorCents,
      proposedDiscountPct: null,
      notes: [reason, 'No financial recovery is claimed for a hold recommendation.'],
    }),
    trace: {
      formula: 'hold = no feasible action with a modeled positive outcome',
      inputs: [
        { name: 'atRiskQuantity', value: formatQty(finding.atRiskMilli), unit: product.unit },
        { name: 'reason', value: reason, unit: '' },
      ],
      result: 'Recommend review without changing stock or price',
      precision: 'n/a',
    },
    assumptions: ['Holding inventory is treated as neutral, not as a guaranteed recovery.'],
  };
}

function replenishmentCandidate(finding: Finding, config: ResolvedRuleConfig): Candidate {
  const product = finding.product;
  const quantityMilli = finding.metrics.reorderQuantityMilli;
  const estimatedCost = moneyForQuantity(product.costCents, quantityMilli);
  const unitMargin = product.hasCost && product.hasPrice ? Math.max(0, product.priceCents - product.costCents) : null;
  const potentialRecovery = unitMargin === null ? 0 : moneyForQuantity(unitMargin, finding.metrics.shortfallMilli);
  const costKnown = product.hasCost;
  return {
    actionType: 'replenish',
    finding,
    quantityMilli,
    priceCents: null,
    exclusivityKey: `${product.id}:replenishment`,
    preference: ACTION_PREFERENCE.replenish,
    approvalRequired: !costKnown || estimatedCost >= config.approvals.financialThresholdCents,
    executionSupported: false,
    executionNote:
      'No purchase-order draft workflow exists in this backend; create the purchase through the existing purchasing screen.',
    financial: {
      inventoryValueAtRiskCents: 0,
      potentialRecoveryCents: potentialRecovery,
      netBenefitCents: potentialRecovery,
      benefitBasis: 'conditional_unknown_demand',
      operatingCostCents: estimatedCost,
      avoidedLossCents: 0,
      currentPriceCents: product.hasPrice ? product.priceCents : null,
      unitCostCents: costKnown ? product.costCents : null,
      minimumPriceCents: null,
      proposedPriceCents: null,
      proposedDiscountPct: null,
      requiredUnitsToRecoverCost: null,
      demandImpact: 'modeled',
      notes: [
        'Projected margin recovery assumes the deterministic daily demand continues; it is not realized revenue.',
        'Outstanding purchase orders are not stored, so the order is not netted against incoming stock.',
      ],
    },
    trace: {
      formula: 'reorderPoint = D × leadTime + D × safetyDays; target = max(reorderPoint, D × targetCoverDays); order = roundUpToCarton(target − position)',
      inputs: [
        { name: 'dailyDemand', value: finding.metrics.dailyRate.toFixed(3), unit: `${product.unit}/day` },
        { name: 'reorderPoint', value: formatQty(finding.metrics.reorderPointMilli), unit: product.unit },
        { name: 'inventoryPosition', value: formatQty(finding.metrics.inventoryPositionMilli), unit: product.unit },
        { name: 'targetStock', value: formatQty(finding.metrics.targetStockMilli), unit: product.unit },
        { name: 'piecesPerCarton', value: String(product.piecesPerCarton), unit: 'units' },
      ],
      result: `order ${formatQty(quantityMilli)} ${product.unit} at estimated cost ${costKnown ? formatMoney(estimatedCost) : 'unknown (missing cost)'}`,
      precision: config.rounding.quantity,
    },
    assumptions: [
      'Lead time and safety stock come from configuration, not from a supplier record.',
      'Ordering does not change current stock; execution is manual.',
    ],
  };
}

export function generateCandidates(finding: Finding, config: ResolvedRuleConfig): Candidate[] {
  const candidates: Candidate[] = [];
  const product = finding.product;

  if (finding.condition === 'expiry_risk' || finding.condition === 'overstock' || finding.condition === 'slow_moving') {
    const supplier = supplierReturnCandidate(finding, config);
    if (supplier) candidates.push(supplier);
    const price = priceReductionCandidate(finding, config, finding.atRiskMilli);
    if (price) candidates.push(price);
  }

  if (finding.condition === 'expired_stock') {
    candidates.push({
      actionType: 'quarantine_disposal',
      finding,
      quantityMilli: finding.atRiskMilli,
      priceCents: null,
      exclusivityKey: `${product.id}:${finding.batch?.batch.id || 'product'}:units`,
      preference: ACTION_PREFERENCE.quarantine_disposal,
      approvalRequired: true,
      executionSupported: false,
      executionNote:
        'Expired stock must follow the existing quarantine/disposal compliance workflow. It cannot be sold.',
      financial: conditionalImpact({
        product,
        quantityMilli: finding.atRiskMilli,
        unitCostCents: product.costCents,
        unitPriceCents: null,
        currentPriceCents: null,
        minimumPriceCents: null,
        proposedDiscountPct: null,
        notes: [
          'Expired inventory has no permitted selling route; no recovery is claimed.',
          'Book value is shown as exposure, not as a loss until disposed.',
        ],
      }),
      trace: {
        formula: 'expired batch ⇒ sellable quantity = 0',
        inputs: [
          { name: 'expiryDate', value: finding.batch?.batch.expiryDate || 'missing', unit: 'date' },
          { name: 'daysRemaining', value: String(finding.batch?.daysRemaining), unit: 'days' },
        ],
        result: `${formatQty(finding.atRiskMilli)} ${product.unit} blocked from sale`,
        precision: config.rounding.quantity,
      },
      assumptions: ['Disposal cost is unknown and therefore not included in net benefit.'],
    });
  }

  if (finding.condition === 'dead_stock') {
    candidates.push({
      actionType: 'promotion_review',
      finding,
      quantityMilli: product.availableMilli,
      priceCents: null,
      exclusivityKey: `${product.id}:product:units`,
      preference: ACTION_PREFERENCE.promotion_review,
      approvalRequired: true,
      executionSupported: false,
      executionNote:
        'No promotion/bundle engine exists. Review the item manually; no automatic markdown is justified without demand evidence.',
      financial: conditionalImpact({
        product,
        quantityMilli: product.availableMilli,
        unitCostCents: product.costCents,
        unitPriceCents: null,
        currentPriceCents: product.priceCents || null,
        minimumPriceCents: finding.metrics.marginFloorCents,
        proposedDiscountPct: null,
        notes: [
          'Zero recorded sales are treated as insufficient demand evidence, not as proof that a discount will work.',
        ],
      }),
      trace: {
        formula: 'deadStock ⇒ manual promotion review, no automatic price change',
        inputs: [
          { name: 'netUnitsSold', value: formatQty(product.demand.netUnitsMilli), unit: product.unit },
          { name: 'ageDays', value: String(finding.metrics.agingDays), unit: 'days' },
        ],
        result: 'Promotion review required',
        precision: config.rounding.quantity,
      },
      assumptions: ['Promotion effectiveness cannot be modeled from the available data.'],
    });
  }

  if (finding.condition === 'replenishment_shortage') {
    candidates.push(replenishmentCandidate(finding, config));
  }

  if (finding.condition === 'margin_floor_breach') {
    candidates.push({
      actionType: 'margin_review',
      finding,
      quantityMilli: null,
      priceCents: finding.metrics.marginFloorCents,
      exclusivityKey: `${product.id}:pricing`,
      preference: ACTION_PREFERENCE.margin_review,
      approvalRequired: true,
      executionSupported: false,
      executionNote:
        'Current price is below the configured margin floor. Review pricing manually; the engine will not propose a deeper discount.',
      financial: conditionalImpact({
        product,
        quantityMilli: 0,
        unitCostCents: product.costCents,
        unitPriceCents: null,
        currentPriceCents: product.priceCents,
        minimumPriceCents: finding.metrics.marginFloorCents,
        proposedDiscountPct: null,
        notes: ['No discount is proposed while the current price already breaches the margin floor.'],
      }),
      trace: finding.trace,
      assumptions: ['The margin floor is a business policy, not a market-price estimate.'],
    });
  }

  if (candidates.length === 0) {
    candidates.push(holdCandidate(finding, 'No feasible action produced a modeled positive outcome.'));
  }
  return candidates;
}

export function selectCandidateEntries(
  all: Array<{ candidate: Candidate; finding: Finding }>,
): Array<{ candidate: Candidate; finding: Finding }> {
  all.sort(
    (a, b) =>
      b.candidate.financial.netBenefitCents - a.candidate.financial.netBenefitCents ||
      a.candidate.preference - b.candidate.preference ||
      a.candidate.finding.product.id.localeCompare(b.candidate.finding.product.id) ||
      String(a.candidate.finding.batch?.batch.id || '').localeCompare(String(b.candidate.finding.batch?.batch.id || '')) ||
      a.candidate.actionType.localeCompare(b.candidate.actionType),
  );

  const chosen: Array<{ candidate: Candidate; finding: Finding }> = [];
  const usedKeys = new Set<string>();
  for (const entry of all) {
    const key = entry.candidate.exclusivityKey;
    if (usedKeys.has(key)) continue;
    usedKeys.add(key);
    chosen.push(entry);
  }
  return chosen;
}

export function selectCandidates(
  findings: Finding[],
  config: ResolvedRuleConfig,
): Array<{ candidate: Candidate; finding: Finding }> {
  const all: Array<{ candidate: Candidate; finding: Finding }> = [];
  for (const finding of findings) {
    for (const candidate of generateCandidates(finding, config)) all.push({ candidate, finding });
  }
  return selectCandidateEntries(all);
}

export function materializeAction(
  planId: string,
  candidate: Candidate,
  config: ResolvedRuleConfig,
  status: PlanActionStatus = 'proposed',
): InventoryPlanAction {
  const finding = candidate.finding;
  const product = finding.product;
  const batch = finding.batch?.batch || null;
  const id = `act-${stableHash({
    productId: product.id,
    batchId: batch?.id || null,
    condition: finding.condition,
    actionType: candidate.actionType,
    quantityMilli: candidate.quantityMilli,
    priceCents: candidate.priceCents,
  }).slice(0, 14)}`;

  return {
    id,
    planId,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    category: product.category,
    batchId: batch?.id || null,
    batchNumber: batch?.batchNumber || null,
    warehouseId: null,
    condition: finding.condition,
    actionType: candidate.actionType,
    priority: finding.priority as PriorityAssessment,
    status,
    proposedQuantityMilli: candidate.quantityMilli,
    proposedPriceCents: candidate.priceCents,
    financial: candidate.financial,
    evidence: finding.evidence,
    calculationTrace: candidate.trace,
    assumptions: candidate.assumptions,
    dataQuality: finding.dataQuality,
    approvalRequired: candidate.approvalRequired,
    executionSupported: candidate.executionSupported,
    executionNote: candidate.executionNote,
    sourceState: {
      productAvailableMilli: product.availableMilli,
      productPriceCents: product.hasPrice ? product.priceCents : null,
      productCostCents: product.hasCost ? product.costCents : null,
      batchRemainingMilli: batch ? batch.remainingMilli : null,
      batchExpiryDate: batch?.expiryDate || null,
    },
    executionPayload: candidate.executionPayload,
  };
}

export function clampDiscountPct(value: number, config: ResolvedRuleConfig): number {
  return clamp(value, 0, config.margin.maxDiscountPct);
}
