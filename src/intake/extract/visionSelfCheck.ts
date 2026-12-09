/**
 * src/intake/extract/visionSelfCheck.ts — verifying the model's own arithmetic.
 *
 * ## Why a checker, when the prompt already asks the model to self-check
 *
 * A model asked to check its arithmetic will often report that it did — and be
 * wrong. Instructions are a nudge, not a guarantee. So the invariants the prompt
 * describes are ALSO enforced here, deterministically, on what came back.
 *
 * ## What is checked
 *
 * Per line: `quantity × unitPrice` should equal `lineTotal`. The tolerance is a
 * couple of piastres, because invoices round each way.
 *
 * Across lines: the lines should sum to the printed net total (before/after
 * discount as the document states).
 *
 * ## What it does NOT do
 *
 * It never fixes a number. There is no "correct" value to choose: if 12 × 8.00
 * does not equal 86.00, either the 12, the 8.00 or the 86.00 was misread, and
 * picking one is inventing data. The checker reports WHICH values are
 * inconsistent so the reviewer — or a better read — can settle it.
 *
 * This is the same philosophy as the rest of the intake pipeline: a visible gap
 * beats an invisible wrong number.
 *
 * Pure: numbers in, findings out.
 */

import { parseAmountCents, parseQuantity } from '../normalize';
import type { ExtractionResult, RawLine } from '../types';

export type SelfCheckCode =
  | 'LINE_MATH_MISMATCH'
  | 'LINE_MISSING_VALUES'
  | 'LINE_QUANTITY_IMPLAUSIBLE'
  | 'LINE_TOTAL_MISSING'
  | 'LINES_SUM_MISMATCH'
  | 'TOTALS_INCONSISTENT'
  | 'NO_LINES';

export interface SelfCheckFinding {
  code: SelfCheckCode;
  severity: 'warning' | 'blocker';
  /** 1-based printed line number, when the finding is about one line. */
  line?: number;
  /** Arabic sentence naming the exact numbers involved. */
  message: string;
  details?: Record<string, unknown>;
}

export interface SelfCheckResult {
  findings: SelfCheckFinding[];
  /** Lines whose arithmetic did not hold. These must be reviewed by a human. */
  inconsistentLines: number[];
  /** True when every readable line's arithmetic reconciled. */
  arithmeticHolds: boolean;
  /** Piastre difference between the summed lines and the printed total. */
  totalDeltaCents: number | null;
}

/** A rounding tolerance: invoices round each line, so a piastre or two is normal. */
const TOLERANCE_CENTS = 2;
/** Beyond this a "quantity" is not a quantity. */
const MAX_PLAUSIBLE_QUANTITY = 100_000;

/**
 * Check one line's arithmetic.
 * Returns null when there is nothing to check (missing values are a different
 * finding — a visible gap, not a contradiction).
 */
export function checkLineMath(
  line: Pick<RawLine, 'quantity' | 'unitPrice' | 'lineTotal' | 'cartonPrice' | 'piecesPerCarton'>,
  lineNumber: number,
): SelfCheckFinding | null {
  const quantity = parseQuantity(line.quantity).value;
  const unitPrice = parseAmountCents(line.unitPrice).cents;
  const cartonPrice = parseAmountCents(line.cartonPrice).cents;
  const lineTotal = parseAmountCents(line.lineTotal).cents;

  if (quantity === null || lineTotal === null) return null;
  if (quantity <= 0) {
    return {
      code: 'LINE_QUANTITY_IMPLAUSIBLE',
      severity: 'warning',
      line: lineNumber,
      message: `السطر ${lineNumber}: الكمية «${String(line.quantity)}» غير صالحة.`,
      details: { quantity: String(line.quantity) },
    };
  }
  if (quantity > MAX_PLAUSIBLE_QUANTITY) {
    return {
      code: 'LINE_QUANTITY_IMPLAUSIBLE',
      severity: 'warning',
      line: lineNumber,
      message: `السطر ${lineNumber}: الكمية ${quantity} أكبر من أي كمية معقولة — راجع الفاصلة العشرية أو عمود الكمية.`,
      details: { quantity },
    };
  }

  // Prefer the unit price; fall back to the carton price when that is what printed.
  const price = unitPrice ?? cartonPrice;
  if (price === null) return null;

  const expected = price * quantity;
  const delta = Math.abs(expected - lineTotal);
  if (delta <= TOLERANCE_CENTS) return null;

  const shown = (cents: number) => (cents / 100).toFixed(2);
  const pack = parseQuantity(line.piecesPerCarton).value;

  return {
    code: 'LINE_MATH_MISMATCH',
    severity: 'warning',
    line: lineNumber,
    message:
      `السطر ${lineNumber}: ${quantity} × ${shown(price)} = ${shown(expected)} لكن المطبوع ${shown(lineTotal)}` +
      (pack && pack > 1
        ? ` — إن كانت الكمية بالكراتين (${pack} قطعة) فالحساب ${shown(price * quantity * pack)}.`
        : '.'),
    details: {
      quantity,
      priceCents: price,
      expectedCents: expected,
      printedCents: lineTotal,
      deltaCents: expected - lineTotal,
      piecesPerCarton: pack ?? null,
    },
  };
}

