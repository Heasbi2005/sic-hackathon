/**
 * A REAL Egyptian supermarket receipt — transcribed from a photograph, with the column
 * geometry measured from the image rather than invented.
 *
 * Source: a crumpled thermal receipt from «أسواق» (Mansour Group), 2021-04-25. It is the
 * kind of photo the engine kept failing on: wrinkled paper, a thumb over the edge, the
 * header printed in a monospaced dot-matrix face, and a quantity column labelled
 * «عدد/الوزن» that mixes counted items with weighed ones.
 *
 * The arithmetic in this fixture is the receipt's own, and it holds exactly:
 *
 *   item                       qty       price     printed total
 *   بريدثون جينة فيتا 500 جم     1       40.95        40.95
 *   المراعي أين كامل الدسم 1 لتر  1       16.25        16.25
 *   جينة تيدر مستورد 1 كجم     0.1800   128.99        23.22
 *   المراعي زبادي طبيعي 105 جم    1       32.50        32.50
 *   ---------------------------------------------------------------
 *   gross                                              112.92
 *   discounts (3.00 + 2.00 + 5.22 + 9.51)              -19.73
 *   المجموع الكلى printed                                93.19
 *   توفير (saving) printed                               19.73  ← equals the discount sum
 *
 * Three things about this receipt are what make it worth keeping as a fixture:
 *
 *  1. The quantity column is «عدد/الوزن», and it holds BOTH a count (1) and a weight
 *     (0.1800). A two-decimal number parser rejects the weight outright.
 *  2. Every discount is a separate row UNDER its item, printed in accounting
 *     parentheses: «(3.00)». Parentheses mean negative, not positive.
 *  3. The totals block uses «نقدى مدفوع» / «نقدى مستحق» — paid and change — not
 *     "total paid", and a naive label match reads the change as money owed.
 */

import type { OcrLine } from '../../src/intake/ocr/types';

/** Column x-positions measured from the photograph, as fractions of the width. */
const COL = {
  /**
   * Measured from the photograph, left edge to right.
   *
   * The table is RTL, so the printed order right-to-left is
   * «الصنف | عدد/الوزن | السعر | الإجمالي» — which puts the TOTAL at the far LEFT of the
   * paper. Getting this mirrored was itself a bug worth remembering: with the bands
   * reversed, descriptions swallowed the quantity column and each line lost its count.
   */
  lineTotal: 0.10,
  unitPrice: 0.27,
  quantity: 0.42,
  description: 0.55,
  label: 0.55,
};

interface Cell {
  text: string;
  at: keyof typeof COL;
  /** Extra width as a fraction, for long descriptions. */
  width?: number;
}

/** Build one OCR line from positioned cells, laying each cell's words out in place. */
function row(y: number, cells: Cell[]): OcrLine {
  const words = cells.flatMap(cell => {
    const tokens = cell.text.split(/\s+/).filter(Boolean);
    const step = (cell.width ?? 0.1) / Math.max(tokens.length, 1);
    return tokens.map((text, index) => ({
      text,
      confidence: 84,
      box: {
        x0: COL[cell.at] + index * step,
        y0: y,
        x1: COL[cell.at] + (index + 1) * step,
        y1: y + 0.016,
      },
    }));
  });
  return {
    text: words.map(word => word.text).join(' '),
    confidence: 84,
    box: {
      x0: Math.min(...words.map(word => word.box.x0)),
      y0: Math.min(...words.map(word => word.box.y0)),
      x1: Math.max(...words.map(word => word.box.x1)),
      y1: Math.max(...words.map(word => word.box.y1)),
    },
    words,
  };
}

