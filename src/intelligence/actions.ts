/**
 * Candidate action generation and deterministic selection.
 *
 * Findings first reserve disjoint physical quantities through a canonical
 * allocation ledger, so batch-level and product-level rules cannot claim the
 * same units. Selection is then lexicographic (priority, condition, evidence,
 * action preference, economic value, stable ids), not a mixed-basis monetary
 * maximization.
 */

import {
  clamp,
  compareIds,
  formatMoney,
  formatQty,
  fromMilli,
  moneyForQuantity,
  roundHalfUp,
  stableHash,
} from './decimal';
import type { Finding } from './rules';
import type { BatchAssessment } from './metrics';
import type { SnapshotProduct } from './snapshot';
import { priorityRank } from './priority';
import { markdownDecision } from './pricing';
import type {
  ActionType,
  CalculationTrace,
  ConditionType,
  DataQualityStatus,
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

const CONDITION_RANK: Record<ConditionType, number> = {
  expired_stock: 0,
  expiry_risk: 1,
  replenishment_shortage: 2,
  overstock: 3,
  slow_moving: 4,
  dead_stock: 5,
  margin_floor_breach: 6,
  warehouse_imbalance: 7,
};

const DATA_QUALITY_RANK: Record<DataQualityStatus, number> = {
  validated: 0,
  partially_validated: 1,
  insufficient_data: 2,
  blocked: 3,
};

const PHYSICAL_CONDITIONS = new Set<ConditionType>([
  'expired_stock',
  'expiry_risk',
  'overstock',
  'slow_moving',
  'dead_stock',
]);

/**
 * The target-stock half of the replenishment formula, worded for whichever policy
 * actually ran. A coverage target and an economic one are different claims about
 * the world; the trace must not describe one while reporting the other.
 */
function targetFormula(metrics: Finding['metrics']): string {
  const r = metrics.replenishment;
  if (!r.applicable) {
    return 'target = max(reorderPoint, D × targetCoverDays) [coverage]; order = roundUpToCarton(target − position)';
  }
  return r.coverageFloorBinding
    ? `target = s + Q* floored at D × targetCoverDays [EOQ Q*=${r.eoqUnits}]; order = roundUpToCarton(target − position)`
    : `target = s + Q* [EOQ Q*=${r.eoqUnits}]; order = roundUpToCarton(target − position)`;
}

function batchPoolKey(batch: BatchAssessment, index: number): string {
  return batch.batch.id || `synthetic:${index}:${batch.batch.expiryDate || ''}`;
}

/** One decision per batch, or one product-level decision per product. */
function decisionKey(finding: Finding): string {
  if (finding.batch) {
    const index = finding.metrics.batches.indexOf(finding.batch);
    return `${finding.product.id}:batch:${batchPoolKey(finding.batch, index)}`;
  }
  if (finding.condition === 'replenishment_shortage') return `${finding.product.id}:replenishment`;
  if (finding.condition === 'margin_floor_breach') return `${finding.product.id}:pricing`;
  return `${finding.product.id}:product`;
}

function compareFindings(a: Finding, b: Finding): number {
  return (
    priorityRank(a.priority.class) - priorityRank(b.priority.class) ||
    CONDITION_RANK[a.condition] - CONDITION_RANK[b.condition] ||
    compareIds(a.id, b.id)
  );
}

/**
 * Canonical quantity allocation.
 *
 * Findings from different rules can describe the same physical units (for
 * example an expiring batch and product-level overstock). Allocate each stock
 * pool once, in decision priority order, so selected actions never claim the
 * same unit twice. Product-level actions draw FEFO from non-expired batches
 * and then from any unbatched balance; expired units remain reserved for the
 * disposal path.
 */
export function allocateFindingQuantities(findings: Finding[]): Finding[] {
  const byProduct = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = byProduct.get(finding.product.id) || [];
    list.push(finding);
    byProduct.set(finding.product.id, list);
  }

  const allocated: Finding[] = [];
  for (const list of byProduct.values()) {
    const ordered = [...list].sort(compareFindings);
    const kept: Finding[] = [];
    const seen = new Set<string>();
    for (const finding of ordered) {
      const key = decisionKey(finding);
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(finding);
    }
    if (!kept.length) continue;

    const batches = kept[0].metrics.batches;
    const remainingBatch = new Map<string, number>();
    let batchTotal = 0;
    batches.forEach((batch, index) => {
      remainingBatch.set(batchPoolKey(batch, index), batch.effectiveMilli);
      batchTotal += batch.effectiveMilli;
    });
    let unbatchedMilli = Math.max(0, kept[0].product.availableMilli - batchTotal);

    for (const finding of kept) {
      let quantityMilli = finding.atRiskMilli;

      if (finding.condition === 'expired_stock' || finding.condition === 'expiry_risk') {
        const index = finding.batch ? batches.indexOf(finding.batch) : -1;
        const key = index >= 0 && finding.batch ? batchPoolKey(finding.batch, index) : null;
        const available = key ? remainingBatch.get(key) || 0 : 0;
        quantityMilli = Math.min(finding.atRiskMilli, available);
        if (key) remainingBatch.set(key, available - quantityMilli);
      } else if (PHYSICAL_CONDITIONS.has(finding.condition)) {
        let request = finding.atRiskMilli;
        quantityMilli = 0;
        for (let index = 0; index < batches.length && request > 0; index++) {
          if (batches[index].expired) continue;
          const key = batchPoolKey(batches[index], index);
          const available = remainingBatch.get(key) || 0;
          const take = Math.min(request, available);
          remainingBatch.set(key, available - take);
          quantityMilli += take;
          request -= take;
        }
        if (request > 0) {
          const take = Math.min(request, unbatchedMilli);
          unbatchedMilli -= take;
          quantityMilli += take;
        }
      }

      if (PHYSICAL_CONDITIONS.has(finding.condition) && quantityMilli <= 0) continue;

      allocated.push({
        ...finding,
        allocatedMilli: quantityMilli,
        exposureCents: PHYSICAL_CONDITIONS.has(finding.condition)
          ? moneyForQuantity(finding.product.costCents, quantityMilli)
          : finding.exposureCents,
        evidence: PHYSICAL_CONDITIONS.has(finding.condition)
          ? [
              ...finding.evidence,
              {
                label: 'Allocated quantity after overlap check',
                value: formatQty(quantityMilli),
                source: 'canonical allocation ledger',
              },
            ]
          : finding.evidence,
      });
    }
  }

  return allocated.sort((a, b) => compareIds(a.product.id, b.product.id) || compareFindings(a, b));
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

/**
 * Markdown candidate — a newsvendor decision, not a search for the largest
 * discount the margin floor tolerates.
 *
 * The old implementation set `discount = min(policyMaxDiscount, floorFeasible)`
 * and called the money `conditional_unknown_demand`: it assumed any discount
 * sells the stock and had no model of how much the discount helps. This uses the
 * frozen per-product elasticity (when one was accepted) and an empirical demand
 * distribution to maximise **expected contribution**:
 *
 *     E[contribution | price] = Σ_d min(S, d·(P/P₀)^b · H) · P(d) · (P − c)
 *
 * When no price beats the current one, NO candidate is produced. Returning the
 * deepest allowed discount in that case would invent value, which is exactly the
 * failure mode this replaces.
 */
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

  const elasticity = config.pricing.elasticityByProduct?.[product.id] ?? null;
  // Horizon: the batch's remaining life where one exists, otherwise the coverage
  // horizon the finding is about. Never a default of "forever".
  const horizonDays = finding.batch?.daysRemaining !== null && finding.batch?.daysRemaining !== undefined
    ? finding.batch.daysRemaining
    : config.inventory.targetCoverDays;

  // Evaluate the markdown against the WHOLE expiring batch, not just the share
  // the allocation ledger assigned to this finding: a price change is a product
  // sale-price update, so it moves all of those units, and sizing the decision on
  // the allocated slice alone would make a 200-unit batch with 100 units of
  // demand look like it needs no discount.
  const markdownStockMilli = finding.batch ? Math.max(quantityMilli, finding.batch.effectiveMilli) : quantityMilli;
  const decision = markdownDecision({
    stockMilli: markdownStockMilli,
    currentPriceCents: product.priceCents,
    unitCostCents: product.costCents,
    minimumPriceCents: floor,
    maxDiscountPct: Math.min(config.margin.maxDiscountPct, allowed),
    horizonDays,
    dailyDemandMilli: product.demand.dailySeriesMilli,
    elasticity,
  });

  if (decision.priceCents === null) {
    // No markdown is expected to beat the current price. Emit a review action
    // instead of a price cut, and say why — silence here would look like the
    // engine had nothing to consider.
    return holdCandidate(finding, `markdown review: ${decision.reason ?? 'no price beat the current price'}`);
  }

  const proposedPrice = decision.priceCents;
  const actualDiscount = decision.discountPct;
  const expectedSoldUnits = decision.expectedUnitsSoldMilli / 1000;
  const expectedRecoveryCents = decision.expectedRevenueCents;
  const expectedCostCents = Math.round((expectedSoldUnits * product.costCents));
  const potentialRecoveryCents = Math.round(expectedSoldUnits * proposedPrice);

  // The benefit is `modeled` only when an elasticity was actually fitted. A
  // discount whose demand effect is an assumption must be labelled conditional,
  // however precisely its quantities are reported.
  const modeled = decision.basis === 'modeled';
  const financial = {
    inventoryValueAtRiskCents: moneyForQuantity(product.costCents, quantityMilli),
    potentialRecoveryCents,
    // The newsvendor expectation, not "everything sells at the new price".
    netBenefitCents: expectedRecoveryCents - expectedCostCents,
    benefitBasis: (modeled ? 'modeled' : 'conditional_unknown_demand') as
      | 'modeled'
      | 'conditional_unknown_demand',
    operatingCostCents: 0,
    avoidedLossCents: moneyForQuantity(product.costCents, quantityMilli),
    currentPriceCents: product.priceCents,
    unitCostCents: product.costCents,
    minimumPriceCents: floor,
    proposedPriceCents: proposedPrice,
    proposedDiscountPct: actualDiscount,
    requiredUnitsToRecoverCost:
      proposedPrice > 0
        ? Math.min(
            Math.ceil(quantityMilli / 1000),
            Math.ceil((product.costCents * (quantityMilli / 1000)) / proposedPrice),
          )
        : null,
    demandImpact: (modeled ? 'modeled' : 'unknown') as 'modeled' | 'unknown',
    notes: [
      ...decision.notes,
      `Expected units sold ${expectedSoldUnits.toFixed(3)} of ${(quantityMilli / 1000).toFixed(3)}; expected leftover ${(decision.expectedUnitsLeftoverMilli / 1000).toFixed(3)}.`,
      `Minimum permitted price floor: ${formatMoney(floor)} (margin ${config.margin.minimumGrossMarginPct}%).`,
    ],
  };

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
      formula: modeled
        ? 'maximise E[contribution] = Σ_d min(S, d·(P/P₀)^b·H)·P(d)·(P − c) over P ∈ [marginFloor, currentPrice], b = frozen elasticity'
        : 'maximise E[contribution] = Σ_d min(S, d·H)·P(d)·(P − c) over P ∈ [marginFloor, currentPrice]; price has no modelled demand effect',
      inputs: [
        { name: 'unitCost', value: formatMoney(product.costCents), unit: 'currency' },
        { name: 'currentPrice', value: formatMoney(product.priceCents), unit: 'currency' },
        { name: 'minimumPermittedPrice', value: formatMoney(floor), unit: 'currency' },
        { name: 'maxFeasibleDiscount', value: `${allowed}%`, unit: '%' },
        { name: 'policyMaxDiscount', value: `${config.margin.maxDiscountPct}%`, unit: '%' },
        { name: 'elasticity', value: elasticity === null ? 'not fitted' : String(elasticity), unit: '' },
        { name: 'horizonDays', value: String(horizonDays), unit: 'days' },
        { name: 'criticalRatio', value: decision.criticalRatio.toFixed(4), unit: '' },
        { name: 'expectedUnitsSold', value: expectedSoldUnits.toFixed(3), unit: product.unit },
        { name: 'sellThroughProbability', value: `${(decision.sellThroughProbability * 100).toFixed(2)}%`, unit: '' },
      ],
      result: `${formatQty(quantityMilli)} ${product.unit} proposed at ${formatMoney(proposedPrice)} (${actualDiscount}% off ${formatMoney(product.priceCents)}), expected recovery ${formatMoney(expectedRecoveryCents)}`,
      precision: config.rounding.money,
    },
    assumptions: decision.basis === 'modeled'
      ? [
          `Own-price elasticity ${elasticity} is frozen from this product's realised weekly prices; it is applied to the demand level only, not to the spread.`,
          `Demand over the ${horizonDays}-day horizon is the observed daily distribution scaled by the horizon (no resampling).`,
          'The markdown is applied to the product sale price, not to a single invoice.',
          'Competitor prices and promotions are not observed, so cross-price effects are absent.',
        ]
      : [
          'No price-elasticity fit was accepted for this product, so the discount is assumed NOT to change demand; only the price changes.',
          `Demand over the ${horizonDays}-day horizon is the observed daily distribution scaled by the horizon.`,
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
      const returnable = Math.min(finding.allocatedMilli, batch.returnableMilli || 0);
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
    quantityMilli: finding.allocatedMilli || null,
    priceCents: null,
    exclusivityKey: `${product.id}:${finding.batch?.batch.id || 'product'}:units`,
    preference: ACTION_PREFERENCE.hold_review,
    approvalRequired: false,
    executionSupported: true,
    executionNote: 'No inventory operation is required; execution only acknowledges the review decision.',
    financial: conditionalImpact({
      product,
      quantityMilli: finding.allocatedMilli,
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
      formula:
        finding.metrics.safetyStockMethod === 'statistical'
          ? `reorderPoint = D × leadTime + z(α) × σ_d × √leadTime; ${targetFormula(finding.metrics)}`
          : `reorderPoint = D × leadTime + D × safetyDays; ${targetFormula(finding.metrics)}`,
      inputs: [
        { name: 'dailyDemand', value: finding.metrics.dailyRate.toFixed(3), unit: `${product.unit}/day` },
        {
          name: 'dailyDemandStdDev',
          value: (product.demand.stdDevDailyMilli / 1000).toFixed(3),
          unit: `${product.unit}/day`,
        },
        {
          name: 'safetyStock',
          value:
            finding.metrics.safetyStockMethod === 'statistical'
              ? `${formatQty(finding.metrics.safetyStockMilli)} (statistical, z=${finding.metrics.serviceLevelZ?.toFixed(4) ?? 'n/a'}, σ-based)`
              : `${formatQty(finding.metrics.safetyStockMilli)} (policy fallback, ${config.replenishment.safetyDays} days)`,
          unit: product.unit,
        },
        {
          name: 'effectiveServiceLevel',
          value:
            finding.metrics.effectiveServiceLevelPct === null
              ? 'n/a (no variance evidence)'
              : `${finding.metrics.effectiveServiceLevelPct.toFixed(2)}%`,
          unit: 'cycle service level',
        },
        // Lead time is an INPUT of the reorder point, so it belongs in the trace:
        // it is overridable per product/category, and a reader auditing the
        // number must be able to see which value produced it.
        { name: 'leadTimeDays', value: String(config.replenishment.leadTimeDays), unit: 'days' },
        { name: 'reorderPoint', value: formatQty(finding.metrics.reorderPointMilli), unit: product.unit },
        { name: 'inventoryPosition', value: formatQty(finding.metrics.inventoryPositionMilli), unit: product.unit },
        { name: 'targetStock', value: formatQty(finding.metrics.targetStockMilli), unit: product.unit },
        { name: 'piecesPerCarton', value: String(product.piecesPerCarton), unit: 'units' },
      ],
      result: `order ${formatQty(quantityMilli)} ${product.unit} at estimated cost ${costKnown ? formatMoney(estimatedCost) : 'unknown (missing cost)'}`,
      precision: config.rounding.quantity,
    },
    assumptions: [
      finding.metrics.safetyStockMethod === 'statistical'
        ? `Safety stock assumes normally distributed daily demand at a ${(config.replenishment.cycleServiceLevel * 100).toFixed(1)}% cycle service level; the buffer protects against demand noise only, not lead-time variance.`
        : `Demand variance was unavailable, so the configured ${config.replenishment.safetyDays}-day policy buffer was used instead of a statistical one.`,
      'Lead time comes from configuration, not from a supplier record.',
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
    const price = priceReductionCandidate(finding, config, finding.allocatedMilli);
    if (price) candidates.push(price);
  }

  if (finding.condition === 'expired_stock') {
    candidates.push({
      actionType: 'quarantine_disposal',
      finding,
      quantityMilli: finding.allocatedMilli,
      priceCents: null,
      exclusivityKey: `${product.id}:${finding.batch?.batch.id || 'product'}:units`,
      preference: ACTION_PREFERENCE.quarantine_disposal,
      approvalRequired: true,
      executionSupported: false,
      executionNote:
        'Expired stock must follow the existing quarantine/disposal compliance workflow. It cannot be sold.',
      financial: conditionalImpact({
        product,
        quantityMilli: finding.allocatedMilli,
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
      quantityMilli: finding.allocatedMilli,
      priceCents: null,
      exclusivityKey: `${product.id}:product:units`,
      preference: ACTION_PREFERENCE.promotion_review,
      approvalRequired: true,
      executionSupported: false,
      executionNote:
        'No promotion/bundle engine exists. Review the item manually; no automatic markdown is justified without demand evidence.',
      financial: conditionalImpact({
        product,
        quantityMilli: finding.allocatedMilli,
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
  // Lexicographic policy: severity first, then evidence quality, then action
  // family preference. Money is a tie-break only within comparable families;
  // a conditional markdown cannot outrank a modeled supplier credit merely
  // because its optimistic scenario value is larger.
  all.sort(
    (a, b) =>
      priorityRank(a.candidate.finding.priority.class) - priorityRank(b.candidate.finding.priority.class) ||
      CONDITION_RANK[a.candidate.finding.condition] - CONDITION_RANK[b.candidate.finding.condition] ||
      DATA_QUALITY_RANK[a.candidate.finding.dataQuality] - DATA_QUALITY_RANK[b.candidate.finding.dataQuality] ||
      a.candidate.preference - b.candidate.preference ||
      b.candidate.financial.netBenefitCents - a.candidate.financial.netBenefitCents ||
      compareIds(a.candidate.finding.product.id, b.candidate.finding.product.id) ||
      compareIds(String(a.candidate.finding.batch?.batch.id || ''), String(b.candidate.finding.batch?.batch.id || '')) ||
      compareIds(a.candidate.actionType, b.candidate.actionType),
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
