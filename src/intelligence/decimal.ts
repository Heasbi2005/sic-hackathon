/**
 * Deterministic fixed-point helpers for the Inventory Intelligence engine.
 *
 * Conventions:
 *   money      integer minor units (cents)
 *   quantity   integer milli-units (1000 = 1 base unit)
 *   rateMicro  integer micro-units per day (1_000_000 = 1 unit/day)
 *
 * All rounding is half-up away from zero for positives; values entering the
 * engine are validated as non-negative, except explicit signed adjustments.
 */

export const QTY_SCALE = 1000;
export const RATE_SCALE = 1_000_000;

/**
 * Locale-free string comparator for every ordering decision in the engine.
 *
 * `String.prototype.localeCompare` collates according to the runtime's ICU
 * build (full-icu, small-icu or none). Two runtimes can therefore order the
 * same ids differently, which changes tie-breaking, which changes the selected
 * action, which changes the plan hash. Determinism must not depend on the
 * host's locale data, so all comparisons use UTF-16 code-unit order.
 *
 * Verified difference for ['B','a','A','b','_x','Z']:
 *   localeCompare -> _x,a,A,b,B,Z
 *   compareIds    -> A,B,Z,_x,a,b
 */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function assertFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Cannot round a non-finite value');
  return value >= 0 ? Math.floor(value + 0.5) : -Math.floor(-value + 0.5);
}

export function toCents(money: unknown): number {
  const value = Number(money);
  if (!Number.isFinite(value) || value < 0) return 0;
  return roundHalfUp(value * 100);
}

export function fromCents(cents: number): number {
  return roundHalfUp(cents) / 100;
}

export function toMilli(quantity: unknown): number {
  const value = Number(quantity);
  if (!Number.isFinite(value) || value < 0) return 0;
  return roundHalfUp(value * QTY_SCALE);
}

export function fromMilli(milli: number): number {
  return roundHalfUp(milli) / QTY_SCALE;
}

/** Daily rate in micro-units/day from a milli-unit quantity over whole days. */
export function rateFromQuantity(qtyMilli: number, days: number): number {
  if (days <= 0) return 0;
  return roundHalfUp((qtyMilli * RATE_SCALE) / (days * QTY_SCALE));
}

/** Quantity in milli-units that a rate sells over `days` whole days. */
export function quantityForDays(rateMicro: number, days: number): number {
  if (rateMicro <= 0 || days <= 0) return 0;
  return roundHalfUp((rateMicro * days * QTY_SCALE) / RATE_SCALE);
}

/** Money for a quantity (milli-units) at a per-unit price (cents). */
export function moneyForQuantity(priceCents: number, qtyMilli: number): number {
  return roundHalfUp((priceCents * qtyMilli) / QTY_SCALE);
}

/** Divide money by money, returning a ratio with 6 decimals, or null. */
export function ratio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return Math.round((numerator / denominator) * 1_000_000) / 1_000_000;
}

/**
 * Minimum permitted selling price for a required gross margin.
 * PMin = Cost / (1 - M). Rounded UP to the cent so the margin is never breached.
 */
export function minimumPriceCents(costCents: number, minimumMarginPct: number): number | null {
  const margin = minimumMarginPct / 100;
  if (!Number.isFinite(margin) || margin < 0 || margin >= 1) return null;
  if (!Number.isFinite(costCents) || costCents < 0) return null;
  // Integer arithmetic: cost / (1 - m) == cost * 100 / (100 - pct).
  // Floating division then ceil can land one cent LOW for margins that are not
  // representable in binary (e.g. 33.33), which would breach the price floor.
  const marginBasisPoints = Math.round(minimumMarginPct * 100); // 10 -> 1000
  const denominator = 10_000 - marginBasisPoints;
  if (denominator <= 0) return null;
  return Math.ceil((costCents * 10_000) / denominator);
}

/** Maximum feasible discount percentage (0..100) that keeps price >= floor. */
export function maxDiscountPct(priceCents: number, floorCents: number): number {
  if (priceCents <= 0 || floorCents <= 0) return 0;
  if (floorCents >= priceCents) return 0;
  // Integer math avoids 0.2222 → 0.22219999 representation drift.
  return Math.floor(((priceCents - floorCents) * 10000) / priceCents) / 100;
}

