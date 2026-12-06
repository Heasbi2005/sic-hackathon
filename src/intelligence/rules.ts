/**
 * Layer B — deterministic rule evaluation.
 *
 * Each rule is a pure function of the snapshot, metrics and configuration.
 * Rules only classify conditions and produce evidence/traces; they do not pick
 * quantities or prices (that is the candidate generator's job).
 */

import { clamp, formatMoney, formatQty, fromMilli, moneyForQuantity, roundHalfUp, stableHash } from './decimal';
import { normalizedExposure, type BatchAssessment, type ProductMetrics } from './metrics';
import { assessPriority } from './priority';
import type { SnapshotProduct } from './snapshot';
import type {
  CalculationTrace,
  ConditionType,
  DataQualityStatus,
  EvidenceItem,
  PriorityAssessment,
  ResolvedRuleConfig,
} from './types';

export interface Finding {
  id: string;
  condition: ConditionType;
  product: SnapshotProduct;
  metrics: ProductMetrics;
  batch: BatchAssessment | null;
  priority: PriorityAssessment;
  /** Quantity the condition exposes before overlap resolution. */
  atRiskMilli: number;
  /** Quantity this finding may claim after canonical allocation; never overlaps another finding. */
  allocatedMilli: number;
  exposureCents: number;
  dataQuality: DataQualityStatus;
  evidence: EvidenceItem[];
  trace: CalculationTrace;
}

const source = {
  stock: 'products.quantity',
  price: 'products.sale_price',
  cost: 'products.cost_price',
  reorder: 'products.reorder_level',
  batch: 'product_batches.quantity_remaining',
  expiry: 'product_batches.expiry_date',
  sales: 'sales + sale_items (confirmed, net of returned quantity)',
  movements: 'inventory_movements',
};

function findingId(condition: ConditionType, productId: string, batchId: string | null, discriminator = ''): string {
  return `find-${stableHash({ condition, productId, batchId, discriminator }).slice(0, 12)}`;
}

function money(valueCents: number): string {
  return formatMoney(valueCents);
}

function evidenceForProduct(product: SnapshotProduct, metrics: ProductMetrics): EvidenceItem[] {
  return [
    {
      label: 'Available quantity',
      value: formatQty(product.availableMilli),
      source: source.stock,
    },
    {
      label: 'Deterministic daily demand',
      value: metrics.dailyRate.toFixed(3),
      source: source.sales,
    },
    {
      label: 'Days of cover',
      value: metrics.daysOfCover === null ? 'not available (zero demand)' : metrics.daysOfCover.toFixed(1),
      source: `${source.stock} / ${source.sales}`,
    },
    {
      label: 'Reorder level (policy)',
      value: formatQty(product.reorderLevelMilli),
      source: source.reorder,
    },
  ];
}

