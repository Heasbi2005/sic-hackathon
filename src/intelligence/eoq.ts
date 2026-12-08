/**
 * src/intelligence/eoq.ts — economic order quantity and (s, S) policy.
 *
 * ## What was missing
 *
 * Replenishment ordered up to `max(reorderPoint, D · targetCoverDays)`. That
 * number came from a *coverage* convention, not from an economic trade-off: it
 * ignores that placing an order costs money (freight, receiving, admin) and that
 * holding stock costs money (capital, storage, shrinkage). A shop ordering every
 * week and a shop ordering every quarter landed on the same target.
 *
 * ## The model
 *
 *   EOQ    Q* = sqrt(2 · K · D / h)
 *   TC(Q)       = K·D/Q + h·Q/2
 *
 * with `K` the fixed cost per order and `h` the annual holding cost per unit.
 * The optimum is where the two terms are equal — that identity is asserted in
 * the tests, because it is the definition of the economic order quantity and a
 * regression that breaks it means the formula is wrong.
 *
 * `(s, S)`: reorder at `s = reorderPoint` (from `metrics.ts`), order up to
 * `S = max(reorderPoint, EOQ)`.
 *
 * ## Why this stays deterministic
 *
 * `K`, `h` and `D` are integers or integer-derived; the only irrational step is
 * the square root, which is rounded to a fixed number of decimals before use. No
 * clock, no randomness, no floating comparison in a comparison path.
 *
 * ## When it does not apply
 *
 * With `D = 0` there is no ordering problem, and with `K = 0` or `h = 0` there is
 * no trade-off to optimise: an EOQ of infinity (order as rarely as possible) or
 * of zero (order constantly) is a modelling artefact. In those cases this module
 * returns `null` and the engine keeps the coverage-based target, reporting that
 * the economic model was not applicable rather than inventing a number.
 */

import { roundHalfUp } from './decimal';

/** Fallback annual holding-cost rate when no product-specific one exists. */
export const DEFAULT_HOLDING_COST_PCT = 0.20;

export interface EoqInputs {
  /** Fixed cost of placing one order, cents. */
  orderingCostCents: number;
  /** Expected annual demand, units. */
  annualDemandUnits: number;
  /** Annual holding cost per unit per year, cents. */
  holdingCostPerUnitCents: number;
}

export interface EoqResult {
  /** Economic order quantity, units (may be fractional). */
  eoqUnits: number;
  /** Total annual cost at the EOQ, cents. */
  totalCostCents: number;
  orderingCostCents: number;
  holdingCostCents: number;
  /** Orders per year at the EOQ. */
  ordersPerYear: number;
}

/**
 * Annual holding cost per unit from a percentage of unit cost.
 * Rounded to whole cents so it can enter integer arithmetic.
 */
export function holdingCostPerUnitCents(unitCostCents: number, pctPerYear: number): number {
  if (!Number.isFinite(unitCostCents) || unitCostCents <= 0) return 0;
  if (!Number.isFinite(pctPerYear) || pctPerYear <= 0) return 0;
  return Math.max(0, Math.round(unitCostCents * pctPerYear));
}

/** Total annual cost of ordering `qty` units at a time. */
export function totalAnnualCostCents(inputs: EoqInputs, qtyUnits: number): number | null {
  if (!(qtyUnits > 0)) return null;
  const { orderingCostCents, annualDemandUnits, holdingCostPerUnitCents } = inputs;
  if (!(annualDemandUnits > 0) || !(holdingCostPerUnitCents > 0)) return null;
  return roundHalfUp((orderingCostCents * annualDemandUnits) / qtyUnits + (holdingCostPerUnitCents * qtyUnits) / 2);
}

/**
 * Classical EOQ. Returns `null` when the model is not applicable, so the caller
 * can fall back explicitly instead of acting on an artefact.
 */
export function economicOrderQuantity(inputs: EoqInputs): EoqResult | null {
  const { orderingCostCents, annualDemandUnits, holdingCostPerUnitCents } = inputs;
  if (!Number.isFinite(orderingCostCents) || orderingCostCents <= 0) return null;
  if (!Number.isFinite(annualDemandUnits) || annualDemandUnits <= 0) return null;
  if (!Number.isFinite(holdingCostPerUnitCents) || holdingCostPerUnitCents <= 0) return null;

  const raw = Math.sqrt((2 * orderingCostCents * annualDemandUnits) / holdingCostPerUnitCents);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  // Round to milli-units so the value is stable before any comparison.
  const eoqUnits = Math.round(raw * 1000) / 1000;

  const ordering = (orderingCostCents * annualDemandUnits) / eoqUnits;
  const holding = (holdingCostPerUnitCents * eoqUnits) / 2;
  return {
    eoqUnits,
    totalCostCents: roundHalfUp(ordering + holding),
    orderingCostCents: roundHalfUp(ordering),
    holdingCostCents: roundHalfUp(holding),
    ordersPerYear: Math.round((annualDemandUnits / eoqUnits) * 1000) / 1000,
  };
}

/**
 * `(s, S)` order-up-to level.
 *
 * `S = s + Q*`: reordering is triggered at `s`, the reorder point from the
 * statistical policy, and the *order quantity* is the economic order quantity.
 * That is the continuous-review (Q, R) policy written as a fill-up-to rule, and
 * it is the only reading under which Q* means anything — with `S = max(s, Q*)`
 * the order size would be `Q* − s`, which is not the economic quantity at all.
 *
 * `minimumTargetUnits` is the coverage convention (`mu_d × targetCoverDays`). It
 * acts as a floor, never as the target: the economic policy must not order less
 * than the shop's stated coverage requirement, and the result stays at least as
 * high as the pre-EOQ behaviour. Taking the floor is reported separately, so a
 * coverage-driven target is never mistaken for an economic one.
 *
 * Returns `null` when the economic model does not apply — the caller must then
 * keep the coverage-based target and say so.
 */