export function priceAfterDiscountCents(priceCents: number, discountPct: number): number {
  const clamped = Math.min(100, Math.max(0, discountPct));
  return roundHalfUp(priceCents * (1 - clamped / 100));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeRatio(value: number, max: number): number {
  if (max <= 0) return 0;
  return clamp(value / max, 0, 1);
}

/** Deterministic 64-bit FNV-1a hash rendered as 16 hex characters. */
export function fnv1a64(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  // `compareIds`, not `.sort()`: key order feeds the hash, so it must not depend
  // on the runtime's collation (and `Array#sort`'s default comparator is
  // stringification-based, icu in spirit for non-ASCII ids).
  const keys = Object.keys(record).sort(compareIds);
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

export function stableHash(value: unknown): string {
  return fnv1a64(canonicalJson(value));
}

export function formatMoney(cents: number): string {
  return fromCents(cents).toFixed(2);
}

export function formatQty(milli: number): string {
  const value = fromMilli(milli);
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

/**
 * Standard normal CDF via Abramowitz & Stegun 26.2.17 (|ε| < 7.5e-8).
 * Used only to report the service level a buffer actually achieves.
 */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return 0;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
  const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const tt = 1 / (1 + p * x);
  const erf = 1 - (((((a5 * tt + a4) * tt) + a3) * tt + a2) * tt + a1) * tt * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

// ---------------------------------------------------------------------------
// Statistical primitives (Phase 1 — demand distribution).
//
// Every helper rounds its output to a fixed number of decimals BEFORE the value
// can reach a decision. `Math.sqrt` and friends are only "implementation
// approximated" per the ECMAScript spec, so a raw last-bit difference between
// runtimes is possible; rounding to milli-scale absorbs it and keeps the plan
// hash identical across runtimes.
// ---------------------------------------------------------------------------

/** Unbiased (Bessel-corrected) sample variance. Returns 0 for n < 2. */
export function sampleVariance(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let mean = 0;
  for (const value of values) mean += value;
  mean /= n;
  let sumSquares = 0;
  for (const value of values) {
    const delta = value - mean;
    sumSquares += delta * delta;
  }
  return sumSquares / (n - 1);
}

/** Sample standard deviation rounded to `decimals` places. */
export function sampleStdDev(values: number[], decimals = 6): number {
  const variance = sampleVariance(values);
  if (variance <= 0) return 0;
  const scale = 10 ** decimals;
  return Math.round(Math.sqrt(variance) * scale) / scale;
}

/**
 * Nearest-rank quantile of an already-sorted ascending series.
 * No interpolation and no sampling: the result is always a member of the
 * series, so it is exact for integer quantities.
 */
export function quantileNearestRank(sortedAscending: number[], p: number): number {
  if (sortedAscending.length === 0) return 0;
  const clamped = clamp(p, 0, 1);
  const rank = Math.ceil(clamped * sortedAscending.length);
  const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));
  return sortedAscending[index];
}

/**
 * Inverse standard normal CDF (Acklam's rational approximation, |ε| < 1.15e-9).
 *
 * A stored table is not needed: the approximation is pure arithmetic, so it is
 * reproducible, and the result is rounded to 6 decimals before use so a
 * last-bit difference between runtimes cannot leak into a decision.
 */
export function normalQuantile(p: number): number | null {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) return null;
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let z: number;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    z = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    z = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    z = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
         ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  return Math.round(z * 1_000_000) / 1_000_000;
}

/**
 * Standard normal probability density φ(z).
 *
 * Kept next to `normalCdf` so the two are versioned and tested together: the
 * normal loss function below is only as good as its density, and a library call
 * here would reintroduce the dependency the CDF deliberately avoids.
 */
export function normalPdf(z: number): number {
  if (!Number.isFinite(z)) return 0;
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/**
 * Standard normal loss function `L(z) = φ(z) − z·(1 − Φ(z))`.
 *
 * `L(z)·σ` is the expected number of units short at the end of a replenishment
 * cycle, which is what a *fill rate* target is expressed in. `L` is convex and
 * strictly decreasing, so the fill-rate safety stock has exactly one root and a
 * bisection is guaranteed to find it.
 */
export function normalLoss(z: number): number {
  if (!Number.isFinite(z)) return 0;
  return normalPdf(z) - z * (1 - normalCdf(z));
}