export function evaluateRules(
  product: SnapshotProduct,
  metrics: ProductMetrics,
  config: ResolvedRuleConfig,
): Finding[] {
  const findings: Finding[] = [];
  const baseEvidence = evidenceForProduct(product, metrics);
  const warningDays = config.expiry.categoryWarningDays[product.category] ?? config.expiry.warningDays;

  // -------------------------------------------------------------------------
  // Rule EXPIRED_STOCK — expired batches are never sellable.
  // -------------------------------------------------------------------------
  for (const assessment of metrics.batches) {
    if (!assessment.expired || assessment.effectiveMilli <= 0) continue;
    const exposure = moneyForQuantity(product.costCents, assessment.effectiveMilli);
    const priority = assessPriority({
      rule: 'EXPIRED_STOCK',
      class: 'critical',
      expiryRisk: 1,
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: 0,
      operationalUrgency: 1,
    });
    findings.push({
      id: findingId('expired_stock', product.id, assessment.batch.id),
      condition: 'expired_stock',
      product,
      metrics,
      batch: assessment,
      priority,
      atRiskMilli: assessment.effectiveMilli,
      allocatedMilli: assessment.effectiveMilli,
      exposureCents: exposure,
      dataQuality: product.quality === 'blocked' ? 'blocked' : 'validated',
      evidence: [
        ...baseEvidence,
        {
          label: 'Batch quantity',
          value: formatQty(assessment.effectiveMilli),
          source: source.batch,
        },
        {
          label: 'Expiry date',
          value: assessment.batch.expiryDate || 'missing',
          source: source.expiry,
        },
        {
          label: 'Batch status',
          value: assessment.batch.status,
          source: source.batch,
        },
      ],
      trace: {
        formula: 'expired = daysRemaining < 0; atRisk = batchQuantity',
        inputs: [
          { name: 'daysRemaining', value: String(assessment.daysRemaining), unit: 'days' },
          { name: 'batchQuantity', value: formatQty(assessment.effectiveMilli), unit: product.unit },
        ],
        result: `${formatQty(assessment.effectiveMilli)} ${product.unit} expired and must not be sold`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule EXPIRY_RISK — expiring batch with quantity beyond expected demand.
  // -------------------------------------------------------------------------
  for (const assessment of metrics.batches) {
    if (assessment.expired) continue;
    if (assessment.daysRemaining === null) continue;
    if (assessment.daysRemaining < 0 || assessment.daysRemaining > warningDays) continue;
    if (assessment.atRiskMilli <= 0) continue;
    const exposure = moneyForQuantity(product.costCents, assessment.atRiskMilli);
    const priority = assessPriority({
      rule: 'EXPIRY_RISK',
      class: assessment.daysRemaining <= config.expiry.criticalDays ? 'critical' : 'high',
      expiryRisk: clamp(1 - assessment.daysRemaining / Math.max(1, warningDays), 0, 1),
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: 0,
      operationalUrgency:
        assessment.daysRemaining <= config.expiry.criticalDays ? 0.9 : 0.6,
    });
    findings.push({
      id: findingId('expiry_risk', product.id, assessment.batch.id, String(assessment.daysRemaining)),
      condition: 'expiry_risk',
      product,
      metrics,
      batch: assessment,
      priority,
      atRiskMilli: assessment.atRiskMilli,
      allocatedMilli: assessment.atRiskMilli,
      exposureCents: exposure,
      dataQuality: product.demand.quality,
      evidence: [
        ...baseEvidence,
        {
          label: 'Batch quantity',
          value: formatQty(assessment.effectiveMilli),
          source: source.batch,
        },
        {
          label: 'Remaining shelf life',
          value: `${assessment.daysRemaining} day(s)`,
          source: source.expiry,
        },
        {
          label: 'Expected demand before expiry',
          value: `${formatQty(assessment.expectedDemandMilli)} ${product.unit}`,
          source: `${source.sales} × ${source.expiry}`,
        },
        {
          label: 'Configured expiry warning window',
          value: `${warningDays} day(s)`,
          source: 'rules configuration',
        },
      ],
      trace: {
        formula: 'atRisk = max(0, batchQuantity − expectedDemandBeforeExpiry)',
        inputs: [
          { name: 'batchQuantity', value: formatQty(assessment.effectiveMilli), unit: product.unit },
          { name: 'dailyDemand', value: metrics.dailyRate.toFixed(3), unit: `${product.unit}/day` },
          { name: 'daysRemaining', value: String(assessment.daysRemaining), unit: 'days' },
          { name: 'expectedDemandBeforeExpiry', value: formatQty(assessment.expectedDemandMilli), unit: product.unit },
        ],
        result: `${formatQty(assessment.effectiveMilli)} − ${formatQty(assessment.expectedDemandMilli)} = ${formatQty(assessment.atRiskMilli)} ${product.unit} at risk`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule OVERSTOCK — stock above the configured maximum cover.
  // -------------------------------------------------------------------------
  if (metrics.excessMilli > 0 && product.demand.dailyRateMicro > 0) {
    const exposure = moneyForQuantity(product.costCents, metrics.excessMilli);
    const priority = assessPriority({
      rule: 'OVERSTOCK',
      class: exposure >= config.inventory.highExposureCents ? 'high' : 'medium',
      expiryRisk: 0,
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: 0,
      operationalUrgency: 0.35,
    });
    findings.push({
      id: findingId('overstock', product.id, null),
      condition: 'overstock',
      product,
      metrics,
      batch: null,
      priority,
      atRiskMilli: metrics.excessMilli,
      allocatedMilli: metrics.excessMilli,
      exposureCents: exposure,
      dataQuality: product.demand.quality,
      evidence: [
        ...baseEvidence,
        {
          label: 'Maximum stock (configured cover)',
          value: formatQty(metrics.maximumStockMilli),
          source: 'rules configuration × demand',
        },
        {
          label: 'Excess above maximum',
          value: formatQty(metrics.excessMilli),
          source: `${source.stock} − maximum stock`,
        },
      ],
      trace: {
        formula: 'excess = max(0, available − max(reorderLevel, dailyDemand × targetCoverDays))',
        inputs: [
          { name: 'available', value: formatQty(product.availableMilli), unit: product.unit },
          { name: 'dailyDemand', value: metrics.dailyRate.toFixed(3), unit: `${product.unit}/day` },
          { name: 'targetCoverDays', value: String(config.inventory.targetCoverDays), unit: 'days' },
          { name: 'maximumStock', value: formatQty(metrics.maximumStockMilli), unit: product.unit },
        ],
        result: `${formatQty(product.availableMilli)} − ${formatQty(metrics.maximumStockMilli)} = ${formatQty(metrics.excessMilli)} ${product.unit}`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule SLOW_MOVING — low velocity with long cover.
  // -------------------------------------------------------------------------
  if (metrics.slowMoving && product.availableMilli > 0) {
    const exposure = moneyForQuantity(product.costCents, product.availableMilli);
    const priority = assessPriority({
      rule: 'SLOW_MOVING',
      class: 'medium',
      expiryRisk: 0,
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: 0,
      operationalUrgency: 0.25,
    });
    findings.push({
      id: findingId('slow_moving', product.id, null),
      condition: 'slow_moving',
      product,
      metrics,
      batch: null,
      priority,
      atRiskMilli: product.availableMilli,
      allocatedMilli: product.availableMilli,
      exposureCents: exposure,
      dataQuality: product.demand.quality,
      evidence: [
        ...baseEvidence,
        {
          label: 'Sales velocity (selling days)',
          value: `${metrics.velocity.toFixed(3)} ${product.unit}/day`,
          source: source.sales,
        },
        {
          label: 'Coverage threshold',
          value: `${config.inventory.slowMovingCoverDays} day(s) at ≤ ${config.inventory.slowMovingVelocityThreshold} ${product.unit}/day`,
          source: 'rules configuration',
        },
      ],
      trace: {
        formula: 'slowMoving = velocity > 0 AND daysOfCover > slowMovingCoverDays AND velocity ≤ velocityThreshold',
        inputs: [
          { name: 'velocity', value: metrics.velocity.toFixed(3), unit: `${product.unit}/day` },
          { name: 'daysOfCover', value: metrics.daysOfCover?.toFixed(2) || 'n/a', unit: 'days' },
        ],
        result: `slow-moving with ${formatQty(product.availableMilli)} ${product.unit} on hand`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule DEAD_STOCK — no sales and confirmed age beyond threshold.
  // -------------------------------------------------------------------------
  if (metrics.deadStock) {
    const exposure = moneyForQuantity(product.costCents, product.availableMilli);
    const priority = assessPriority({
      rule: 'DEAD_STOCK',
      class: 'medium',
      expiryRisk: 0,
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: 0,
      operationalUrgency: 0.3,
    });
    findings.push({
      id: findingId('dead_stock', product.id, null),
      condition: 'dead_stock',
      product,
      metrics,
      batch: null,
      priority,
      atRiskMilli: product.availableMilli,
      allocatedMilli: product.availableMilli,
      exposureCents: exposure,
      dataQuality: 'validated',
      evidence: [
        ...baseEvidence,
        {
          label: 'Net units sold in the observation window',
          value: formatQty(product.demand.netUnitsMilli),
          source: source.sales,
        },
        {
          label: 'Age since last confirmed stock-in',
          value: `${metrics.agingDays} day(s)`,
          source: source.movements,
        },
        {
          label: 'Dead-stock age threshold',
          value: `${config.inventory.deadStockDays} day(s)`,
          source: 'rules configuration',
        },
      ],
      trace: {
        formula: 'deadStock = available > 0 AND netUnitsSold = 0 AND age ≥ deadStockDays',
        inputs: [
          { name: 'netUnitsSold', value: formatQty(product.demand.netUnitsMilli), unit: product.unit },
          { name: 'age', value: String(metrics.agingDays), unit: 'days' },
        ],
        result: `${formatQty(product.availableMilli)} ${product.unit} with no recorded sales for ${metrics.agingDays} days`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule REPLENISHMENT — inventory position below the reorder point.
  // -------------------------------------------------------------------------
  if (metrics.shortfallMilli > 0 && metrics.dailyRate > 0 && metrics.reorderQuantityMilli > 0) {
    const exposure = moneyForQuantity(product.costCents, metrics.shortfallMilli);
    const positionAtOrBelowZero = metrics.inventoryPositionMilli <= 0;
    const priority = assessPriority({
      rule: 'REPLENISHMENT',
      class: positionAtOrBelowZero || metrics.shortfallMilli >= metrics.reorderPointMilli / 2 ? 'high' : 'medium',
      expiryRisk: 0,
      financialExposure: normalizedExposure(exposure, config),
      shortageImpact: clamp(metrics.shortfallMilli / Math.max(1, metrics.reorderPointMilli), 0, 1),
      operationalUrgency: positionAtOrBelowZero ? 0.95 : 0.55,
    });
    findings.push({
      id: findingId('replenishment_shortage', product.id, null),
      condition: 'replenishment_shortage',
      product,
      metrics,
      batch: null,
      priority,
      atRiskMilli: metrics.shortfallMilli,
      allocatedMilli: metrics.shortfallMilli,
      exposureCents: exposure,
      dataQuality: product.hasCost ? 'validated' : 'partially_validated',
      evidence: [
        ...baseEvidence,
        {
          label: 'Inventory position',
          value: formatQty(metrics.inventoryPositionMilli),
          source: source.stock,
        },
        {
          label: 'Reorder point',
          value: formatQty(metrics.reorderPointMilli),
          source: `dailyDemand × (leadTime ${config.replenishment.leadTimeDays}d + safety ${config.replenishment.safetyDays}d)`,
        },
        {
          label: 'Outstanding purchase orders',
          value: 'not available in source data',
          source: 'data gap',
        },
      ],
      trace: {
        formula: 'reorderPoint = dailyDemand × leadTimeDays + dailyDemand × safetyDays; shortfall = max(0, reorderPoint − inventoryPosition)',
        inputs: [
          { name: 'dailyDemand', value: metrics.dailyRate.toFixed(3), unit: `${product.unit}/day` },
          { name: 'leadTimeDays', value: String(config.replenishment.leadTimeDays), unit: 'days' },
          { name: 'safetyDays', value: String(config.replenishment.safetyDays), unit: 'days' },
          { name: 'inventoryPosition', value: formatQty(metrics.inventoryPositionMilli), unit: product.unit },
          { name: 'reorderPoint', value: formatQty(metrics.reorderPointMilli), unit: product.unit },
        ],
        result: `${formatQty(metrics.reorderPointMilli)} − ${formatQty(metrics.inventoryPositionMilli)} = ${formatQty(metrics.shortfallMilli)} ${product.unit} short`,
        precision: config.rounding.quantity,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Rule MARGIN_FLOOR — current price is already below the permitted margin.
  // -------------------------------------------------------------------------
  if (
    product.hasCost &&
    product.hasPrice &&
    metrics.marginFloorCents !== null &&
    product.priceCents < metrics.marginFloorCents
  ) {
    const priority = assessPriority({
      rule: 'MARGIN_FLOOR',
      class: 'high',
      expiryRisk: 0,
      financialExposure: 0.25,
      shortageImpact: 0,
      operationalUrgency: 0.7,
    });
    findings.push({
      id: findingId('margin_floor_breach', product.id, null),
      condition: 'margin_floor_breach',
      product,
      metrics,
      batch: null,
      priority,
      atRiskMilli: 0,
      allocatedMilli: 0,
      exposureCents: 0,
      dataQuality: 'validated',
      evidence: [
        {
          label: 'Current selling price',
          value: money(product.priceCents),
          source: source.price,
        },
        {
          label: 'Unit cost',
          value: money(product.costCents),
          source: source.cost,
        },
        {
          label: 'Minimum permitted price',
          value: money(metrics.marginFloorCents),
          source: 'rules configuration',
        },
      ],
      trace: {
        formula: 'minimumPrice = cost / (1 − minimumGrossMarginPct/100)',
        inputs: [
          { name: 'cost', value: money(product.costCents), unit: 'currency' },
          { name: 'minimumGrossMarginPct', value: String(config.margin.minimumGrossMarginPct), unit: '%' },
        ],
        result: `price ${money(product.priceCents)} < minimum ${money(metrics.marginFloorCents)}`,
        precision: config.rounding.money,
      },
    });
  }

  return findings;
}

export function findBatchesWithinWarningWindow(
  product: SnapshotProduct,
  config: ResolvedRuleConfig,
): BatchAssessment[] {
  const warningDays = config.expiry.categoryWarningDays[product.category] ?? config.expiry.warningDays;
  return product.batches
    .filter(batch => batch.daysRemaining !== null && batch.daysRemaining >= 0 && batch.daysRemaining <= warningDays)
    .map(batch => ({
      batch,
      effectiveMilli: Math.min(batch.remainingMilli, product.availableMilli),
      expired: false,
      daysRemaining: batch.daysRemaining,
      expectedDemandMilli: 0,
      atRiskMilli: 0,
    }));
}

export function roundPct(value: number): number {
  return roundHalfUp(value * 100) / 100;
}

export function displayQty(milli: number): string {
  return formatQty(milli);
}

export function displayMoney(cents: number): string {
  return money(cents);
}

export function unitPriceFromMilli(cents: number): number {
  return fromMilli(cents);
}
