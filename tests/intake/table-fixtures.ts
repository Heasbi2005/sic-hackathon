/**
 * A4 supplier invoice fixtures — geometry as an OCR engine would return it.
 *
 * Coordinates are 0..1 with the origin top-left, and the columns are laid out where a
 * real Egyptian supplier invoice prints them:
 *
 *   #  | الوصف                    | كمية | سعر الوحدة | خصم | ضريبة | الإجمالي
 *   1  | شيبسي عائلي              |   5  |   24.00    |     |  14%  |  136.80
 *      | مقاس 90 جرام             |      |            |     |       |     <- wrapped
 *
 * The wrapped description is the reason this fixture exists: read row-by-row it is a
 * phantom second item, and the receipt parser has no way to know.
 */

import type { OcrLine } from '../../src/intake/ocr/types';

export interface FixtureLine {
  text: string;
  /** Normalised 0..1 boxes for each word, in printed order. */
  words: Array<{ text: string; x0: number; x1: number; y: number; h?: number }>;
}

/** Build an OcrLine[] from a compact description of a page. */
export function pageFrom(rows: FixtureLine[], confidence = 82): OcrLine[] {
  return rows.map(row => {
    const words = row.words.map(word => ({
      text: word.text,
      confidence,
      box: { x0: word.x0, y0: word.y, x1: word.x1, y1: word.y + (word.h ?? 0.018) },
    }));
    return {
      text: words.map(word => word.text).join(' '),
      confidence,
      box: {
        x0: Math.min(...words.map(word => word.box.x0)),
        y0: Math.min(...words.map(word => word.box.y0)),
        x1: Math.max(...words.map(word => word.box.x1)),
        y1: Math.max(...words.map(word => word.box.y1)),
      },
      words,
    };
  });
}

/** Column x-positions, matching the header below. */
const COL = {
  index: 0.05,
  description: 0.12,
  quantity: 0.52,
  unitPrice: 0.62,
  discount: 0.72,
  tax: 0.80,
  total: 0.88,
};

/** Lay out one row: only the cells this row actually prints. */
function row(
  y: number,
  cells: Partial<Record<keyof typeof COL, string>>,
  options: { widthHint?: Partial<Record<keyof typeof COL, number>> } = {},
): FixtureLine {
  const words: FixtureLine['words'] = [];
  for (const [role, text] of Object.entries(cells) as Array<[keyof typeof COL, string]>) {
    if (!text) continue;
    const x0 = COL[role];
    const width = options.widthHint?.[role] ?? Math.min(0.09, 0.012 * text.length + 0.02);
    words.push({ text, x0, x1: x0 + width, y });
  }
  return { text: '', words };
}

/** The header row that declares the columns. */
const HEADER: FixtureLine = {
  text: '',
  words: [
    { text: '#', x0: COL.index, x1: COL.index + 0.02, y: 0.20 },
    { text: 'الوصف', x0: COL.description, x1: COL.description + 0.05, y: 0.20 },
    { text: 'الكمية', x0: COL.quantity, x1: COL.quantity + 0.05, y: 0.20 },
    { text: 'سعر الوحدة', x0: COL.unitPrice, x1: COL.unitPrice + 0.065, y: 0.20 },
    { text: 'خصم', x0: COL.discount, x1: COL.discount + 0.03, y: 0.20 },
    { text: 'ضريبة', x0: COL.tax, x1: COL.tax + 0.035, y: 0.20 },
    { text: 'الإجمالي', x0: COL.total, x1: COL.total + 0.05, y: 0.20 },
  ],
};

/** Letterhead and metadata above the table. */
const LETTERHEAD: FixtureLine[] = [
  { text: '', words: [{ text: 'شركة', x0: 0.12, x1: 0.16, y: 0.05 }, { text: 'النور', x0: 0.17, x1: 0.21, y: 0.05 }, { text: 'للتجارة', x0: 0.22, x1: 0.27, y: 0.05 }] },
  { text: '', words: [{ text: 'فاتورة', x0: 0.12, x1: 0.17, y: 0.09 }, { text: 'رقم', x0: 0.18, x1: 0.20, y: 0.09 }, { text: 'INV-4471', x0: 0.21, x1: 0.28, y: 0.09 }] },
  { text: '', words: [{ text: 'التاريخ', x0: 0.12, x1: 0.17, y: 0.13 }, { text: '2026-12-05', x0: 0.18, x1: 0.27, y: 0.13 }] },
];

/**
 * A four-item A4 invoice with a wrapped description, a discount column, a VAT
 * column, and a totals block.
 *
 * Arithmetic (checked by the tests, not asserted here):
 *   1: 5 × 24.00 = 120.00, +14% VAT = 136.80
 *   2: 3 × 45.50 = 136.50, +14% VAT = 155.61
 *   3: 10 × 12.00 = 120.00, −10% discount = 108.00, +14% VAT = 123.12
 *   4: 2 × 250.00 = 500.00, +14% VAT = 570.00
 *   Net before VAT: 120 + 136.50 + 108 + 500 = 864.50
 *   VAT total:      16.80 + 19.11 + 15.12 + 70 = 121.03
 *   Grand total:    985.53
 */
