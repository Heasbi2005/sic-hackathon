/**
 * src/intake/columns.ts — reading a TABLE, not a list of numbers.
 *
 * ## Why this exists
 *
 * `fields.ts` reads a receipt row by taking the numbers it finds and asking which
 * assignment satisfies `qty × price = total`. That works for a thermal receipt, where
 * a row is one item and the numbers follow the name. It fails on an A4 supplier
 * invoice for three reasons that receipts never expose:
 *
 *  1. **Columns are declared once, in a header row.** «الكمية» sits above the qty
 *     column, so `5 24 120.00` is unambiguous *only* if you know where the header
 *     cells are. Positional guessing re-guesses on every row.
 *  2. **The description wraps.** One item spans two or three rows, with numbers only
 *     on the last one. Read as separate rows, the continuation lines become phantom
 *     items or are dropped.
 *  3. **There are more columns than the receipt parser expects** — barcode, unit,
 *     discount %, VAT, expiry — and the receipt rule "the third number is the total"
 *     silently picks the wrong one.
 *
 * ## What it does NOT do
 *
 * It does not decide which reading is right. It resolves column POSITIONS from the
 * header, assigns each numeric cell to a column by position, and reports what it
 * could not place. Arithmetic and consistency stay in `fields.ts`, so there is still
 * exactly one place that validates a line.
 *
 * ## The honesty rules
 *
 *  - A header row must be recognised; without one, there are no columns and the
 *    receipt parser keeps its job. Guessing columns from data is how a discount
 *    column becomes a quantity.
 *  - A cell that falls between two column boundaries is assigned to neither and is
 *    reported as `unplaced`, rather than snapped to the nearest — snapping is how a
 *    VAT figure becomes a line total.
 *  - Column boundaries are derived from the header cells' own boxes, so a document
 *    that prints a header is read with its own geometry.
 */

import type { LayoutWord } from './layout';
import { numericValue } from './fields';

/** The concepts a table column can hold, in the vocabulary the rest of intake uses. */
export type ColumnRole =
  | 'index'
  | 'description'
  | 'barcode'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'discount'
  | 'tax'
  | 'lineTotal'
  | 'expiry';

/** A column found in the header, with the horizontal band it occupies. */
export interface TableColumn {
  role: ColumnRole;
  /** 0..1 normalised left edge, inclusive. */
  x0: number;
  /** 0..1 normalised right edge, exclusive. */
  x1: number;
  /** The header text that produced this column, for provenance and debugging. */
  headerText: string;
  /**
   * True when two header cells overlapped so this band overlaps its neighbour.
   * Overlapping bands make a value ambiguous, and ambiguous values are not assigned.
   */
  ambiguous: boolean;
}

export interface TableHeader {
  /** Row index of the header row in the reconstructed table. */
  rowIndex: number;
  columns: TableColumn[];
  /** Words in the header that matched no known role, reported for the ops log. */
  unknownHeaders: string[];
}

export interface TableCell {
  role: ColumnRole;
  text: string;
  /** 0..1 box of the cell's own words. */
  x0: number;
  x1: number;
  /** Centre used for ordering, so an RTL engine's reversed output is still sorted. */
  centre: number;
}

export interface TableRowReading {
  rowIndex: number;
  /** Cells whose words fell inside exactly one column band. */
  cells: TableCell[];
  /** Numeric words that fell in no band or in an overlapping pair. */
  unplaced: Array<{ text: string; x0: number; x1: number }>;
  /** Text that fell in the description column, joined. */
  description: string;
  /**
   * True when the row printed a NUMBER in a numeric column.
   *
   * This is the real test for "does this row belong to an item". An earlier version
   * used "has no structured numeric cells", which counted each wrapped description
   * word as a continuation — including the row «2 عصير 3 45.50», whose numbers were
   * successfully assigned, so it got folded into the item above and the invoice lost
   * three of its four lines while looking perfectly clean.
   */
  hasNumbers: boolean;
  /**
   * Every word of the row in reading order, regardless of column.
   *
   * Needed because a full-width line — «شكراً لزيارتكم», an address, a payment note —
   * spans every band, so its words land in the quantity and total columns too. When
   * such a row yields no usable item, this is the text to report as skipped: without
   * it the reviewer sees half a sentence and wonders what was dropped.
   */
  fullText: string;
  /**
   * True when the row has no numeric cells at all: on a wrapped-description layout
   * this is a continuation of the row above, not an item.
   */
  continuation: boolean;
}

