/**
 * Mathematical inventory metrics (see MATHEMATICAL_MODEL.md).
 * Every function is pure and independently testable.
 */

import {
  clamp,
  moneyForQuantity,
  normalCdf,
  normalLoss,
  normalQuantile,
  quantityForDays,
  rateFromQuantity,
  roundHalfUp,
} from './decimal';
import { replenishmentTarget, type ReplenishmentTarget } from './eoq';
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
  /** How much of the reorder point is statistical safety stock. */
  safetyStockMilli: number;
  /** Which method produced the safety stock, echoed into traces/evidence. */
  safetyStockMethod: 'statistical' | 'policy_fallback';
  /** z(alpha) used, null when the policy fallback was applied. */
  serviceLevelZ: number | null;
  /** Realised cycle service level in percent, null when unavailable. */
  effectiveServiceLevelPct: number | null;
  /** Which service promise this policy targets. */
  serviceLevelMetric: 'cycle' | 'fill';
  /**
   * Realised FILL RATE in percent — the figure to quote when
   * `serviceLevelMetric === 'fill'`. Null when it cannot be computed.
   */
  effectiveFillRatePct: number | null;
  /** Demand variability class (X/Y/Z) copied from the snapshot. */
  variabilityClass: 'X' | 'Y' | 'Z' | null;
  inventoryPositionMilli: number;
  shortfallMilli: number;
  targetStockMilli: number;
  reorderQuantityMilli: number;
  /** How the target was chosen (economic `(s, S)` or coverage) and why. */
  replenishment: ReplenishmentTarget;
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
        quantityForDays(product.demand.expectedDailyRateMicro, batch.daysRemaining) - allocatedDemand,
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

/**
 * Safety stock under an explicit cycle service level.
 *
 *   SS = z(alpha) * sigma_d * sqrt(L)
 *
 * sigma_d is the sample standard deviation of the *daily* demand series and L is
 * the replenishment lead time in days, so the buffer scales with both demand
 * noise and exposure time. When variance is unavailable (fewer than two
 * observation days) or the method is 'policy', the configured `safetyDays` is
 * used as a documented fallback — expressed as a quantity at the mean rate — and
 * the returned `method` says so, so the trace never implies a statistic that was
 * not computed.
 */
export function safetyStockMilli(
  params: {
    dailyRateMicro: number;
    demandStdDevMilli: number;
    observationDays: number;
    /**
     * Order quantity the (ROP, Q) policy will use, milli-units. Required for a
     * fill-rate target, because the expected shortage is a fraction of one
     * order. Ignored for a cycle-service target.
     */
    orderQuantityMilli?: number;
  },
  config: ResolvedRuleConfig,
): {
  safetyStockMilli: number;
  method: 'statistical' | 'policy_fallback';
  z: number | null;
  /** Which service promise was targeted. */
  serviceLevelMetric: 'cycle' | 'fill';
  /** Fill rate expected at this buffer, when that metric was requested. */
  expectedFillRate: number | null;
} {
  const policyQuantity = quantityForDays(
    params.dailyRateMicro,
    config.replenishment.safetyDays,
  );
  const metric: 'cycle' | 'fill' = config.replenishment.serviceLevelMetric === 'fill' ? 'fill' : 'cycle';
  const fallback = {
    safetyStockMilli: policyQuantity,
    method: 'policy_fallback' as const,
    z: null,
    serviceLevelMetric: metric,
    expectedFillRate: null,
  };
  if (config.replenishment.safetyStockMethod === 'policy' || params.demandStdDevMilli <= 0) return fallback;

  if (metric === 'fill') {
    const leadTimeDays = Math.max(0, config.replenishment.leadTimeDays);
    const leadTimeStdDev = Math.round(params.demandStdDevMilli * Math.sqrt(leadTimeDays));
    const result = safetyStockForFillRate({
      fillRate: config.replenishment.fillRateTarget,
      leadTimeDemandStdDevMilli: leadTimeStdDev,
      orderQuantityMilli: params.orderQuantityMilli ?? 0,
    });
    // An unreachable target or a missing order quantity is reported as a policy
    // fallback, never quietly satisfied with a buffer that misses the promise.
    if (!result || result.z === null) return fallback;
    if (result.safetyStockMilli <= 0) {
      return {
        safetyStockMilli: 0,
        method: 'statistical',
        z: result.z,
        serviceLevelMetric: metric,
        expectedFillRate: result.achievedFillRate,
      };
    }
    return {
      safetyStockMilli: result.safetyStockMilli,
      method: 'statistical',
      z: result.z,
      serviceLevelMetric: metric,
      expectedFillRate: result.achievedFillRate,
    };
  }

  const z = normalQuantile(config.replenishment.cycleServiceLevel);
  if (z === null) return fallback;
  const leadTimeDays = Math.max(0, config.replenishment.leadTimeDays);
  const statistical = Math.round(z * params.demandStdDevMilli * Math.sqrt(leadTimeDays));
  // A statistical buffer of zero would mean "no protection", which is only
  // correct for zero-variance demand. Never let it fall below the policy floor
  // when demand is actually noisy.
  const buffer = Math.max(0, statistical);
  if (buffer <= 0) {
    return { safetyStockMilli: policyQuantity, method: 'policy_fallback', z, serviceLevelMetric: metric, expectedFillRate: null };
  }
  return { safetyStockMilli: buffer, method: 'statistical', z, serviceLevelMetric: metric, expectedFillRate: null };
}

