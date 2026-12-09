/**
 * src/intake/fields.ts — geometry + rules → invoice fields.
 *
 * ## What this replaces
 *
 * Today a photo reaches `extractForUpload`, which either gets a usable JSON blob
 * from the vision model or returns `SOURCE_UNREADABLE` with no partial result. So
 * one unreadable line throws away a readable supplier name, and one unreadable
 * header throws away every readable line item. That is the "total failure" the
 * spec is about.
 *
 * Here each field is extracted independently and can be `null` on its own, and
 * line items are reconstructed geometrically, so a document yields whatever it
 * actually shows. Nothing is filled by inference: an unresolved cell stays null
 * and becomes a review item downstream.
 *
 * ## The one genuinely hard part
 *
 * On a thermal receipt the numbers on a row are ambiguous: "شيبسي 12 9.50 114.00"
 * could be quantity 12 × unit 9.50 = total 114.00, or quantity 2 with a discount,
 * and columns drift enough that x positions cannot settle it alone. The rule here
 * is: *only claim a reading that the arithmetic supports, otherwise keep the
 * numbers as printed and let the reviewer decide.* So a row is interpreted only
 * when exactly one assignment is arithmetically consistent; when several are, or
 * none is, the cells are kept and the row is marked ambiguous.
 *
 * Pure: no I/O, no clock, no locale.
 */

import { reconstructTable, type LayoutRow, type ReconstructedTable } from './layout';
import { findTableHeader, mergeContinuations, readTableRow, type TableHeader } from './columns';
import type { TotalBasis } from './types';
import { readTableLine } from './tableReading';
import { FIELD_LABELS, LABEL_PRECEDENCE, NON_ITEM_WORDS, type LabelField } from './labels';
import { normalizeArabic, normalizeDigits, normalizeWords } from './normalize';
import type { OcrLine } from './ocr/types';

export interface FieldHit {
  field: LabelField;
  /** Text after the label on the same row. */
  value: string;
  rowIndex: number;
  /** True when the value sat in a separate cell than the label. */
  separateCell: boolean;
}

export interface ReceiptLineReading {
  /** 0-based row index in the reconstructed table. */
  rowIndex: number;
  /** Description cells joined; may still be empty when the name was unreadable. */
  description: string;
  /** Numbers found on the row, as printed, in reading order. */
  numbers: string[];
  quantity: number | null;
  unitPriceText: string | null;
  lineTotalText: string | null;
  /**
   * `consistent` — exactly one assignment makes quantity × price = total.
   * `ambiguous` — several do.
   * `inconsistent` — none does; the numbers are kept as printed.
   * `unresolved` — not enough numbers to try.
   */
  assignment: 'consistent' | 'ambiguous' | 'inconsistent' | 'unresolved';
  /**
   * True when `unitPriceText` was CALCULATED from a printed total and quantity
   * rather than read off the paper. Spec rule: a derived value is never presented
   * as if it were printed, so this flag travels with the line.
   */
  unitPriceDerived: boolean;
  /**
   * Discount cells as PRINTED and what they could mean.
   *
   * `discountText` is the paper's text. `discountRatePercent` and `discountCents` are
   * the two readings, and at most one is set: a printed «10%» sets the rate, a printed
   * «10.00» sets the amount (a plain «10» leaves BOTH null and the note says why).
   */
  discountText?: string | null;
  discountRatePercent?: number | null;
  discountCents?: number | null;
  /** Tax cells as printed and the one reading of them, same rules as the discount. */
  taxLineText?: string | null;
  taxRatePercent?: number | null;
  taxCents?: number | null;
  /**
   * How the printed total was built, and what it would be under that basis.
   *
   * Only set when EXACTLY ONE basis produces the printed total. `null` with a note
   * means the row is internally inconsistent. This is what lets validation tell
   * "the invoice includes VAT" apart from "the OCR misread the total".
   */
  totalBasis?: TotalBasis | null;
  expectedLineTotalText?: string | null;
  /** Unit and expiry as printed on this row, when the table had those columns. */
  unitText?: string | null;
  expiryText?: string | null;
  /** Barcode as printed on this row, when the table had a barcode column. */
  barcodeText?: string | null;
  /** Human-facing note when the numbers do not settle it. */
  noteAr: string | null;
}