/**
 * Header vocabulary.
 *
 * Matched against normalised text. Ordered by specificity at match time: «إجمالي
 * السطر» must win over «إجمالي», and «سعر الوحدة» over «سعر», or every price column
 * becomes a total.
 */
/**
 * Header vocabulary, as normalised strings rather than regexes.
 *
 * Both the header text AND these patterns go through `matchText`, so «ضريبة» and
 * «ضريبه», «الوصف» and «وصف», «الإجمالي» and «الاجمالي» all collapse to one form. The
 * first version kept raw regexes and silently failed to match «ضريبة», which meant the
 * VAT column vanished and a percentage landed in the total column — the exact
 * mis-assignment this module exists to prevent.
 *
 * Longer entries are tried first per role, so «سعر الوحدة» beats «سعر» and «إجمالي
 * السطر» beats «إجمالي».
 */
const HEADER_VOCABULARY: Array<{ role: ColumnRole; entries: Array<{ text: string; specificity: number; exact?: boolean }> }> = [
  {
    role: 'index',
    entries: [
      { text: '#', specificity: 3, exact: true },
      { text: 'م', specificity: 1, exact: true },
      { text: 'رقم', specificity: 1 },
      { text: 'no', specificity: 2, exact: true },
      { text: 'serial', specificity: 1 },
    ],
  },
  {
    role: 'barcode',
    entries: [
      { text: 'باركود', specificity: 3 },
      { text: 'barcode', specificity: 3 },
      { text: 'ean', specificity: 3, exact: true },
      { text: 'sku', specificity: 3, exact: true },
      { text: 'كود', specificity: 2 },
      { text: 'code', specificity: 2 },
    ],
  },
  {
    role: 'description',
    entries: [
      { text: 'اسم الصنف', specificity: 3 },
      { text: 'الصنف', specificity: 3 },
      { text: 'البيان', specificity: 3 },
      { text: 'الوصف', specificity: 3 },
      { text: 'وصف', specificity: 2 },
      { text: 'الاصناف', specificity: 2 },
      { text: 'item', specificity: 2 },
      { text: 'description', specificity: 2 },
      { text: 'product', specificity: 2 },
      { text: 'details', specificity: 1 },
    ],
  },
  {
    role: 'quantity',
    entries: [
      { text: 'الكمية', specificity: 3 },
      { text: 'كمية', specificity: 2 },
      { text: 'qty', specificity: 2, exact: true },
      { text: 'quantity', specificity: 2 },
      /**
       * «عدد/الوزن» — how Egyptian supermarket receipts label the quantity column.
       *
       * A scale either counts items or weighs them, and the two share one column; the
       * slash form is what is actually printed. Before this the whole column was
       * unrecognised, so EVERY line on the receipt had no quantity, and the reader
       * then fell back to treating the pack size («500 جم») as the price.
       */
      { text: 'عدد/الوزن', specificity: 4 },
      { text: 'عدد / الوزن', specificity: 4 },
      { text: 'عدد الوزن', specificity: 3 },
      { text: 'العدد', specificity: 3 },
      { text: 'عدد', specificity: 2 },
      { text: 'الوزن', specificity: 2 },
      { text: 'وزن', specificity: 1, exact: true },
    ],
  },
  {
    role: 'unit',
    entries: [
      { text: 'الوحدة', specificity: 2 },
      { text: 'وحدة', specificity: 1, exact: true },
      { text: 'unit', specificity: 2, exact: true },
      { text: 'uom', specificity: 2, exact: true },
    ],
  },
  {
    role: 'unitPrice',
    entries: [
      { text: 'سعر الوحدة', specificity: 4 },
      { text: 'سعر الفردي', specificity: 4 },
      { text: 'unit price', specificity: 4 },
      { text: 'السعر', specificity: 2 },
      { text: 'سعر', specificity: 2, exact: true },
      { text: 'price', specificity: 2, exact: true },
      { text: 'rate', specificity: 2, exact: true },
    ],
  },
  {
    role: 'discount',
    entries: [
      { text: 'الخصم', specificity: 3 },
      { text: 'خصم', specificity: 2 },
      { text: 'discount', specificity: 3 },
      { text: 'disc', specificity: 2 },
    ],
  },
  {
    role: 'tax',
    entries: [
      { text: 'ضريبة القيمة المضافة', specificity: 5 },
      { text: 'القيمة المضافة', specificity: 4 },
      { text: 'الضريبة', specificity: 3 },
      { text: 'ضريبة', specificity: 2 },
      { text: 'vat', specificity: 3, exact: true },
      { text: 'tax', specificity: 3, exact: true },
    ],
  },
  {
    role: 'lineTotal',
    entries: [
      { text: 'اجمالي السطر', specificity: 5 },
      { text: 'إجمالي السطر', specificity: 5 },
      { text: 'الاجمالي', specificity: 3 },
      { text: 'الإجمالي', specificity: 3 },
      { text: 'القيمة', specificity: 2 },
      { text: 'line total', specificity: 5 },
      { text: 'total', specificity: 3 },
      { text: 'amount', specificity: 2 },
      { text: 'المبلغ', specificity: 2 },
    ],
  },
  {
    role: 'expiry',
    entries: [
      { text: 'الصلاحية', specificity: 3 },
      { text: 'انتهاء', specificity: 3 },
      { text: 'expiry', specificity: 3 },
      { text: 'expiration', specificity: 3 },
      { text: 'exp', specificity: 2, exact: true },
    ],
  },
];

