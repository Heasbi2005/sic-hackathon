/**
 * src/intake/receipt.ts — deterministic receipt/invoice reading, no model.
 *
 * ## Where this sits
 *
 * The vision model is an excellent *reader* and a poor *accountant*: it silently
 * completes a total, or returns a plausible row for a blurry one. The pipeline
 * around it must therefore be able to produce an extraction WITHOUT it — from OCR
 * geometry and rules — so that a model outage is a quality downgrade rather than a
 * total failure, and so a model answer can be compared against a deterministic
 * one instead of being trusted.
 *
 * This module converts OCR output into the SAME `ExtractionResult` the vision
 * provider, the text parser and the spreadsheet reader already produce. Every
 * downstream stage (normalise → match → validate → review → draft → post) is then
 * unchanged, which is the whole point: one contract, several readers.
 *
 * ## What it refuses to do
 *
 * - It does not invent a line whose numbers it could not interpret, and it does
 *   not invent a quantity from a lone price.
 * - It does not "fix" a row so the totals add up. A row that does not balance is
 *   returned with its printed numbers and a warning, and the deterministic
 *   validator in `draft.ts` reports the mismatch.
 * - It does not call a document readable when it recovered nothing; it returns an
 *   extraction whose warnings say exactly what was missing, and the caller decides
 *   the status.
 *
 * Pure: no I/O, no clock, no provider types.
 */

import { extractFields, type ExtractedFields, type ReceiptLineReading } from './fields';
import { cleanText, normalizeDigits, parseDocumentDate } from './normalize';
import type { OcrLine, OcrPageResult } from './ocr/types';
import type { ExtractionResult, RawLine } from './types';

export interface ReceiptExtractionOptions {
  provider?: string;
  /** Mean OCR confidence 0..100, if the engine reported one. */
  confidence?: number | null;
  /** Extra notes from preprocessing/OCR worth surfacing to the reviewer. */
  notes?: string[];
}

/**
 * How one page was read, in terms a reviewer can act on.
 *
 * `tableReport` null = the receipt parser read this page. Non-null = a column header
 * was found and the page was read positionally, with the columns it recognised and the
 * cells it could not place.
 */
export interface ReadReport {
  page: number;
  tableReport: {
    roles: string[];
    unknownHeaders: string[];
    unplacedRows: string[];
    merges: number;
  } | null;
  /** Rows that produced no item, as printed. */
  skippedRows: string[];
  /** Labels found with no readable value beside them. */
  labelsWithNoValue: string[];
}

export interface ReceiptExtraction extends ExtractionResult {
  /** The rules output, kept for diagnostics and for the review UI. */
  diagnostics: {
    fields: ExtractedFields;
    readableLines: number;
    ambiguousLines: number;
    unreadableLines: number;
    charsRecovered: number;
    /** Per-page record of which reader ran and what it could not place. */
    pages: ReadReport[];
  };
}

/** Turn one interpreted row into the shared RawLine contract. */
export function toRawLine(reading: ReceiptLineReading, page: number): RawLine {
  return {
    description: reading.description,
    quantity: reading.quantity ?? null,
    quantityMode: 'pieces',
    unitPrice: reading.unitPriceText,
    lineTotal: reading.lineTotalText,
    /**
     * Discount and VAT travel with the line, in the form the paper used.
     *
     * These were dropped here in Phases 1–4: the reader worked out that a line had a
     * 10% discount and 14% VAT, and then handed downstream only the total. The
     * validator then compared `quantity × price` to a VAT-inclusive total and flagged
     * every line on the invoice as a mismatch — a false alarm produced by our own loss
     * of information, which is worse than not reading the columns at all.
     *
     * Only RATE or AMOUNT is passed for each, never a guess between them.
     */
    discount:
      reading.discountCents !== null && reading.discountCents !== undefined
        ? (reading.discountCents / 100).toFixed(2)
        : reading.discountRatePercent !== null && reading.discountRatePercent !== undefined
          ? `${reading.discountRatePercent}%`
          : null,
    taxText: reading.taxLineText ?? null,
    taxRatePercent: reading.taxRatePercent ?? null,
    taxCents: reading.taxCents ?? null,
    totalBasis: reading.totalBasis ?? null,
    expectedLineTotal: reading.expectedLineTotalText ?? null,
    barcode: reading.barcodeText ?? null,
    unit: reading.unitText ?? null,
    expiryDate: reading.expiryText ?? null,
    page,
  };
}