/**
 * Run every invariant against a model response.
 *
 * @param extraction what the model returned
 * @param options.expectedCurrency the tenant's currency, to catch a doc read in
 *   the wrong currency entirely
 */
export function selfCheckExtraction(
  extraction: Pick<ExtractionResult, 'lines' | 'fields'>,
  options: { expectedCurrency?: string } = {},
): SelfCheckResult {
  const findings: SelfCheckFinding[] = [];
  const inconsistentLines: number[] = [];
  const lines = Array.isArray(extraction.lines) ? extraction.lines : [];

  if (lines.length === 0) {
    return {
      findings: [
        {
          code: 'NO_LINES',
          severity: 'blocker',
          message: 'لم تُقرأ أي بنود من المستند.',
        },
      ],
      inconsistentLines: [],
      arithmeticHolds: false,
      totalDeltaCents: null,
    };
  }

  let sumCents = 0;
  let sawTotal = false;

  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;

    const math = checkLineMath(line, lineNumber);
    if (math) {
      findings.push(math);
      if (math.code === 'LINE_MATH_MISMATCH') inconsistentLines.push(lineNumber);
    }

    const total = parseAmountCents(line.lineTotal).cents;
    if (total !== null) {
      sumCents += total;
      sawTotal = true;
    }

    // A line with a quantity but no line total is a gap the reviewer must fill;
    // reported once per line so it cannot hide in a file-wide warning.
    const quantity = parseQuantity(line.quantity).value;
    if (quantity !== null && total === null) {
      findings.push({
        code: 'LINE_TOTAL_MISSING',
        severity: 'warning',
        line: lineNumber,
        message: `السطر ${lineNumber}: الكمية موجودة لكن إجمالي السطر غير مقروء.`,
      });
    }
  }

  // ---- document-level reconciliation -------------------------------------
  const netTotal = parseAmountCents(extraction.fields?.netTotal).cents;
  const discount = parseAmountCents(extraction.fields?.discountTotal).cents ?? 0;
  const subtotal = parseAmountCents(extraction.fields?.subtotal).cents;

  let totalDeltaCents: number | null = null;

  if (netTotal !== null && sawTotal) {
    // The printed net may or may not already have the discount applied, so accept
    // either reading rather than accusing a correct invoice of being wrong.
    const candidates = [sumCents - Math.abs(discount), sumCents];
    const best = candidates.reduce((a, b) => (Math.abs(a - netTotal) <= Math.abs(b - netTotal) ? a : b));
    totalDeltaCents = best - netTotal;

    if (Math.abs(totalDeltaCents) > TOLERANCE_CENTS) {
      const shown = (cents: number) => (cents / 100).toFixed(2);
      findings.push({
        code: 'LINES_SUM_MISMATCH',
        severity: 'warning',
        message: `مجموع السطور ${shown(best)} لا يساوي الإجمالي المطبوع ${shown(netTotal)} (فرق ${shown(Math.abs(totalDeltaCents))}). قد يكون هناك سطر غير مقروء أو خطأ في رقم.`,
        details: { linesSumCents: best, printedNetCents: netTotal, deltaCents: totalDeltaCents },
      });
    }
  }

  if (subtotal !== null && netTotal !== null && subtotal + Math.abs(discount) !== netTotal) {
    const delta = Math.abs(subtotal + Math.abs(discount) - netTotal);
    if (delta > TOLERANCE_CENTS) {
      const shown = (cents: number) => (cents / 100).toFixed(2);
      findings.push({
        code: 'TOTALS_INCONSISTENT',
        severity: 'warning',
        message: `الإجمالي قبل الخصم ${shown(subtotal)} + الخصم ${shown(Math.abs(discount))} لا يساوي الصافي ${shown(netTotal)}.`,
      });
    }
  }

  // A document read in the wrong currency is worth flagging once.
  const expectedCurrency = (options.expectedCurrency || '').trim().toUpperCase();
  const printedCurrency = String(extraction.fields?.currency || '').trim().toUpperCase();
  if (expectedCurrency && printedCurrency && printedCurrency !== expectedCurrency) {
    findings.push({
      code: 'TOTALS_INCONSISTENT',
      severity: 'warning',
      message: `العملة المطبوعة «${printedCurrency}» تختلف عن عملة المتجر «${expectedCurrency}». تأكد قبل الاستلام.`,
    });
  }

  return {
    findings,
    inconsistentLines,
    arithmeticHolds: inconsistentLines.length === 0 && (totalDeltaCents === null || Math.abs(totalDeltaCents) <= TOLERANCE_CENTS),
    totalDeltaCents,
  };
}

/**
 * Turn findings into the Arabic warning strings carried on the extraction, so they
 * reach the review screen through the existing channel rather than a new one.
 */
export function findingsToWarnings(result: SelfCheckResult, limit = 6): string[] {
  const warnings = result.findings.slice(0, limit).map(finding => finding.message);
  if (result.findings.length > limit) {
    warnings.push(`و${result.findings.length - limit} ملاحظات أخرى على الحساب.`);
  }
  if (!result.arithmeticHolds && result.findings.length > 0) {
    warnings.unshift('تعذّر التحقق من حساب الفاتورة — راجع الأرقام قبل الاستلام.');
  }
  return warnings;
}
