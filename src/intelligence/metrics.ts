/**
 * Mathematical inventory metrics (see MATHEMATICAL_MODEL.md).
 * Every function is pure and independently testable.
 */

import {
  clamp,
  moneyForQuantity,
  quantityForDays,
  rateFromQuantity,
  roundHalfUp,
} from './decimal';
import type { SnapshotBatch, SnapshotProduct } from './snapshot';
import type { ResolvedRuleConfig } from './types';

export interface BatchAssessment {
  batch: SnapshotBatch;
  /** Batch quantity capped by the remaining product availability (no double count). */
  effectiveMilli: number;
  expired: boolean;
  daysRemaining: number | null;
  expectedDemandMilli: number;
  atRiskMilli: number;
}

export interface ProductMetrics {
  daysOfCover: number | null;
  dailyRate: number;
  velocity: number;
  maximumStockMilli: number;
  excessMilli: number;
  reorderPointMilli: number;
  inventoryPositionMilli: number;
  shortfallMilli: number;
  targetStockMilli: number;
  reorderQuantityMilli: number;
  batches: BatchAssessment[];
  agingDays: number | null;
  slowMoving: boolean;
  deadStock: boolean;
  marginFloorCents: number | null;
  maxAllowedDiscountPct: number | null;
}

/**
 * FEFO demand allocation.
 *
 * Demand available to a later batch is reduced by demand already allocated to
 * earlier-expiring batches. An expired batch gets zero expected demand.
 */
export function assessBatches(
  product: SnapshotProduct,
  config: ResolvedRuleConfig,
): BatchAssessment[] {
  let availablePool = Math.max(0, product.availableMilli);
  let allocatedDemand = 0;
  const result: BatchAssessment[] = [];
  for (const batch of product.batches) {
    const effectiveMilli = Math.min(batch.remainingMilli, availablePool);
    availablePool -= effectiveMilli;
    const expired = batch.daysRemaining !== null && batch.daysRemaining < 0;
    if (batch.daysRemaining === null) {
      result.push({
        batch,
        effectiveMilli,
        expired: false,
        daysRemaining: null,
        expectedDemandMilli: 0,
        atRiskMilli: 0,
      });
      continue;
    }
    const expected = expired ? 0 : Math.max(
      0,
      Math.min(
        effectiveMilli,
        quantityForDays(product.demand.dailyRateMicro, batch.daysRemaining) - allocatedDemand,
      ),
    );
    if (!expired) allocatedDemand += expected;
    result.push({
      batch,
      effectiveMilli,
      expired,
      daysRemaining: batch.daysRemaining,
      expectedDemandMilli: expected,
      atRiskMilli: Math.max(0, effectiveMilli - expected),
    });
  }
  return result;
}