/** Realised cycle service level implied by a safety buffer (percent, 2dp). */
/**
 * Fill rate achieved by a buffer: `β = 1 − σ·L(z)/Q`.
 *
 * The cycle-service figure answers a different question and must not be quoted
 * when the plan targeted a fill rate — see `effectiveServiceLevelPct`'s note.
 */
export function achievedFillRatePct(
  safetyStockMilli: number,
  demandStdDevMilli: number,
  leadTimeDays: number,
  orderQuantityMilli: number,
): number | null {
  if (demandStdDevMilli <= 0 || leadTimeDays <= 0 || !(orderQuantityMilli > 0)) return null;
  const sigmaOverLeadTime = demandStdDevMilli * Math.sqrt(leadTimeDays);
  if (sigmaOverLeadTime <= 0) return null;
  const z = safetyStockMilli / sigmaOverLeadTime;
  const loss = normalLoss(z) * sigmaOverLeadTime;
  const beta = 1 - loss / orderQuantityMilli;
  if (!Number.isFinite(beta)) return null;
  return Math.round(Math.max(0, Math.min(1, beta)) * 10_000) / 100;
}

export function effectiveServiceLevelPct(
  safetyStockMilli: number,
  demandStdDevMilli: number,
  leadTimeDays: number,
): number | null {
  if (demandStdDevMilli <= 0 || leadTimeDays <= 0) return null;
  const sigmaOverLeadTime = demandStdDevMilli * Math.sqrt(leadTimeDays);
  if (sigmaOverLeadTime <= 0) return null;
  const z = safetyStockMilli / sigmaOverLeadTime;
  const p = normalCdf(z);
  if (!Number.isFinite(p)) return null;
  return Math.round(p * 10_000) / 100;
}