export const A4_INVOICE: OcrLine[] = pageFrom([
  ...LETTERHEAD,
  HEADER,
  // 1 — with a wrapped second description line
  row(0.26, { index: '1', description: 'شيبسي', quantity: '5', unitPrice: '24.00', tax: '14%', total: '136.80' }),
  row(0.29, { description: 'مقاس', }),
  row(0.32, { description: '90', }),
  row(0.35, { description: 'جرام' }),
  // 2
  row(0.41, { index: '2', description: 'عصير', quantity: '3', unitPrice: '45.50', tax: '14%', total: '155.61' }),
  row(0.44, { description: 'جهينة' }),
  // 3 — with a discount that is genuinely a percentage
  row(0.50, { index: '3', description: 'نسكافيه', quantity: '10', unitPrice: '12.00', discount: '10%', tax: '14%', total: '123.12' }),
  // 4
  row(0.56, { index: '4', description: 'زيت', quantity: '2', unitPrice: '250.00', tax: '14%', total: '570.00' }),
  // totals block, below the table
  { text: '', words: [{ text: 'المجموع', x0: 0.72, x1: 0.79, y: 0.66 }, { text: 'قبل', x0: 0.80, x1: 0.82, y: 0.66 }, { text: 'الضريبة', x0: 0.83, x1: 0.88, y: 0.66 }, { text: '864.50', x0: 0.89, x1: 0.95, y: 0.66 }] },
  { text: '', words: [{ text: 'الضريبة', x0: 0.72, x1: 0.78, y: 0.70 }, { text: '121.03', x0: 0.89, x1: 0.95, y: 0.70 }] },
  { text: '', words: [{ text: 'الإجمالي', x0: 0.72, x1: 0.79, y: 0.74 }, { text: 'المستحق', x0: 0.80, x1: 0.85, y: 0.74 }, { text: '985.53', x0: 0.88, x1: 0.95, y: 0.74 }] },
]);

/**
 * The numeric columns are in a DIFFERENT order: total before quantity before price.
 *
 * This is the fixture that proves the reader uses the header and not the reading
 * order — the receipt parser would take the first number as the quantity and be
 * confidently wrong.
 */
export const A4_COLUMNS_REORDERED: OcrLine[] = pageFrom([
  ...LETTERHEAD,
  {
    text: '',
    words: [
      { text: 'الوصف', x0: 0.12, x1: 0.17, y: 0.20 },
      { text: 'الإجمالي', x0: 0.45, x1: 0.50, y: 0.20 },
      { text: 'الكمية', x0: 0.60, x1: 0.65, y: 0.20 },
      { text: 'سعر الوحدة', x0: 0.75, x1: 0.82, y: 0.20 },
    ],
  },
  {
    text: '',
    words: [
      { text: 'شيبسي', x0: 0.12, x1: 0.17, y: 0.26 },
      { text: '120.00', x0: 0.44, x1: 0.50, y: 0.26 },
      { text: '5', x0: 0.61, x1: 0.62, y: 0.26 },
      { text: '24.00', x0: 0.75, x1: 0.80, y: 0.26 },
    ],
  },
]);

/** A row whose numbers do not multiply out: 5 × 24.00 ≠ 130.00. */
export const A4_BAD_ROW: OcrLine[] = pageFrom([
  HEADER,
  row(0.26, { index: '1', description: 'شيبسي', quantity: '5', unitPrice: '24.00', total: '130.00' }),
]);

/**
 * A discount printed as a bare number, where BOTH readings reconcile.
 *   2 × 50.00 = 100.00; −10% = 90.00; −10.00 money = 90.00.
 * Both are "10", both give 90.00 — the column is genuinely ambiguous.
 */
export const A4_AMBIGUOUS_DISCOUNT: OcrLine[] = pageFrom([
  HEADER,
  row(0.26, { index: '1', description: 'سكر', quantity: '2', unitPrice: '50.00', discount: '10', total: '90.00' }),
]);

/**
 * A numeric word the engine returned with NO box.
 *
 * Column bands tile the whole page (0..1), so a positioned number always lands in some
 * column — position alone can only fail when the geometry is missing or two header
 * bands overlap. The missing-box case is the realistic one: an engine returns a
 * stray "77" with no geometry, and the reader must report it rather than fold it into
 * a neighbouring cell.
 */
export const A4_UNPLACED_NUMBER: OcrLine[] = [
  ...pageFrom([
    HEADER,
    row(0.26, { index: '1', description: 'شيبسي', quantity: '5', unitPrice: '24.00', total: '120.00' }),
  ]),
  // The same y as the item row, but no measured geometry at all.
  {
    text: '77',
    confidence: 60,
    box: null,
    words: [{ text: '77', confidence: 60, box: null }],
  },
];

/** A page with a header but no rows: a table skeleton, not an empty document. */
export const A4_HEADER_ONLY: OcrLine[] = pageFrom([HEADER]);