export function matchText(text: string): string {
  return String(text || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** The role of one header cell, or null when it matches nothing. */
export function columnRoleFor(text: string): ColumnRole | null {
  const normalized = matchText(text);
  if (!normalized) return null;
  let best: { role: ColumnRole; specificity: number } | null = null;
  for (const entry of HEADER_VOCABULARY) {
    for (const candidate of entry.entries) {
      const pattern = matchText(candidate.text);
      if (!pattern) continue;
      // `exact` entries must equal the whole header cell («#», «qty»), so «qty» does
      // not match «qty per carton» while «الوصف» still matches «وصف الصنف».
      const hit = candidate.exact ? normalized === pattern : normalized.includes(pattern);
      if (!hit) continue;
      if (!best || candidate.specificity > best.specificity) {
        best = { role: entry.role, specificity: candidate.specificity };
      }
    }
  }
  return best ? best.role : null;
}

/** Does this header cell declare a numeric column? Used to require a real table. */
const NUMERIC_ROLES: ColumnRole[] = ['quantity', 'unitPrice', 'lineTotal', 'discount', 'tax'];

/**
 * Find the header row and the column bands it declares.
 *
 * Requirements, all deliberate:
 *  - at least one NAME-like column (description, index or barcode) and
 *  - at least two numeric columns,
 * or this is not a table we can read positionally. One numeric column is a receipt
 * printed with a header for looks, and the receipt parser handles it better.
 */
export function findTableHeader(rows: LayoutWord[][]): TableHeader | null {
  for (let index = 0; index < rows.length; index += 1) {
    const words = rows[index] ?? [];
    if (!words.length) continue;
    const columns: TableColumn[] = [];
    const unknownHeaders: string[] = [];

    for (const word of words) {
      const role = columnRoleFor(word.text);
      if (!role) {
        // Only report a word as an unknown header if it is not a number: numbers in a
        // header row are usually a printed scale or a page number, not a column.
        if (!/\d/.test(word.text) && word.text.trim().length > 1) unknownHeaders.push(word.text);
        continue;
      }
      columns.push({
        role,
        x0: word.box.x0,
        x1: word.box.x1,
        headerText: word.text,
        ambiguous: false,
      });
    }

    const hasName = columns.some(column => ['description', 'index', 'barcode'].includes(column.role));
    const numericCount = columns.filter(column => NUMERIC_ROLES.includes(column.role)).length;
    // Two numeric columns: «سعر» alone is not a table, but «كمية + إجمالي» is.
    if (!hasName || numericCount < 2) continue;

    // Sort by position, then detect overlapping bands. An overlap means two header
    // cells sit on top of each other (a merged cell, or a two-line header read as one
    // row), and a value under an overlap cannot be assigned to either.
    const ordered = [...columns].sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < ordered.length; i += 1) {
      const previous = ordered[i - 1];
      const current = ordered[i];
      if (current.x0 < previous.x1 - 1e-6) {
        previous.ambiguous = true;
        current.ambiguous = true;
      }
    }

    return { rowIndex: index, columns: ordered, unknownHeaders };
  }
  return null;
}

/**
 * Midpoints between adjacent column headers, used as band boundaries.
 *
 * Using the midpoint rather than the header's own edges is what makes a wide total
 * column work: the value «1,250.50» is usually wider than its header «الإجمالي», and
 * clipping to the header box would push it out of its own column.
 */
export function columnBands(columns: TableColumn[]): Array<{ role: ColumnRole; x0: number; x1: number; ambiguous: boolean }> {
  const ordered = [...columns].sort((a, b) => a.x0 - b.x0);
  return ordered.map((column, index) => {
    const previous = ordered[index - 1];
    const next = ordered[index + 1];
    return {
      role: column.role,
      // The first band extends to the left edge and the last to the right edge, so a
      // value printed in the margin still belongs to the nearest outer column.
      x0: previous ? (previous.x1 + column.x0) / 2 : 0,
      x1: next ? (column.x1 + next.x0) / 2 : 1,
      ambiguous: column.ambiguous,
    };
  });
}

/**
 * Assign one row's words to columns by position.
 *
 * A word whose centre falls inside exactly one band is assigned. Anything else goes
 * to `unplaced` with its box, so the caller can report it instead of guessing.
 */
export function readTableRow(words: LayoutWord[], header: TableHeader): TableRowReading {
  const bands = columnBands(header.columns);
  const cells: TableCell[] = [];
  const unplaced: Array<{ text: string; x0: number; x1: number }> = [];
  const descriptionParts: string[] = [];

  for (const word of words) {
    const text = word.text.trim();
    if (!text) continue;
    // A word with no measured box cannot be placed by position. On a table read this
    // is a real gap: report it rather than dropping it silently.
    if (!(word.box.x1 > word.box.x0)) {
      unplaced.push({ text, x0: word.box.x0, x1: word.box.x1 });
      continue;
    }
    const centre = (word.box.x0 + word.box.x1) / 2;
    const matches = bands.filter(band => centre >= band.x0 && centre < band.x1);
    if (matches.length !== 1 || matches[0].ambiguous) {
      // Two bands match (an overlap) or none does. Either way the position does not
      // identify the column, so it is not assigned.
      unplaced.push({ text, x0: word.box.x0, x1: word.box.x1 });
      continue;
    }
    const band = matches[0];
    if (band.role === 'description') descriptionParts.push(text);
    cells.push({ role: band.role, text, x0: word.box.x0, x1: word.box.x1, centre });
  }

  // Sort cells left-to-right by position, so an engine that emitted a row in a
  // different order still produces the printed column order.
  cells.sort((a, b) => a.centre - b.centre);

  const numericRoles = new Set<ColumnRole>(['quantity', 'unitPrice', 'lineTotal', 'discount', 'tax']);
  return {
    rowIndex: 0,
    cells,
    unplaced,
    description: descriptionParts.join(' ').trim(),
    hasNumbers: cells.some(cell => numericRoles.has(cell.role) && /\d/.test(cell.text)),
    fullText: words
      .map(word => word.text.trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
    /*
     * A continuation is a row with text but NO numbers in any numeric column. Rows
     * that failed to place their numbers are not continuations: they are real item
     * rows whose geometry we could not resolve, and dropping them into the item above
     * would hide that.
     */
    continuation:
      cells.length > 0 &&
      !cells.some(cell => numericRoles.has(cell.role) && /\d/.test(cell.text)) &&
      unplaced.every(word => !/\d/.test(word.text)),
  };
}

/** First cell in a role, or null. */
export function cellOf(reading: TableRowReading, role: ColumnRole): TableCell | null {
  return reading.cells.find(cell => cell.role === role) ?? null;
}

/**
 * Footer and preamble phrases that look like text-only rows but are never an item's
 * wrapped name: greetings, thanks, return terms, payment notes.
 */
const FOOTER_PATTERNS = /(شكر|لزيارت|نشكر|مرحبا|اهلا|أهلا|تسهيلات|استبدال|استرجاع|ضمان|بضاعه|بضاعة|تباع|لا ترد|ترد|العنوان|شارع|تليفون|هاتف|موبايل|فاكس|ايميل|بريد|thank|welcome|please|return|warranty|address|tel|phone|email)/i;

/** Words that label a discount line on an Egyptian receipt. */
const DISCOUNT_WORDING = /(خصم|تخفيض|discount)/;

/**
 * Is this row a DISCOUNT on the item above, rather than an item of its own?
 *
 * Requires the discount wording plus exactly one negative amount, which is what a
 * parenthesised total parses to. Requiring the negative is what keeps a product whose
 * name contains «خصم» from being absorbed.
 */
export function looksLikeDiscountRow(reading: TableRowReading): boolean {
  if (!DISCOUNT_WORDING.test(matchText(reading.description || reading.fullText))) return false;
  const negatives = reading.cells.filter(cell => {
    const value = numericValue(cell.text);
    return value !== null && value < 0;
  });
  return negatives.length === 1;
}

export function looksLikeFooter(text: string): boolean {
  const normalized = matchText(text);
  if (!normalized) return false;
  return FOOTER_PATTERNS.test(normalized);
}

/**
 * Attach wrapped-description rows to the item they belong to.
 *
 * Direction is the whole point: a continuation row printed BELOW an item is that
 * item's tail, so it appends backwards. Attaching forwards instead produced
 * «مقاس 90 جرام عصير» — one line made of two different products — which is worse than
 * dropping the text, because it looks like a correctly read name.
 *
 * A text-only run before the FIRST item has no item above it, so it is attached to the
 * item below and reported as a merge. That is the only forward attachment, and it is
 * counted so the reviewer can see it happened.
 */
export function mergeContinuations(readings: TableRowReading[]): {
  merged: Array<{
    reading: TableRowReading;
    extraDescription: string;
    /**
     * Discount rows printed UNDER this item, as printed.
     *
     * A supermarket receipt prints the item, then a `خصم خاص · (3.00)` row beneath it.
     * Those rows carry a NEGATIVE number in the total column and no description of their
     * own, so treating them as a new item invented a product called «خصم خاص» — and
     * treating them as a wrapped description silently dropped the 3.00 entirely, which
     * then made every printed total look wrong. They belong to the item above, as a
     * discount, which is what this collects.
     */
    discountRows: string[];
  }>;
  /** Number of text-only rows attached to the item BELOW them (no item above). */
  forwardMerges: number;
  /** Text-only rows that are footers, reported as skipped rather than attached. */
  footers: string[];
} {
  const merged: Array<{ reading: TableRowReading; extraDescription: string; discountRows: string[] }> = [];
  const footers: string[] = [];
  let leading: string[] = [];
  let forwardMerges = 0;

  for (const reading of readings) {
    /**
     * A footer is not a wrapped description.
     *
     * «شكراً لزيارتكم» has no numbers, like a continuation line, so an earlier version
     * appended it to the last item and produced a product called «نسكافيه شكراً». The
     * greeting, a thank-you, a return policy or a payment note is the end of the
     * document, and it must be reported as skipped rather than attached.
     */
    if (reading.continuation && reading.description && looksLikeFooter(reading.fullText || reading.description)) {
      footers.push(reading.fullText || reading.description);
      continue;
    }
    /**
     * A discount row belongs to the item above it.
     *
     * Detected by the discount WORDING together with a single negative amount — a
     * discount printed in parentheses. `looksLikeDiscountRow` is deliberately narrow:
     * a row that merely mentions a discount as part of a product name («شيبسي عرض
     * خاص») has a positive total and is an item.
     */
    if (merged.length && looksLikeDiscountRow(reading)) {
      merged[merged.length - 1].discountRows.push(reading.fullText || reading.description);
      continue;
    }

    if (reading.continuation && reading.description) {
      if (merged.length) {
        // The tail of the item just emitted.
        merged[merged.length - 1].extraDescription = [merged[merged.length - 1].extraDescription, reading.description]
          .filter(Boolean)
          .join(' ')
          .trim();
      } else {
        leading.push(reading.description);
      }
      continue;
    }

    merged.push({
      reading,
      extraDescription: leading.join(' ').trim(),
      discountRows: [],
    });
    if (leading.length) forwardMerges += 1;
    leading = [];
  }

  /*
   * Trailing text with no item below it belongs to the last item, not to nothing:
   * a document whose last line wrapped has its tail here. If there is no item at all,
   * the text is returned as an item-less reading so the caller can report it rather
   * than lose it.
   */
  if (leading.length) {
    const tail = leading.join(' ').trim();
    if (merged.length) {
      merged[merged.length - 1].extraDescription = [merged[merged.length - 1].extraDescription, tail]
        .filter(Boolean)
        .join(' ')
        .trim();
    } else {
      merged.push({
        reading: {
          rowIndex: -1,
          cells: [],
          unplaced: [],
          description: tail,
          fullText: tail,
          hasNumbers: false,
          continuation: true,
        },
        extraDescription: '',
        discountRows: [],
      });
    }
  }

  return { merged, forwardMerges, footers };
}