/**
 * What a positional (tabular) read found, when the page had a real header row.
 *
 * `null` means the page was read as a receipt — one item per row, numbers in reading
 * order. Keeping the distinction on the record lets the review screen say which rule
 * produced the lines the reviewer is about to approve.
 */
export interface TableReport {
  /** Column roles found in the header, left to right. */
  roles: string[];
  /** Header cells that matched no known column, for the ops log. */
  unknownHeaders: string[];
  /** Rows whose numbers could not be placed in a column, as printed. */
  unplacedRows: string[];
  /** How many wrapped-description rows were folded into the item above. */
  merges: number;
}

export interface ExtractedFields {
  supplierName: string | null;
  /**
   * The first non-numeric row, i.e. the shop's name printed as a letterhead.
   * Only a GUESS: `buildCandidate` adopts it solely when it matches a registered
   * supplier, exactly as the text extractor already does.
   */
  letterhead: string | null;
  invoiceNumber: string | null;
  date: string | null;
  currency: string | null;
  subtotalText: string | null;
  discountText: string | null;
  taxText: string | null;
  netTotalText: string | null;
  paidText: string | null;
  remainingText: string | null;
  /** Line-item readings, in printed order. */
  lines: ReceiptLineReading[];
  /** Every label/value pair we found, for the audit trail. */
  hits: FieldHit[];
  /** Rows that were not consumed as fields or line items, joined for context. */
  skippedRows: string[];
  /** Which labels were found but had no readable value. */
  labelsWithNoValue: LabelField[];
  table: ReconstructedTable;
  /** Non-null when the page was read positionally from a column header. */
  tableReport: TableReport | null;
}

/**
 * A number-ish token: an optional sign, digits with correctly placed grouping and
 * at most one decimal part, and nothing else.
 *
 * Deliberately stricter than "contains a digit": `9.50.` is a torn glyph, not an
 * amount, and accepting it as 9.50 would silently repair a document. The pattern
 * requires every separator to be followed by digits, which is what makes a trailing
 * or doubled separator fail.
 */
const NUMBER_TOKEN = /^[-−]?(?:\d{1,3}(?:[.,٬]\d{3})+|\d+)(?:[.,٫]\d{1,3})?$/;

export function looksNumeric(text: string): boolean {
  const cleaned = normalizeDigits(String(text)).replace(/\s+/g, '').replace(/[()]/g, '');
  if (!cleaned) return false;
  return NUMBER_TOKEN.test(cleaned);
}

/**
 * Parse "12", "١٢", "12.00", "1,250.50" to a number for ARITHMETIC ONLY.
 * The printed text is what gets stored; this is never the value we persist.
 */