/**
 * Convert one interpreted line into a RawLine, or null when there is nothing
 * trustworthy enough to carry a quantity and a price.
 *
 * A row with a readable name and NO numbers is dropped from `lines` but is kept in
 * the warnings — that is the difference between "this invoice has three items" and
 * "this invoice has two items and one line we could not read", and only the second
 * is honest.
 */
function lineOrNull(reading: ReceiptLineReading, page: number): RawLine | null {
  if (!reading.description) return null;
  const hasPrice = reading.unitPriceText !== null;
  if (!hasPrice) return null;
  return toRawLine(reading, page);
}

/** Warnings for everything the rules noticed but did not resolve. */
export function receiptWarnings(fields: ExtractedFields, pages: OcrPageResult[]): string[] {
  const warnings: string[] = [];

  for (const reading of fields.lines) {
    if (reading.assignment === 'ambiguous' || reading.assignment === 'inconsistent' || reading.noteAr) {
      warnings.push(`السطر «${reading.description || `#${reading.rowIndex + 1}`}»: ${reading.noteAr}`);
    }
  }

  const unreadable = fields.lines.filter(reading => !reading.description || !reading.unitPriceText);
  if (unreadable.length) {
    warnings.push(
      `${unreadable.length} سطر في الفاتورة اتقرأ جزء منه بس (الاسم أو الأرقام ناقصة). الأرقام كما هي مطبوعة ظاهرة تحت للمراجعة.`,
    );
  }

  if (fields.labelsWithNoValue.length) {
    warnings.push(`عناوين ظهرت في الفاتورة من غير قيمة مقروءة: ${fields.labelsWithNoValue.length}.`);
  }

  const blankPages = pages.filter(page => page.charCount === 0).map(page => page.pageIndex + 1);
  if (blankPages.length) {
    warnings.push(`الصفحات ${blankPages.join('، ')} مفيش فيها نص مقروء.`);
  }

  const lowConfidencePages = pages.filter(page => page.meanConfidence !== null && page.meanConfidence < 55);
  if (lowConfidencePages.length) {
    warnings.push(
      `وضوح القراءة منخفض في الصفحات ${lowConfidencePages.map(page => page.pageIndex + 1).join('، ')} — راجع الأرقام قبل الحفظ.`,
    );
  }

  return warnings;
}

/**
 * Extract from OCR output. Handles multiple pages by extracting per page and
 * concatenating in page order — never by merging text and re-parsing, which would
 * lose the geometry that makes the per-page reading possible.
 */
export function extractFromOcr(pages: OcrPageResult[], options: ReceiptExtractionOptions = {}): ReceiptExtraction {
  const sorted = [...pages].sort((a, b) => a.pageIndex - b.pageIndex);
  const pageExtractions = sorted.map(page => {
    const lines: OcrLine[] = Array.isArray(page.lines) ? page.lines : [];
    return { page, fields: extractFields(lines) };
  });

  // The first page that has a value wins for header fields, in page order.
  const pick = (get: (fields: ExtractedFields) => string | null): string | null => {
    for (const entry of pageExtractions) {
      const value = get(entry.fields);
      if (value) return value;
    }
    return null;
  };

  const rawDate = pick(fields => fields.date);
  const parsedDate = rawDate ? parseDocumentDate(rawDate) : null;

  const fields: ExtractionResult['fields'] = {};
  const supplierName = cleanText(pick(fields => fields.supplierName), 200);
  if (supplierName) fields.supplierName = supplierName;
  const invoiceNumber = cleanText(pick(fields => fields.invoiceNumber), 60);
  if (invoiceNumber) fields.invoiceNumber = invoiceNumber;
  if (parsedDate) fields.date = parsedDate;
  const currency = pick(fields => fields.currency);
  if (currency) fields.currency = currency;
  // The letterhead is a GUESS and is handed over as one: `buildCandidate` adopts it
  // only when it resolves to a registered supplier of this tenant.
  const letterhead = cleanText(pick(fields => fields.letterhead), 200);
  if (letterhead) fields.letterhead = letterhead;
  const subtotal = pick(fields => fields.subtotalText);
  if (subtotal) fields.subtotal = subtotal;
  const discount = pick(fields => fields.discountText);
  if (discount) fields.discountTotal = discount;
  /**
   * The document-level VAT figure. Without this the subtotal + VAT = net check in
   * `draft.ts` has nothing to check against, so a printed VAT total was read and then
   * silently dropped.
   */
  const taxTotal = pick(fields => fields.taxText);
  if (taxTotal) fields.taxTotal = taxTotal;
  const netTotal = pick(fields => fields.netTotalText);
  if (netTotal) fields.netTotal = netTotal;
  // The remaining/paid columns are not part of the shared header contract, so they
  // travel as notes the reviewer can check rather than as money the engine reads.
  const paid = pick(fields => fields.paidText);
  const remaining = pick(fields => fields.remainingText);

  const lines: RawLine[] = [];
  for (const entry of pageExtractions) {
    for (const reading of entry.fields.lines) {
      const line = lineOrNull(reading, entry.page.pageIndex + 1);
      if (line) lines.push(line);
    }
  }

  const warnings = [
    ...receiptWarnings(pageExtractions[0]?.fields ?? extractFields([]), sorted),
    ...pageExtractions.flatMap(entry => (entry === pageExtractions[0] ? [] : receiptWarnings(entry.fields, [entry.page]))),
    ...(rawDate && !parsedDate ? ['تاريخ الفاتورة مقروء لكن غير مفهوم — راجعه وأدخله يدوياً.'] : []),
    ...(options.notes ?? []),
  ];

  /**
   * Say out loud when the read itself was weak.
   *
   * A mean confidence of 64 is a warning about the *reading*, and it is not the
   * same claim as any per-line verdict: a row can look internally consistent while
   * both its digits are wrong, and the reviewer needs to know the difference between
   * "this line is suspicious" and "this whole page was hard to read". The confidence
   * is never adjusted, and no threshold here can make a page look better than it was.
   */
  const confidence = options.confidence ?? meanConfidence(sorted);
  if (typeof confidence === 'number' && confidence > 0 && confidence < WEAK_READ_CONFIDENCE) {
    warnings.push(
      `جودة القراءة الآلية دي ضعيفة (ثقة ${Math.round(confidence)}٪ من ١٠٠) — الحروف مطابقة للمطبوع بس ممكن يكون فيه رقم أو نقطة عشرية ضاعت. راجع كل سطر قبل الحفظ، والأفضل تصوّرها أقرب وبإضاءة أحسن.`,
    );
  }

  if (paid || remaining) {
    warnings.push(
      [
        paid ? `المدفوع كما هو مطبوع: ${paid}.` : '',
        remaining ? `المتبقي كما هو مطبوع: ${remaining}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  const allReadings = pageExtractions.flatMap(entry => entry.fields.lines);
  const readableLines = allReadings.filter(reading => reading.assignment === 'consistent').length;
  const ambiguousLines = allReadings.filter(reading => reading.assignment === 'ambiguous').length;
  const unreadableLines = allReadings.length - readableLines;

  return {
    provider: options.provider || 'receipt-rules',
    confidence: options.confidence ?? meanConfidence(sorted),
    pages: sorted.map(page => ({
      page: page.pageIndex + 1,
      text: page.text.slice(0, 20_000),
    })),
    fields,
    lines,
    warnings,
    diagnostics: {
      // The first page's fields are what the header contract reports; keeping the
      // full per-page structure here is what lets the review UI show page 2.
      fields: pageExtractions[0]?.fields ?? extractFields([]),
      readableLines,
      ambiguousLines,
      unreadableLines,
      charsRecovered: sorted.reduce((sum, page) => sum + page.charCount, 0),
      /**
       * HOW the pages were read, for the review screen.
       *
       * `null` on a page means the receipt parser read it (one item per row). A report
       * means a column header was found and the page was read positionally, and it
       * carries what that read could not place. Without this the reviewer is told the
       * lines but never the rule that produced them, which is the difference between
       * "the software read this table" and "the software guessed at this table".
       */
      pages: pageExtractions.map(entry => ({
        page: entry.page.pageIndex + 1,
        tableReport: entry.fields.tableReport,
        skippedRows: entry.fields.skippedRows,
        labelsWithNoValue: entry.fields.labelsWithNoValue,
      })),
    },
  };
}

/** Below this mean confidence the read itself is reported as weak, not just a line. */
const WEAK_READ_CONFIDENCE = 75;

/** Mean of the per-page mean confidences, rounded. Null when no page reported one. */
export function meanConfidence(pages: OcrPageResult[]): number | null {
  const reported = pages.map(page => page.meanConfidence).filter((value): value is number => typeof value === 'number');
  if (!reported.length) return null;
  return Math.round(reported.reduce((sum, value) => sum + value, 0) / reported.length);
}

/**
 * True when the OCR produced too little to be worth validating: fewer than a
 * couple of characters, on every page. Used by the caller to decide between
 * "extraction with gaps" and "nothing was read", instead of guessing.
 */
export function isEffectivelyEmpty(pages: OcrPageResult[]): boolean {
  const total = pages.reduce((sum, page) => sum + normalizeDigits(page.text).replace(/\s/g, '').length, 0);
  return total < 2;
}