export const MANSOUR_RECEIPT: OcrLine[] = [
  // ---- letterhead and metadata ------------------------------------------
  row(0.05, [{ text: 'أسواق', at: 'description', width: 0.12 }]),
  row(0.08, [{ text: '19073', at: 'description', width: 0.1 }]),
  row(0.11, [{ text: 'care@mansourgroup.com', at: 'description', width: 0.24 }]),
  row(0.14, [
    { text: 'التصنيف', at: 'label', width: 0.06 },
    { text: ': خضر زمان - قطن', at: 'description', width: 0.2 },
  ]),
  row(0.17, [
    { text: 'رقم الفاتورة', at: 'label', width: 0.1 },
    { text: ': 1333835', at: 'description', width: 0.1 },
  ]),
  row(0.20, [
    { text: 'التاريخ', at: 'label', width: 0.06 },
    { text: ': 4/25/2021', at: 'description', width: 0.11 },
  ]),
  row(0.23, [
    { text: 'السوقات', at: 'label', width: 0.07 },
    { text: ': PM 3:48:53', at: 'description', width: 0.13 },
  ]),
  row(0.26, [
    { text: 'رقم الماكينة', at: 'label', width: 0.11 },
    { text: ': 12', at: 'description', width: 0.05 },
  ]),
  row(0.29, [
    { text: 'كاشير', at: 'label', width: 0.06 },
    { text: ': 10035485', at: 'description', width: 0.11 },
  ]),

  // ---- the column header ------------------------------------------------
  row(0.34, [
    { text: 'الصنف', at: 'description', width: 0.06 },
    { text: 'عدد/الوزن', at: 'quantity', width: 0.1 },
    { text: 'السعر', at: 'unitPrice', width: 0.06 },
    { text: 'الإجمالي', at: 'lineTotal', width: 0.08 },
  ]),

  // ---- items, each followed by its own discount row ----------------------
  row(0.38, [
    { text: 'بريدثون جينة فيتا 500 جم', at: 'description', width: 0.26 },
    { text: '1', at: 'quantity', width: 0.02 },
    { text: '40.95', at: 'unitPrice', width: 0.05 },
    { text: '40.95', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.40, [{ text: 'خصم خاص (3.00)', at: 'description', width: 0.14 }]),

  row(0.43, [
    { text: 'المراعي أين كامل الدسم 1 لتر', at: 'description', width: 0.3 },
    { text: '1', at: 'quantity', width: 0.02 },
    { text: '16.25', at: 'unitPrice', width: 0.05 },
    { text: '16.25', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.45, [{ text: 'خصم خاص (2.00)', at: 'description', width: 0.14 }]),

  // the weighed item: 0.1800 of a kilo
  row(0.48, [
    { text: 'جينة تيدر مستورد 1 كجم', at: 'description', width: 0.24 },
    { text: '0.1800', at: 'quantity', width: 0.06 },
    { text: '128.99', at: 'unitPrice', width: 0.06 },
    { text: '23.22', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.50, [{ text: 'خصم خاص (5.22)', at: 'description', width: 0.14 }]),

  row(0.53, [
    { text: 'المراعي زبادي طبيعي 105 جم', at: 'description', width: 0.28 },
    { text: '1', at: 'quantity', width: 0.02 },
    { text: '32.50', at: 'unitPrice', width: 0.05 },
    { text: '32.50', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.55, [{ text: 'خصم خاص (9.51)', at: 'description', width: 0.14 }]),

  // ---- totals block -----------------------------------------------------
  row(0.62, [
    { text: 'المجموع الكلى', at: 'description', width: 0.15 },
    { text: '93.19', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.65, [
    { text: 'نقدى مدفوع', at: 'description', width: 0.12 },
    { text: '100.00', at: 'lineTotal', width: 0.06 },
  ]),
  row(0.68, [
    { text: 'نقدى مستحق', at: 'description', width: 0.12 },
    { text: '6.80', at: 'lineTotal', width: 0.05 },
  ]),
  row(0.71, [
    { text: 'عدد الأصناف', at: 'description', width: 0.11 },
    { text: '4', at: 'lineTotal', width: 0.02 },
  ]),

  // ---- footer -----------------------------------------------------------
  row(0.78, [
    { text: 'توفير', at: 'description', width: 0.06 },
    { text: ': 19.73', at: 'lineTotal', width: 0.07 },
  ]),
  row(0.82, [{ text: 'يرجى حفظ الإيصال 14 يوم للتبديل', at: 'description', width: 0.32 }]),
  row(0.85, [{ text: 'وللأغذية الطازجة خلال 24 ساعة', at: 'description', width: 0.28 }]),
  row(0.88, [{ text: 'خدمة التوصيل للمنزل 16007', at: 'description', width: 0.28 }]),
];