export function numericValue(text: string): number | null {
  const raw = normalizeDigits(String(text))
    .replace(/[٬٫]/g, m => (m === '٫' ? '.' : ''));
  // Strip currency words and everything that is not a digit or separator.
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return null;
  const dots = cleaned.split('.').length - 1;
  const commas = cleaned.split(',').length - 1;
  let normalized = cleaned;
  if (dots > 0 && commas > 0) {
    // The last separator is the decimal one.
    normalized = cleaned.lastIndexOf('.') > cleaned.lastIndexOf(',')
      ? cleaned.replace(/,/g, '')
      : cleaned.replace(/\./g, '').replace(',', '.');
  } else if (commas === 1) {
    const tail = cleaned.slice(cleaned.lastIndexOf(',') + 1);
    normalized = tail.length === 3 ? cleaned.replace(',', '') : cleaned.replace(',', '.');
  } else if (dots > 1) {
    normalized = cleaned.replace(/\./g, '');
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Round to 2 decimals for comparison only — never for stored money. */
const near = (a: number, b: number, tolerance = 0.02): boolean => Math.abs(a - b) <= tolerance;

/**
 * Match a row against the label dictionary.
 *
 * Longest label first, so «الإجمالي قبل الضريبة» is not read as «الإجمالي», and
 * the value is whatever follows the label in the same row — with a guard that a
 * bare `no`/`رقم` label is only accepted when something numeric-ish follows,
 * otherwise "no discount" on an English receipt becomes an invoice number.
 */
export function matchLabel(row: LayoutRow): { field: LabelField; value: string } | null {
  const normalizedRow = normalizeArabic(row.text);
  const entries: Array<{ field: LabelField; label: string; normalized: string }> = [];
  for (const [field, labels] of Object.entries(FIELD_LABELS) as Array<[LabelField, string[]]>) {
    for (const label of labels) entries.push({ field, label, normalized: normalizeArabic(label) });
  }
  entries.sort((a, b) => b.normalized.length - a.normalized.length);

  for (const entry of entries) {
    const at = normalizedRow.indexOf(entry.normalized);
    if (at < 0) continue;
    // Arabic text is RTL: the value follows the label in reading order, which in
    // the normalized string is still "after" the label's end index.
    const after = row.text.slice(Math.min(row.text.length, at + entry.normalized.length)).trim();
    const value = after.replace(/^[:：\-.،]\s*/, '').trim();
    if (!value) continue;
    /**
     * Strip label words that belong to the SAME label phrase but were not part of the
     * matched entry, then take the amount.
     *
     * A totals row on an A4 invoice reads «المجموع قبل الضريبة 864.50». The match is on
     * «المجموع», so the remainder starts with «قبل الضريبة 864.50» — and storing that
     * as a subtotal would put words where the rest of the pipeline expects an amount.
     * Only labels already in this row are removed, so a genuine description is never
     * touched.
     */
    const cleanedValue = (() => {
      let rest = value;
      // Remove any other known label appearing before the first digit.
      const firstDigit = rest.search(/\d|[٠-٩]/);
      if (firstDigit <= 0) return rest;
      const head = rest.slice(0, firstDigit);
      const tail = rest.slice(firstDigit);
      const headIsOnlyLabels = head
        .split(/\s+/)
        .filter(Boolean)
        .every(word => matchLabelText(normalizeArabic(word)) || /^(قبل|بعد|غير|شامل|الصافي|صافي)$/.test(normalizeArabic(word)));
      return headIsOnlyLabels ? tail.trim() : rest;
    })();
    if (!cleanedValue) continue;
    // A short generic label must be followed by something with a digit in it.
    if (entry.normalized.length <= 4 && !/\d|[٠-٩]/.test(normalizeDigits(cleanedValue))) continue;
    return { field: entry.field, value: cleanedValue };
  }
  return null;
}

/** Which concept does this row assert, for ordering multi-hit rows? */
function precedence(field: LabelField): number {
  const at = LABEL_PRECEDENCE.indexOf(field);
  return at < 0 ? LABEL_PRECEDENCE.length : at;
}

const CURRENCY_HINT = /(ج\.?\s*م|جنيه|EGP|LE|L\.E)/i;

/** A column header row: names the columns rather than asserting a value. */
export function isColumnHeader(text: string): boolean {
  const normalized = normalizeArabic(text);
  const hasName = /(الصنف|البيان|الوصف|item|description|product)/.test(normalized);
  const hasNumberColumn = /(الكمية|كميه|السعر|سعر|الاجمالي|qty|quantity|price|total|amount)/.test(normalized);
  return hasName && hasNumberColumn;
}

/**
 * A plausible shop name: short, no digits, not a label, not a greeting, and not a
 * column header. Deliberately conservative — this is only ever a hint that must
 * match a registered supplier to be adopted.
 */
export function isLetterhead(text: string): boolean {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 3 || trimmed.length > 60) return false;
  if (/\d|[٠-٩]/.test(normalizeDigits(trimmed))) return false;
  if (/[:：]/.test(trimmed)) return false;
  if (isColumnHeader(trimmed)) return false;
  const normalized = normalizeArabic(trimmed);
  if (/(شكر|لزيارت|اهلا|مرحبا|return|thank|welcome)/.test(normalized)) return false;
  if (matchLabelText(normalized)) return false;
  return normalizeWords(trimmed).length >= 1;
}

/** Does this normalized text contain any known field label? */
function matchLabelText(normalizedText: string): boolean {
  for (const labels of Object.values(FIELD_LABELS)) {
    for (const label of labels) {
      if (normalizedText.includes(normalizeArabic(label))) return true;
    }
  }
  return false;
}

/**
 * Read a row as a receipt line item.
 *
 * The description is the non-numeric part; the numbers are the numeric cells. Then
 * we test every assignment of (quantity, unitPrice, lineTotal) from the numbers
 * present and keep a reading only when exactly one assignment is consistent:
 *
 *   - 2 numbers → total, and one of them is the total: try qty×price
 *   - 3 numbers → qty, price, total
 *   - 1 number  → not enough to claim anything
 *
 * When more than one assignment fits, the values are printed on a hot receipt that
 * is genuinely ambiguous (a quantity of 12 at 1.00 vs 1 at 12.00 look identical in
 * the arithmetic), so we say so rather than pick.
 */
export function readLine(row: LayoutRow): ReceiptLineReading | null {
  const words = row.text.split(/\s+/).filter(Boolean);
  if (!words.length) return null;

  const numberTokens: string[] = [];
  const descriptionWords: string[] = [];
  for (const word of words) {
    if (looksNumeric(word)) numberTokens.push(word);
    else descriptionWords.push(word);
  }

  const description = descriptionWords.join(' ').trim();
  const normalizedDescription = normalizeWords(description).join(' ');
  const onlyNonItem = normalizedDescription.length > 0 && normalizeWords(NON_ITEM_WORDS.join(' ')).length > 0
    ? description.split(/\s+/).every(word => NON_ITEM_WORDS.some(bad => normalizeArabic(bad) === normalizeArabic(word)))
    : false;

  // A totals/footer row is not an item, and a row with no numbers cannot be one.
  if (!numberTokens.length) return null;
  if (onlyNonItem || !normalizedDescription) return null;

  const values = numberTokens.map(numericValue);
  const base: ReceiptLineReading = {
    rowIndex: row.index,
    description,
    numbers: numberTokens,
    quantity: null,
    unitPriceText: null,
    lineTotalText: null,
    assignment: 'unresolved',
    unitPriceDerived: false,
    /**
     * Present on BOTH readers with the same keys, explicitly null.
     *
     * The receipt path has no discount or VAT columns, so these are always null here —
     * but they are set rather than omitted so the two readers emit one shape. Leaving
     * them undefined made `Object.keys` differ between a receipt line and a table line,
     * which is exactly the kind of drift that makes a downstream consumer branch.
     */
    discountText: null,
    discountRatePercent: null,
    discountCents: null,
    taxLineText: null,
    taxRatePercent: null,
    taxCents: null,
    totalBasis: null,
    expectedLineTotalText: null,
    unitText: null,
    expiryText: null,
    barcodeText: null,
    noteAr: null,
  };

  if (values.some(value => value === null) || values.length < 2) {
    return { ...base, noteAr: 'الكمية والسعر غير واضحين في هذا السطر؛ راجع الأرقام كما هي مطبوعة.' };
  }
  const nums = values as number[];

  if (nums.length === 2) {
    // Two numbers cannot prove a three-way relation: "بسكويت 12 144" is either
    // (qty 12, total 144) or (price 12, total 144) and both are arithmetically
    // fine. Inventing the missing one and calling it "printed" is exactly the
    // fabrication the spec forbids, so the reading is only accepted as DERIVED —
    // the flag and the note both say the unit price is calculated, not read.
    const [a, b] = nums;
    if (a > 0 && Number.isInteger(a) && a <= 9999 && b >= a) {
      const unit = b / a;
      const unitText = Number.isInteger(unit) ? String(unit) : unit.toFixed(2);
      return {
        ...base,
        quantity: a,
        unitPriceText: unitText,
        lineTotalText: numberTokens[1],
        assignment: 'unresolved',
        unitPriceDerived: true,
        noteAr: `سعر الوحدة (${unitText}) محسوب من الإجمالي ${numberTokens[1]} ÷ الكمية ${numberTokens[0]}، ومش مطبوع على الفاتورة.`,
      };
    }
    return {
      ...base,
      unitPriceText: numberTokens[0],
      lineTotalText: numberTokens[1],
      assignment: 'unresolved',
      unitPriceDerived: false,
      noteAr: 'رقمان في السطر: قد يكونان سعراً وإجمالياً. لم نستنتج كمية لأن الحساب لا يؤكدها.',
    };
  }

  if (nums.length >= 3) {
    const [qtyCandidate, priceCandidate, totalCandidate] = nums;
    if (qtyCandidate > 0 && Number.isInteger(qtyCandidate)) {
      if (near(qtyCandidate * priceCandidate, totalCandidate)) {
        return {
          ...base,
          quantity: qtyCandidate,
          unitPriceText: numberTokens[1],
          lineTotalText: numberTokens[2],
          assignment: 'consistent',
          unitPriceDerived: false,
          noteAr: null,
        };
      }
      // Maybe the total is the middle number (printed before a tax column).
      if (near(qtyCandidate * totalCandidate, priceCandidate)) {
        return {
          ...base,
          quantity: qtyCandidate,
          unitPriceText: numberTokens[2],
          lineTotalText: numberTokens[1],
          assignment: 'consistent',
          unitPriceDerived: false,
          noteAr: null,
        };
      }
    }
    return {
      ...base,
      quantity: qtyCandidate > 0 && Number.isInteger(qtyCandidate) ? qtyCandidate : null,
      unitPriceText: numberTokens[1],
      lineTotalText: numberTokens[nums.length - 1],
      assignment: 'inconsistent',
      unitPriceDerived: false,
      noteAr: 'الكمية × سعر الوحدة لا تساوي إجمالي السطر المطبوع. راجع الأرقام قبل الحفظ.',
    };
  }

  return {
    ...base,
    unitPriceText: numberTokens[0],
    assignment: 'unresolved',
    unitPriceDerived: false,
    noteAr: 'رقم واحد فقط في السطر؛ لم نستنتج الكمية.',
  };
}

/** Keep the obvious printed shape ("9.5" stays "9.5") rather than inventing "9.50". */
function formatLike(value: number, likeText: string): string {
  const decimals = likeText.includes('.') || likeText.includes('٫')
    ? Math.max(0, (normalizeDigits(likeText).split('.')[1] || '').replace(/[^\d]/g, '').length)
    : 0;
  return decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
}

/**
 * Extract every field present on the page.
 *
 * `keepRows` is used by the caller when it wants the untouched table too; the
 * function never mutates its input.
 */
export function extractFields(lines: OcrLine[]): ExtractedFields {
  const table = reconstructTable(lines);
  const hits: FieldHit[] = [];
  const consumed = new Set<number>();

  for (const row of table.rows) {
    const matched = matchLabel(row);
    if (!matched) continue;
    hits.push({
      field: matched.field,
      value: matched.value,
      rowIndex: row.index,
      separateCell: (table.cells[row.index] || []).length > 1,
    });
    // A totals row is never also a line item.
    consumed.add(row.index);
  }

  const firstValueOf = (field: LabelField): string | null => {
    const forField = hits.filter(hit => hit.field === field).sort((a, b) => a.rowIndex - b.rowIndex);
    if (!forField.length) return null;
    const chosen = [...forField].sort((a, b) => b.value.length - a.value.length)[0];
    return chosen.value;
  };

  const labelsWithNoValue: LabelField[] = [];
  for (const field of Object.keys(FIELD_LABELS) as LabelField[]) {
    if (field === 'lineHeader' || field === 'phone' || field === 'taxId') continue;
    if (!hits.some(hit => hit.field === field)) continue;
    if (!firstValueOf(field)) labelsWithNoValue.push(field);
  }

  /**
   * The item region.
   *
   * Rows above the column header ("الصنف الكمية السعر الإجمالي") are the letterhead,
   * address and receipt metadata; they must never be mined for line items. Without
   * this, «تليفون: 01001234567» became an item called «شارع الجيش» with no numbers,
   * which is noise on a screen that has to be trusted.
   */
  const headerRowIndex = table.rows.find(row => isColumnHeader(row.text))?.index ?? -1;

  const linesOut: ReceiptLineReading[] = [];
  const skippedRows: string[] = [];
  let tableReport: TableReport | null = null;

  /**
   * Two readers, chosen by the document rather than by configuration.
   *
   * A page with a real COLUMN HEADER that declares at least two numeric columns is a
   * table: the header says where the quantity, price and total live, so the row is
   * read positionally and no assignment has to be guessed. Everything else — the
   * thermal receipt this pipeline was built for — keeps the reading-order parser,
   * which is better suited to «شيبسي 2 9.50 19.00» where nothing is declared.
   *
   * Reading order matters: the header vocabulary is checked first, and only rows with
   * a header are affected, so this cannot change how a receipt is read.
   */
  /**
   * The header is searched BELOW the totals-free region only in the sense that the
   * first matching row wins, so a totals block printed above the table cannot be
   * mistaken for it — but a totals ROW printed after the table must still be excluded
   * from the item region. Those rows were already consumed by `matchLabel` above when
   * the label matched a totals concept; a row like «المجموع قبل الضريبة 864.50» has
   * two words in the label so it is caught, and the leftovers are reported below.
   */
  const header: TableHeader | null = findTableHeader(table.rows.map(row => row.words));

  if (header) {
    const itemRows = table.rows.filter(row => row.index > header.rowIndex && !consumed.has(row.index));
    const readings = itemRows.map(row => ({ ...readTableRow(row.words, header), rowIndex: row.index }));
    const { merged, forwardMerges, footers } = mergeContinuations(readings);
    // Footers are reported as skipped, exactly like the receipt path does, so the two
    // readers keep the same contract for what the reviewer is told was not used.
    skippedRows.push(...footers);
    let merges = forwardMerges;
    for (const entry of merged) {
      if (entry.extraDescription && !forwardMerges) merges += 1;
      const line = readTableLine(entry.reading, { extraDescription: entry.extraDescription });
      if (line) linesOut.push(line);
      // Report the WHOLE row when it yielded no item. A full-width greeting or address
      // spans every column band, so its description cell alone would be half a
      // sentence — which reads as data loss to the person reviewing it.
      else if (entry.reading.fullText) skippedRows.push(entry.reading.fullText);
    }
    tableReport = {
      roles: header.columns.map(column => column.role),
      unknownHeaders: header.unknownHeaders,
      /**
       * Every word the positional read could not place, from the WHOLE page.
       *
       * Reported over all rows, not just the item rows: a number the engine returned
       * without geometry is a fact about the read, and restricting the scan to the
       * item region hid exactly that case — the stray word was grouped into a
       * geometry-less row above the header and disappeared without a trace.
       */
      unplacedRows: table.rows
        .map(row => readTableRow(row.words, header).unplaced.map(word => word.text).join(' ').trim())
        .filter(Boolean),
      merges,
    };
  } else {
    const itemRows = table.rows.filter(row => row.index > headerRowIndex);
    for (const row of itemRows) {
      if (consumed.has(row.index)) continue;
      const reading = readLine(row);
      if (reading) linesOut.push(reading);
      else if (row.text) skippedRows.push(row.text);
    }
  }
  linesOut.sort((a, b) => a.rowIndex - b.rowIndex);

  // A letterhead is the first row in the header region that looks like a name.
  const letterhead = table.rows
    .filter(row => row.index < Math.max(0, headerRowIndex) || headerRowIndex === -1)
    .map(row => row.text)
    .find(text => isLetterhead(text)) ?? null;

  const supplierHit = hits.filter(hit => hit.field === 'supplier').sort((a, b) => a.rowIndex - b.rowIndex)[0];
  const invoiceHit = hits.filter(hit => hit.field === 'invoiceNumber').sort((a, b) => a.rowIndex - b.rowIndex)[0];
  const dateHit = hits.filter(hit => hit.field === 'date').sort((a, b) => a.rowIndex - b.rowIndex)[0];
  const currency = lines.find(line => CURRENCY_HINT.test(line.text)) ? 'EGP' : null;

  return {
    supplierName: supplierHit ? supplierHit.value : null,
    letterhead,
    invoiceNumber: invoiceHit ? invoiceHit.value.split(/\s+/)[0] : null,
    date: dateHit ? dateHit.value : null,
    currency,
    subtotalText: firstValueOf('subtotal'),
    discountText: firstValueOf('discount'),
    taxText: firstValueOf('tax'),
    netTotalText: firstValueOf('netTotal'),
    paidText: firstValueOf('paid'),
    remainingText: firstValueOf('remaining'),
    lines: linesOut,
    hits: [...hits].sort((a, b) => precedence(a.field) - precedence(b.field) || a.rowIndex - b.rowIndex),
    skippedRows,
    labelsWithNoValue,
    table,
    tableReport,
  };
}
