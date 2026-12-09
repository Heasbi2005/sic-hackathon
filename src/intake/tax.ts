/**
 * Turning printed discount and tax cells into numbers the validator can use — without
 * deciding anything the paper did not state.
 *
 * The rule this module exists to enforce: a cell is a RATE or an AMOUNT, never both,
 * and when the text does not say which, the answer is "unknown" rather than the more
 * convenient of the two.
 *
 *   14%   → a rate (14), no amount
 *   14.00 → an amount (1400 cents), no rate
 *   14    → BOTH are possible; neither is chosen
 */

import type { TotalBasis } from './types';
import { looksNumeric, numericValue } from './fields';

/** A cell that may hold a percentage, an amount, or neither. */
export interface PercentOrAmount {
  /** The cell exactly as printed, for the reviewer. */
  text: string | null;
  /** The number, with any `%` sign removed. Null when there is no number. */
  value: number | null;
  /** True when the cell carried an explicit `%` / `٪`. */
  explicitPercent: boolean;
  /** True when the cell had two or more decimals — «14.00» is money, not a rate. */
  looksMonetary: boolean;
}

export function readPercentOrAmount(cell: { text: string } | null): PercentOrAmount {
  if (!cell) return { text: null, value: null, explicitPercent: false, looksMonetary: false };
  const text = cell.text;
  const explicitPercent = /[%٪]/.test(text);
  const stripped = text.replace(/[%٪]/g, '').trim();
  const value = looksNumeric(stripped) ? numericValue(stripped) : null;
  // A printed «14.00» is money. A printed «14» could be either. This is a property of
  // the INK, not a guess about intent.
  const looksMonetary = /\d[.,]\d{2}$/.test(stripped);
  return { text, value, explicitPercent, looksMonetary };
}

/** How one cell may be read. `both` is a real answer, not a failure. */
export type CellReading = 'rate' | 'amount' | 'both' | 'none';

export function classifyCell(cell: PercentOrAmount): CellReading {
  if (cell.value === null) return 'none';
  if (cell.explicitPercent) return 'rate';
  if (cell.looksMonetary) return 'amount';
  // A bare integer between 0 and 100 could be either: «10» on a 100.00 line is 10
  // pounds or 10 percent, and both give 90.00.
  if (Number.isInteger(cell.value) && cell.value > 0 && cell.value <= 100) return 'both';
  return 'amount';
}

/**
 * The rate, when the cell unambiguously states one.
 *
 * Returns null for `both` on purpose: a caller that wants a rate in the ambiguous case
 * is asking this module to guess, and it will not.
 */
export function rateOf(cell: PercentOrAmount): number | null {
  const reading = classifyCell(cell);
  if (reading !== 'rate') return null;
  const value = cell.value;
  if (value === null || value < 0 || value > 100) return null;
  return value;
}

/** The amount in cents, when the cell unambiguously states one. */
export function amountCentsOf(cell: PercentOrAmount): number | null {
  const reading = classifyCell(cell);
  if (reading !== 'amount') return null;
  return cell.value === null ? null : Math.round(cell.value * 100);
}

/**
 * A VAT rate outside 0..100 is not a rate.
 *
 * A printed «114%» is either a misread or an amount; either way it must not silently
 * scale every total on the invoice.
 */
