/**
 * Synthetic OCR output for the documents the pipeline must survive.
 *
 * These are NOT images: they are `OcrLine[]` with geometry, which is what an OCR
 * engine hands over. Keeping them as data means the parser can be tested on a
 * wrinkled-receipt layout without committing a photo of a real customer's invoice,
 * and without an OCR binary in CI.
 *
 * Geometry is expressed in normalized 0..1 coordinates like the engine contract.
 */
import type { OcrLine } from '../../src/intake/ocr/types';

/** Build a line from words at explicit x positions, all on one baseline. */
function row(y: number, words: Array<[string, number, number]>): OcrLine {
  const boxes = words.map(([text, x0, x1]) => ({ x0, y0: y, x1, y1: y + 0.02 }));
  return {
    text: words.map(([text]) => text).join(' '),
    confidence: 71,
    box: { x0: Math.min(...boxes.map(b => b.x0)), y0: y, x1: Math.max(...boxes.map(b => b.x1)), y1: y + 0.02 },
    words: words.map(([text, x0, x1], i) => ({
      text,
      confidence: 60 + i,
      box: { x0, y0: y, x1, y1: y + 0.02 },
    })),
  };
}

/**
 * A narrow thermal receipt in Arabic, photographed slightly rotated so rows drift
 * in y. Values deliberately include Arabic-Indic digits and a wrapped product name.
 *
 * Totals are arithmetically correct: 2×9.50 + 3×4.00 + 1×12.00 = 43.00, with the
 * printed subtotal and total both 43.00.
 */
export const NARROW_RECEIPT: OcrLine[] = [
  row(0.03, [['سوبر', 0.05, 0.20], ['ماركت', 0.22, 0.40], ['النور', 0.42, 0.55]]),
  row(0.06, [['٢٧', 0.05, 0.10], ['شارع', 0.12, 0.22], ['الجيش', 0.24, 0.38]]),
  row(0.09, [['تليفون:', 0.05, 0.22], ['01001234567', 0.24, 0.52]]),
  row(0.13, [['رقم', 0.05, 0.12], ['الإيصال:', 0.13, 0.28], ['1024', 0.30, 0.42]]),
  row(0.16, [['التاريخ:', 0.05, 0.20], ['07/12/2026', 0.22, 0.45]]),
  row(0.21, [['الصنف', 0.05, 0.18], ['الكمية', 0.30, 0.45], ['السعر', 0.55, 0.68], ['الإجمالي', 0.75, 0.95]]),
  // 2 × 9.50 = 19.00
  row(0.24, [['شيبسي', 0.05, 0.17], ['عائلي', 0.18, 0.28], ['٢', 0.33, 0.38], ['9.50', 0.58, 0.68], ['19.00', 0.78, 0.93]]),
  // 3 × 4.00 = 12.00
  row(0.27, [['عصير', 0.05, 0.15], ['جهينة', 0.16, 0.28], ['٣', 0.33, 0.38], ['4.00', 0.58, 0.68], ['12.00', 0.78, 0.93]]),
  // 1 × 12.00 = 12.00
  row(0.30, [['نسكافيه', 0.05, 0.20], ['١', 0.33, 0.38], ['12.00', 0.58, 0.68], ['12.00', 0.78, 0.93]]),
  row(0.35, [['الإجمالي', 0.05, 0.22], ['قبل', 0.23, 0.30], ['الضريبة', 0.31, 0.45], ['43.00', 0.78, 0.93]]),
  row(0.38, [['الضريبة', 0.05, 0.18], ['0.00', 0.78, 0.93]]),
  row(0.41, [['الإجمالي', 0.05, 0.20], ['43.00', 0.78, 0.93]]),
  row(0.44, [['المدفوع', 0.05, 0.18], ['50.00', 0.78, 0.93]]),
  row(0.47, [['الباقي', 0.05, 0.16], ['7.00', 0.78, 0.93]]),
  row(0.52, [['شكراً', 0.05, 0.18], ['لزيارتكم', 0.20, 0.40]]),
];

/**
 * A receipt where one line's arithmetic does NOT close: 2 × 9.50 printed as 19.50.
 * The parser must keep both numbers and flag it, never "fix" the 9.50.
 */
export const RECEIPT_WITH_BAD_LINE: OcrLine[] = [
  row(0.05, [['رقم', 0.05, 0.12], ['الإيصال:', 0.13, 0.28], ['7788', 0.30, 0.45]]),
  row(0.12, [['الصنف', 0.05, 0.18], ['الكمية', 0.30, 0.45], ['السعر', 0.55, 0.68], ['الإجمالي', 0.75, 0.95]]),
  row(0.15, [['شيبسي', 0.05, 0.18], ['2', 0.33, 0.38], ['9.50', 0.58, 0.68], ['19.50', 0.78, 0.93]]),
  row(0.18, [['عصير', 0.05, 0.18], ['1', 0.33, 0.38], ['4.00', 0.58, 0.68], ['4.00', 0.78, 0.93]]),
  row(0.24, [['الإجمالي', 0.05, 0.22], ['23.50', 0.78, 0.93]]),
];

/** Two-number row where the arithmetic cannot decide which number is the quantity. */
export const AMBIGUOUS_TWO_NUMBER_ROW: OcrLine[] = [
  row(0.05, [['التاريخ:', 0.05, 0.20], ['01/12/2026', 0.22, 0.48]]),
  row(0.10, [['بسكويت', 0.05, 0.22], ['12', 0.55, 0.62], ['144', 0.80, 0.95]]),
];

/** A blank scan: geometry but no characters. */
export const EMPTY_PAGE: OcrLine[] = [
  { text: '', confidence: null, box: null, words: [] },
];

/** A page where the name is readable but the price is not. */
export const HALF_READ_LINE: OcrLine[] = [
  row(0.05, [['المورد:', 0.05, 0.20], ['شركة', 0.22, 0.32], ['النيل', 0.34, 0.46]]),
  row(0.10, [['جبنة', 0.05, 0.16], ['رومي', 0.18, 0.28], ['5', 0.55, 0.60]]),
];
