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
  return Math.ceil(costCents / (1 - margin));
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
  const keys = Object.keys(record).sort();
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