export function computeProductMetrics(
  product: SnapshotProduct,
  config: ResolvedRuleConfig,
  agingDays: number | null,
): ProductMetrics {
  const dailyRate = product.demand.dailyRateMicro / 1_000_000;
  // Velocity per *selling* day, so a stockout day is not treated as zero demand.
  const sellingDays = Math.max(1, product.demand.windowDays - product.demand.stockoutDays);
  const velocity = roundHalfUp((product.demand.netUnitsMilli / 1000 / sellingDays) * 1_000_000) / 1_000_000;
  const daysOfCover = dailyRate > 0 ? Math.round((product.availableMilli / 1000 / dailyRate) * 1000) / 1000 : null;

  const targetCoverMilli = quantityForDays(product.demand.dailyRateMicro, config.inventory.targetCoverDays);
  const maximumStockMilli = Math.max(product.reorderLevelMilli, targetCoverMilli);
  const excessMilli = dailyRate > 0
    ? Math.max(0, product.availableMilli - maximumStockMilli)
    : 0;

  const reorderPointMilli = Math.max(
    product.reorderLevelMilli,
    quantityForDays(product.demand.dailyRateMicro, config.replenishment.leadTimeDays) +
      quantityForDays(product.demand.dailyRateMicro, config.replenishment.safetyDays),
  );
  const batches = assessBatches(product, config);
  // Stock expected to expire inside the lead-time + safety horizon cannot cover
  // demand, so it is removed from the usable inventory position.
  const reorderHorizonDays = config.replenishment.leadTimeDays + config.replenishment.safetyDays;
  const atRiskBeforeReorderHorizon = batches
    .filter(item => !item.expired && item.daysRemaining !== null && item.daysRemaining <= reorderHorizonDays)
    .reduce((sum, item) => sum + item.atRiskMilli, 0);
  const inventoryPositionMilli = Math.max(0, product.availableMilli - atRiskBeforeReorderHorizon);
  const shortfallMilli = dailyRate > 0
    ? Math.max(0, reorderPointMilli - inventoryPositionMilli)
    : 0;
  const targetStockMilli = Math.max(
    reorderPointMilli,
    quantityForDays(product.demand.dailyRateMicro, config.inventory.targetCoverDays),
  );
  let reorderQuantityMilli = Math.max(0, targetStockMilli - inventoryPositionMilli);
  if (config.replenishment.roundToCarton && reorderQuantityMilli > 0) {
    const cartonMilli = product.piecesPerCarton * 1000;
    reorderQuantityMilli = Math.ceil(reorderQuantityMilli / cartonMilli) * cartonMilli;
  }

  const slowMoving =
    velocity > 0 &&
    daysOfCover !== null &&
    daysOfCover > config.inventory.slowMovingCoverDays &&
    velocity <= config.inventory.slowMovingVelocityThreshold;
  // Dead stock needs evidence of age; zero recorded sales alone is insufficient
  // data and must never by itself trigger a discount recommendation.
  const deadStock =
    product.availableMilli > 0 &&
    product.demand.netUnitsMilli === 0 &&
    agingDays !== null &&
    agingDays >= config.inventory.deadStockDays;

  let marginFloorCents: number | null = null;
  let maxAllowedDiscountPct: number | null = null;
  if (product.hasCost && product.hasPrice) {
    const margin = config.margin.minimumGrossMarginPct / 100;
    marginFloorCents = Math.ceil(product.costCents / (1 - margin));
    if (marginFloorCents < product.priceCents) {
      maxAllowedDiscountPct = Math.floor((1 - marginFloorCents / product.priceCents) * 10000) / 100;
    } else {
      maxAllowedDiscountPct = 0;
    }
  }

  return {
    daysOfCover,
    dailyRate,
    velocity,
    maximumStockMilli,
    excessMilli,
    reorderPointMilli,
    inventoryPositionMilli,
    shortfallMilli,
    targetStockMilli,
    reorderQuantityMilli,
    batches,
    agingDays,
    slowMoving,
    deadStock,
    marginFloorCents,
    maxAllowedDiscountPct,
  };
}

export function exposureCents(product: SnapshotProduct, quantityMilli: number): number {
  return moneyForQuantity(product.costCents, quantityMilli);
}

export function normalizedExposure(valueCents: number, config: ResolvedRuleConfig): number {
  return clamp(valueCents / Math.max(1, config.inventory.highExposureCents * 4), 0, 1);
}

export function reorderPointFromDemand(
  dailyRateMicro: number,
  leadTimeDays: number,
  safetyDays: number,
  reorderLevelMilli: number,
): number {
  return Math.max(
    reorderLevelMilli,
    quantityForDays(dailyRateMicro, leadTimeDays) + quantityForDays(dailyRateMicro, safetyDays),
  );
}

export function dailyRateFromSales(units: number, days: number): number {
  if (units <= 0 || days <= 0) return 0;
  return rateFromQuantity(roundHalfUp(units * 1000), days);
}

export function turnoverRatio(cogsCents: number, averageInventoryValueCents: number | null): number | null {
  if (!averageInventoryValueCents || averageInventoryValueCents <= 0) return null;
  return Math.round((cogsCents / averageInventoryValueCents) * 10000) / 10000;
}