export function orderUpToUnits(params: {
  reorderPointUnits: number;
  eoqUnits: number;
  cartonUnits?: number;
  minimumTargetUnits?: number;
}): number | null {
  const { reorderPointUnits, eoqUnits } = params;
  if (!Number.isFinite(reorderPointUnits) || reorderPointUnits < 0) return null;
  if (!Number.isFinite(eoqUnits) || eoqUnits <= 0) return null;
  const minimum = params.minimumTargetUnits;
  const floor = Number.isFinite(minimum) && (minimum as number) > 0 ? (minimum as number) : 0;
  const target = Math.max(reorderPointUnits + eoqUnits, floor);
  const carton = params.cartonUnits;
  if (carton && Number.isFinite(carton) && carton > 1) {
    return Math.ceil(target / carton) * carton;
  }
  return Math.ceil(target);
}

/**
 * Replenishment target as an annotated decision, for the engine.
 *
 * Mirrors the shape the metrics layer needs: the target is either the
 * coverage-based number the engine has always used, or the `(s, S)` economic
 * target. `applicable: false` carries the reason and the fallback target, so the
 * evidence rows can state *why* no economic order quantity was computed instead
 * of silently producing a coverage number that looks like an EOQ.
 */
export interface ReplenishmentTarget {
  /** Target stock level ("order up to S"), milli-units. */
  targetStockMilli: number;
  /** Coverage-convention target (mu_d × targetCoverDays), milli-units. */
  coverageTargetMilli: number;
  applicable: boolean;
  /** Why the economic model does not apply; null when it does. */
  notApplicableReason: string | null;
  /** Method actually used for the target. */
  method: 'eoq_order_up_to' | 'coverage';
  eoqUnits: number | null;
  /** Fixed order cost used, cents (evidence). */
  orderingCostCents: number;
  /** Annual holding cost per unit used, cents (evidence). */
  holdingCostPerUnitCents: number;
  /** Expected annual demand the EOQ was computed on, units (evidence). */
  annualDemandUnits: number;
  /**
   * True when the coverage convention, not the economic rule, set the target
   * (`coverage floor > s + Q*`). Reported so the two are never confused.
   */
  coverageFloorBinding: boolean;
}

/**
 * Choose the replenishment target.
 *
 * The economic target replaces the coverage target only when the trade-off is
 * real: positive fixed order cost, positive holding cost, positive demand and a
 * known product cost. Otherwise the coverage target is returned untouched and
 * the result says why — `economics absent` must never look like `EOQ computed`.
 */
export function replenishmentTarget(params: {
  reorderPointMilli: number;
  coverageTargetMilli: number;
  expectedDailyRateMicro: number;
  unitCostCents: number;
  config: { orderingCostCents: number; holdingCostPctPerYear: number };
  cartonUnits: number;
}): ReplenishmentTarget {
  const coverage: ReplenishmentTarget = {
    targetStockMilli: Math.max(params.reorderPointMilli, params.coverageTargetMilli),
    coverageTargetMilli: params.coverageTargetMilli,
    applicable: false,
    notApplicableReason: null,
    method: 'coverage',
    eoqUnits: null,
    orderingCostCents: params.config.orderingCostCents,
    holdingCostPerUnitCents: 0,
    annualDemandUnits: 0,
    coverageFloorBinding: false,
  };

  const annualDemandUnits = (params.expectedDailyRateMicro / 1_000_000) * 365;
  const holding = holdingCostPerUnitCents(params.unitCostCents, params.config.holdingCostPctPerYear);
  coverage.annualDemandUnits = Math.round(annualDemandUnits * 1000) / 1000;
  coverage.holdingCostPerUnitCents = holding;

  const reason =
    params.config.orderingCostCents <= 0 ? 'no fixed ordering cost configured'
    : params.unitCostCents <= 0 ? 'unit cost unknown'
    : holding <= 0 ? 'holding cost is zero'
    : annualDemandUnits <= 0 ? 'no expected demand'
    : null;
  if (reason) return { ...coverage, notApplicableReason: reason };

  const eoq = economicOrderQuantity({
    orderingCostCents: params.config.orderingCostCents,
    annualDemandUnits,
    holdingCostPerUnitCents: holding,
  });
  if (!eoq) return { ...coverage, notApplicableReason: 'economic order quantity undefined' };

  const orderUpTo = orderUpToUnits({
    reorderPointUnits: params.reorderPointMilli / 1000,
    eoqUnits: eoq.eoqUnits,
    cartonUnits: params.cartonUnits,
    minimumTargetUnits: params.coverageTargetMilli / 1000,
  });
  if (orderUpTo === null) {
    return { ...coverage, notApplicableReason: 'order-up-to level undefined' };
  }

  return {
    targetStockMilli: roundHalfUp(orderUpTo * 1000),
    coverageTargetMilli: params.coverageTargetMilli,
    applicable: true,
    notApplicableReason: null,
    method: 'eoq_order_up_to',
    eoqUnits: eoq.eoqUnits,
    orderingCostCents: params.config.orderingCostCents,
    holdingCostPerUnitCents: holding,
    annualDemandUnits: coverage.annualDemandUnits,
    coverageFloorBinding: params.coverageTargetMilli > params.reorderPointMilli + eoq.eoqUnits * 1000,
  };
}