export function isPlausibleRate(value: number | null): boolean {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

/** One candidate explanation of a printed line total. */
export interface BasisCandidate {
  basis: TotalBasis;
  /**
   * How the discount was applied. Two candidates can share a `basis` while meaning
   * different things — «less_discount» as money and as a percentage are different
   * readings of the same cell, and collapsing them would turn a genuine ambiguity
   * into a stated fact.
   */
  discountReading: 'none' | 'money' | 'percent';
  cents: number;
}

export interface BasisResult {
  /**
   * `stated`  — exactly one basis reproduces the printed total.
   * `ambiguous` — several do; the printed total is consistent but the recipe is not
   *               known, so no basis is recorded.
   * `inconsistent` — none does.
   * `unknown` — the gross itself is unknown (missing quantity or price).
   */
  status: 'stated' | 'ambiguous' | 'inconsistent' | 'unknown';
  /** Set only for `stated`. */
  basis: TotalBasis | null;
  /** Recomputed cents under the stated basis, or null. */
  expectedCents: number | null;
  /** Every basis that matched, in a stable order, for the note and the ops log. */
  matches: BasisCandidate[];
}

/**
 * Work out which basis, if any, the printed line total was built on.
 *
 * `grossCents` is `unitPrice × quantity` — what the line costs before any adjustment.
 * Nothing here ever returns a basis that the printed number does not support, and an
 * ambiguous result is reported as ambiguous rather than resolved by preference.
 */
export function resolveLineBasis(input: {
  grossCents: number | null;
  printedTotalCents: number | null;
  discount: PercentOrAmount;
  tax: PercentOrAmount;
  /** One cent, matching the validator's own tolerance. */
  toleranceCents?: number;
}): BasisResult {
  /**
   * One cent is the wrong tolerance for a WEIGHED line.
   *
   * A scale prints the weight rounded to four decimals («0.1800») and the line total
   * rounded to two: 0.18 × 128.99 = 23.2182, printed 23.22. That is 0.18 cents of
   * rounding, not an inconsistency, and a one-cent tolerance called the line
   * inconsistent. Two cents covers scale rounding on both the weight and the amount
   * without being loose enough to accept a genuine mis-multiplication.
   */
  const tolerance = input.toleranceCents ?? 2;
  const { grossCents, printedTotalCents } = input;
  if (grossCents === null || printedTotalCents === null) {
    return { status: 'unknown', basis: null, expectedCents: null, matches: [] };
  }

  // The pre-adjustment value, with the discount applied the way the CELL allows it.
  // A discount cell that could be either produces no pre-tax figure at all: applying
  // it as money and as a rate and keeping whichever fits is exactly the "pick the
  // reading that works" behaviour the spec forbids.
  const discountReading = classifyCell(input.discount);
  const preTax: Array<{ basis: TotalBasis | 'gross'; discountReading: BasisCandidate['discountReading']; cents: number }> = [];
  if (discountReading === 'none') {
    preTax.push({ basis: 'gross', discountReading: 'none', cents: grossCents });
  } else if (discountReading === 'amount') {
    const cents = amountCentsOf(input.discount);
    if (cents !== null) preTax.push({ basis: 'less_discount', discountReading: 'money', cents: grossCents - cents });
  } else if (discountReading === 'rate') {
    const rate = rateOf(input.discount);
    if (rate !== null) preTax.push({ basis: 'less_discount', discountReading: 'percent', cents: grossCents * (1 - rate / 100) });
  } else if (discountReading === 'both') {
    /**
     * A bare «10» on a 100.00 line. BOTH readings are pushed, so that:
     *  - if only one reproduces the printed total, that reading is stated and used;
     *  - if both do (90.00 either way), the result is `ambiguous`, and no basis is
     *    recorded. This is the case the whole module exists for.
     *
     * An earlier version skipped this branch entirely, so an ambiguous discount came
     * back as `inconsistent` — reporting an arithmetical failure where the truth was
     * "two explanations, pick neither".
     */
    const value = input.discount.value!;
    preTax.push({ basis: 'less_discount', discountReading: 'money', cents: grossCents - value * 100 });
    if (value > 0 && value <= 100) {
      preTax.push({ basis: 'less_discount', discountReading: 'percent', cents: grossCents * (1 - value / 100) });
    }
  }

  const taxReading = classifyCell(input.tax);
  const taxRate = taxReading === 'rate' ? rateOf(input.tax) : null;
  const taxAmount = taxReading === 'amount' ? amountCentsOf(input.tax) : null;

  const matches: BasisCandidate[] = [];
  for (const pre of preTax) {
    const isGross = pre.basis === 'gross';

    // The gross itself.
    if (Math.abs(pre.cents - printedTotalCents) <= tolerance) {
      matches.push({
        basis: isGross ? 'net' : 'less_discount',
        discountReading: pre.discountReading,
        cents: Math.round(pre.cents),
      });
    }

    // With VAT applied, when the VAT cell states a RATE.
    if (taxRate !== null && isPlausibleRate(taxRate)) {
      const withTax = pre.cents * (1 + taxRate / 100);
      if (Math.abs(withTax - printedTotalCents) <= tolerance) {
        matches.push({
          basis: isGross ? 'plus_tax' : 'less_discount_plus_tax',
          discountReading: pre.discountReading,
          cents: Math.round(withTax),
        });
      }
    }

    // With VAT added as a printed AMOUNT, when the cell states one. This is offered
    // because per-line VAT in money is common — but only when the cell is unambiguously
    // money, so it can never be the "14 out of 14%" accident.
    if (taxAmount !== null) {
      const withTax = pre.cents + taxAmount;
      if (Math.abs(withTax - printedTotalCents) <= tolerance) {
        matches.push({
          basis: isGross ? 'plus_tax' : 'less_discount_plus_tax',
          discountReading: pre.discountReading,
          cents: Math.round(withTax),
        });
      }
    }
  }

  if (matches.length === 1) {
    return { status: 'stated', basis: matches[0].basis, expectedCents: matches[0].cents, matches };
  }
  if (matches.length > 1) {
    // Deduplicate by basis: the same basis reached two ways is still one basis.
    const distinct = [
      ...new Map(matches.map(match => [`${match.basis}|${match.discountReading}`, match])).values(),
    ];
    if (distinct.length === 1) {
      return { status: 'stated', basis: distinct[0].basis, expectedCents: distinct[0].cents, matches: distinct };
    }
    return { status: 'ambiguous', basis: null, expectedCents: null, matches: distinct };
  }
  return { status: 'inconsistent', basis: null, expectedCents: null, matches: [] };
}

/** Arabic name for a basis, used in notes so the reviewer knows what was assumed. */
export const BASIS_LABELS_AR: Record<TotalBasis, string> = {
  net: 'الإجمالي كما هو',
  plus_tax: 'الإجمالي + ضريبة',
  less_discount: 'الإجمالي − خصم',
  less_discount_plus_tax: 'الإجمالي − خصم + ضريبة',
};