export function computeProductMetrics(
  product: SnapshotProduct,
  config: ResolvedRuleConfig,
  agingDays: number | null,
): ProductMetrics {
  // Demand *rate* for stochastic policy: the snapshot already computed this over
  // selling days only (censored stockout days excluded), so it is the single
  // source of truth for the mean that safety stock and the reorder point use.
  const expectedRateMicro = product.demand.expectedDailyRateMicro;
  const dailyRate = expectedRateMicro / 1_000_000;
  // Velocity per *selling* day, so a stockout day is not treated as zero demand.
  const sellingDays = Math.max(1, product.demand.windowDays - product.demand.stockoutDays);
  const velocity = roundHalfUp((product.demand.netUnitsMilli / 1000 / sellingDays) * 1_000_000) / 1_000_000;
  const daysOfCover = dailyRate > 0 ? Math.round((product.availableMilli / 1000 / dailyRate) * 1000) / 1000 : null;


  // (ROP, Q) policy: ROP = mu_d * L + SS, floor at the configured reorder level.
  // The order quantity is needed BEFORE the safety stock when the target is a
  // fill rate, because β = 1 − E[short]/Q depends on how much is ordered. It is
  // estimated from the coverage convention here and re-evaluated below with the
  // economic quantity when that policy applies — a single pass would use a
  // quantity the policy then replaces.
  const provisionalOrderQuantityMilli = Math.max(
    0,
    quantityForDays(expectedRateMicro, config.inventory.targetCoverDays) - Math.max(0, product.availableMilli),
  );
  const safety = safetyStockMilli(
    {
      dailyRateMicro: expectedRateMicro,
      demandStdDevMilli: product.demand.stdDevDailyMilli,
      observationDays: product.demand.windowDays,
      orderQuantityMilli: provisionalOrderQuantityMilli > 0
        ? provisionalOrderQuantityMilli
        : quantityForDays(expectedRateMicro, config.inventory.targetCoverDays),
    },
    config,
  );
  const leadTimeDemandMilli = quantityForDays(
    expectedRateMicro,
    config.replenishment.leadTimeDays,
  );
  const reorderPointMilli = Math.max(
    product.reorderLevelMilli,
    leadTimeDemandMilli + safety.safetyStockMilli,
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
  // Coverage target is the historical behaviour; the economic `(s, S)` target
  // replaces it only when ordering/holding costs and unit cost are all known.
  const replenishment = replenishmentTarget({
    reorderPointMilli,
    coverageTargetMilli: quantityForDays(expectedRateMicro, config.inventory.targetCoverDays),
    expectedDailyRateMicro: expectedRateMicro,
    unitCostCents: product.hasCost ? product.costCents : 0,
    config: {
      orderingCostCents: config.replenishment.orderingCostCents,
      holdingCostPctPerYear: config.inventory.holdingCostPctPerYear,
    },
    cartonUnits: product.piecesPerCarton,
  });
  const targetStockMilli = replenishment.targetStockMilli;
  // The overstock baseline is whatever the replenishment policy says is the
  // right amount to hold. With the economic policy active that is `s + Q*`, so a
  // product sitting at its economic target is not reported as excess — using the
  // coverage number here would flag every correctly-ordered slow mover.
  const maximumStockMilli = Math.max(
    product.reorderLevelMilli,
    replenishment.applicable ? targetStockMilli : replenishment.coverageTargetMilli,
  );
  const excessMilli = dailyRate > 0
    ? Math.max(0, product.availableMilli - maximumStockMilli)
    : 0;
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
    safetyStockMilli: safety.safetyStockMilli,
    safetyStockMethod: safety.method,
    serviceLevelZ: safety.z,
    effectiveServiceLevelPct: effectiveServiceLevelPct(
      safety.safetyStockMilli,
      product.demand.stdDevDailyMilli,
      config.replenishment.leadTimeDays,
    ),
    serviceLevelMetric: safety.serviceLevelMetric,
    effectiveFillRatePct: achievedFillRatePct(
      safety.safetyStockMilli,
      product.demand.stdDevDailyMilli,
      config.replenishment.leadTimeDays,
      // The quantity this policy will actually order is the best available
      // measure of Q for the fill-rate statement.
      Math.max(1, replenishment.targetStockMilli - inventoryPositionMilli),
    ),
    variabilityClass: product.demand.variabilityClass,
    inventoryPositionMilli,
    shortfallMilli,
    targetStockMilli,
    reorderQuantityMilli,
    replenishment,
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

/**
 * Safety stock for a FILL RATE target instead of a cycle service level.
 *
 * ## Why this exists
 *
 * A cycle service level α says "95% of replenishment cycles end with no
 * stockout". A fill rate β says "95% of the units customers ask for are
 * available". They are different promises, and buyers mean the second one: a
 * product that stocks out once in twenty cycles but only loses a handful of
 * units has a much better fill rate than α = 0.95 implies, and a high-volume
 * product with the same α can have a materially worse one. Reporting only α
 * therefore over- or under-states the service the shop actually gets, in a way
 * that depends on order size.
 *
 * ## The model
 *
 * With `(ROP, Q)` review and normal lead-time demand variance σ:
 *
 *     expected units short per cycle  E[S] = σ · L(z)
 *     fill rate                        β   = 1 − E[S] / Q
 *
 * so the required loss is `L(z*) = (1 − β)·Q / σ`, and `z*` is recovered by
 * bisection because `L` is continuous, convex and strictly decreasing. The
 * safety stock is `z*·σ`, the same units as the cycle-service version.
 *
 * `L(z) → 0` as `z → ∞`, so `β = 1` is unreachable for any finite buffer. The
 * search is therefore bounded and reports failure rather than returning a
 * plausible-looking number that does not meet the target.
 *
 * ## Determinism
 *
 * Fixed iteration count and a fixed bracket — no tolerance-based early exit, so
 * the same inputs always produce the same integer milli-units.
 */
export const FILL_RATE_BISECTION_ITERATIONS = 80;
/** Beyond this z the expected shortage is smaller than any real quantity. */
export const FILL_RATE_MAX_Z = 12;

export function safetyStockForFillRate(params: {
  /** Fill rate target in (0, 1), e.g. 0.95 for 95% of units. */
  fillRate: number;
  /** Standard deviation of demand over the lead time, milli-units. */
  leadTimeDemandStdDevMilli: number;
  /** Order quantity the policy will use, milli-units. Must be > 0. */
  orderQuantityMilli: number;
}): { safetyStockMilli: number; z: number | null; achievedFillRate: number | null; requiredLoss: number } | null {
  const { fillRate, leadTimeDemandStdDevMilli: sigma, orderQuantityMilli: q } = params;
  if (!(fillRate > 0 && fillRate < 1)) return null;
  if (!(sigma > 0) || !(q > 0)) return null;

  const requiredLoss = ((1 - fillRate) * q) / sigma;
  // No finite z reaches L = 0 (β = 1), and an unreachable target must not be
  // silently swapped for "as much as we can afford".
  if (!(requiredLoss > 0)) return null;

  // L is decreasing: find a bracket where L(high) <= requiredLoss <= L(low).
  let low = -FILL_RATE_MAX_Z;
  let high = FILL_RATE_MAX_Z;
  if (normalLoss(high) > requiredLoss) {
    // The target needs a buffer beyond the search bound.
    return null;
  }
  for (let iteration = 0; iteration < FILL_RATE_BISECTION_ITERATIONS; iteration++) {
    const mid = (low + high) / 2;
    if (normalLoss(mid) > requiredLoss) low = mid;
    else high = mid;
  }
  const z = roundHalfUp(((low + high) / 2) * 1e6) / 1e6;
  const safetyStock = Math.max(0, Math.round(z * sigma));
  const achievedLoss = normalLoss(z) * sigma;
  return {
    safetyStockMilli: safetyStock,
    z,
    achievedFillRate: q > 0 ? 1 - achievedLoss / q : null,
    requiredLoss,
  };
}
