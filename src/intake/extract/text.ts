/**
 * Plain-text → ExtractionResult.
 *
 * This handles the case the repo CAN support without a new dependency: text that
 * is already available (copied out of a PDF viewer, pasted by a user, produced by
 * an external OCR tool, or delivered by a future vendor). It does not decode an
 * image and does not claim to.
 *
 * Parsing rules (deliberately simple and inspectable, not a black box):
 *   - `label: value` lines fill the document header fields,
 *   - a table header line ("الصنف الكمية السعر الإجمالي") sets the column order,
 *   - every following line with ≥ 2 numeric tokens becomes a line item,
 *   - trailing summary lines ("الإجمالي", "الصافي") are captured as totals.
 *
 * Anything it cannot parse is left absent. The validator reports the gap.
 */

import { cleanText, normalizeDigits, parseDocumentDate } from '../normalize';
import type { ExtractionResult, RawLine } from '../types';

const HEADER_KEYS: Array<{ key: 'supplierName' | 'invoiceNumber' | 'date' | 'subtotal' | 'discountTotal' | 'netTotal' | 'totalPieces' | 'currency'; match: RegExp }> = [
  { key: 'supplierName', match: /^(?:المورد|اسم\s*المورد|شركة\s*التوريد|supplier|vendor)\s*[:：]?\s*(.*)$/i },
  { key: 'invoiceNumber', match: /^(?:رقم\s*الفاتورة|فاتورة\s*رقم|invoice\s*(?:no|number|#)|inv\s*#?)\s*[:：]?\s*(.*)$/i },
  { key: 'date', match: /^(?:التاريخ|تاريخ\s*الفاتورة|date|invoice\s*date)\s*[:：]?\s*(.*)$/i },
  { key: 'subtotal', match: /^(?:الإجمالي\s*قبل\s*الخصم|اجمالي\s*قبل\s*الخصم|subtotal|sub\s*total)\s*[:：]?\s*(.*)$/i },
  { key: 'discountTotal', match: /^(?:إجمالي\s*الخصم|اجمالي\s*الخصم|total\s*discount)\s*[:：]?\s*(.*)$/i },
  { key: 'netTotal', match: /^(?:الصافي|صافي\s*الفاتورة|الإجمالي\s*النهائي|الاجمالي|grand\s*total|net\s*total|total)\s*[:：]?\s*(.*)$/i },
  { key: 'totalPieces', match: /^(?:إجمالي\s*القطع|اجمالي\s*القطع|total\s*pieces)\s*[:：]?\s*(.*)$/i },
  { key: 'currency', match: /^(?:العملة|currency)\s*[:：]?\s*(.*)$/i },
];

/** A table header line: contains at least a description word and a price word. */
function isTableHeader(line: string): boolean {
  return /(الصنف|البيان|الوصف|item|product|desc)/i.test(line) &&
    /(الكمية|كمية|qty|quantity)/i.test(line) &&
    /(السعر|سعر|price|rate)/i.test(line);
}

/** Column order from the header words, so the parser follows the document. */
function headerOrder(headerLine: string): Array<'description' | 'quantity' | 'price' | 'total' | 'other'> {
  const tokens = headerLine.split(/\s+|(?<=\D)(?=\d)/).filter(Boolean);
  return tokens.map(token => {
    if (/(الإجمالي|اجمالي|إجمالي|total|amount)/i.test(token)) return 'total';
    if (/(السعر|سعر|price|rate)/i.test(token)) return 'price';
    if (/(الكمية|كمية|qty|quantity|عدد)/i.test(token)) return 'quantity';
    if (/(الصنف|البيان|الوصف|item|product|desc|name)/i.test(token)) return 'description';
    return 'other';
  });
}

/**
 * Split a data line into description + numbers, respecting the header order when
 * the tokens line up and falling back to "description then numbers in order".
 */
export function parseTextLine(line: string, order?: ReturnType<typeof headerOrder>): RawLine | null {
  // Digits first: `\d` does not match ٠-٩, so "٥ جرام" would otherwise hide its
  // number. `normalizeDigits` is length-preserving (one character in, one out),
  // so the parsed value positions also index the ORIGINAL string — which is what
  // we show back to the reviewer, in the glyphs the paper actually printed.
  const source = line.trim();
  const trimmed = normalizeDigits(source)
    .replace(/[\u066B\u066C]/g, (m) => (m === '\u066B' ? '.' : ','))
    .trim();
  if (!trimmed) return null;
  const original = source.length === trimmed.length ? source : trimmed;

  // Numbers in appearance order, WITH their positions.
  const allNumbers: Array<{ value: string; start: number; end: number }> = [];
  for (const match of trimmed.matchAll(/\d+(?:[.,]\d{2})?/g)) {
    if (match.index === undefined) continue;
    allNumbers.push({ value: match[0], start: match.index, end: match.index + match[0].length });
  }
  if (allNumbers.length === 0) return null;

  // If the header told us the order, honour it; else assume qty, price, total.
  const numericSlots = order
    ? order.filter(slot => slot === 'quantity' || slot === 'price' || slot === 'total')
    : (['quantity', 'price', 'total'] as const);

  // A description often carries digits of its own ("شيبسي كبير ٥٠ جرام" — a
  // 50-gram pack). The values of a table row are on the right and the
  // description on the left, so when there are more numbers than value columns,
  // only the LAST numbers are values; earlier ones stay in the description.
  const valueCount = Math.max(1, numericSlots.length);
  const firstValueIndex = allNumbers.length > valueCount ? allNumbers.length - valueCount : 0;
  const numberTokens = allNumbers.slice(firstValueIndex).map(token => token.value);

  // The description is the line with ONLY the value spans removed, so digits
  // that belong to the product name ("شيبسي كبير ٥٠ جرام") stay in it and keep
  // helping the catalogue match.
  const valueSpans = allNumbers.slice(firstValueIndex);
  let cursor = 0;
  let descriptionSource = '';
  for (const span of valueSpans) {
    descriptionSource += `${original.slice(cursor, span.start)} `;
    cursor = span.end;
  }
  descriptionSource += original.slice(cursor);
  const description = cleanText(descriptionSource, 300) || '';
  if (!description) return null;

  const assigned: { quantity?: string; price?: string; total?: string } = {};
  if (numberTokens.length === 1) {
    assigned.quantity = numberTokens[0];
  } else if (numberTokens.length === 2) {
    assigned.quantity = numberTokens[0];
    assigned.price = numberTokens[1];
  } else {
    // 3+: the LAST number is the line total, the rest are read in header order.
    assigned.total = numberTokens[numberTokens.length - 1];
    const leading = numberTokens.slice(0, -1);
    const ordered = numericSlots.filter(slot => slot !== 'total');
    let index = 0;
    for (const slot of ordered) {
      if (index >= leading.length) break;
      if (slot === 'quantity') assigned.quantity = leading[index++];
      else if (slot === 'price') assigned.price = leading[index++];
    }
    // Anything the header order did not consume is read as qty then price.
    if (assigned.quantity === undefined && index < leading.length) assigned.quantity = leading[index++];
    if (assigned.price === undefined && index < leading.length) assigned.price = leading[index++];
  }

  return {
    description,
    quantity: assigned.quantity ?? null,
    unitPrice: assigned.price ?? null,
    lineTotal: assigned.total ?? null,
    barcode: null,
    unit: null,
    cartonPrice: null,
    piecesPerCarton: null,
    discount: null,
    expiryDate: null,
    page: 1,
  };
}

/** Parse already-extracted text into the shared extraction shape. */
export function extractText(input: string, options: { provider?: string; page?: number } = {}): ExtractionResult {
  const lines = String(input ?? '').split(/\r?\n/);
  const fields: ExtractionResult['fields'] = {};
  const warnings: string[] = [];
  let order: ReturnType<typeof headerOrder> | undefined;
  let inTable = false;
  const items: RawLine[] = [];
  let letterheadSeen = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // A letterhead: a short first line with no digits and no "label:" shape.
    // Kept as a guess — the caller only adopts it on a real supplier match.
    if (!inTable && !letterheadSeen && !fields.supplierName && line.length <= 60 && !/\d/.test(line) && !/[:：]/.test(line) && !isTableHeader(line)) {
      letterheadSeen = true;
      fields.letterhead = line;
      continue;
    }

    if (!inTable) {
      for (const spec of HEADER_KEYS) {
        const match = line.match(spec.match);
        if (match) {
          const value = cleanText(match[1], 200);
          if (value && !fields[spec.key]) fields[spec.key] = value;
          break;
        }
      }
      if (isTableHeader(line)) {
        order = headerOrder(line);
        inTable = true;
        continue;
      }
      continue;
    }

    // Summary lines end the table.
    const summary = HEADER_KEYS.find(spec => spec.key !== 'supplierName' && spec.match.test(line) && spec.match.exec(line)?.[1]);
    if (summary) {
      const match = line.match(summary.match);
      const value = cleanText(match?.[1] ?? '', 200);
      if (value) fields[summary.key] = value;
      continue;
    }

    const parsed = parseTextLine(line, order);
    if (parsed) items.push({ ...parsed, page: options.page ?? 1 });
  }

  if (fields.date) {
    const parsedDate = parseDocumentDate(fields.date);
    if (parsedDate) fields.date = parsedDate;
    else {
      warnings.push('\u062a\u0627\u0631\u064a\u062e \u0627\u0644\u0641\u0627\u062a\u0648\u0631\u0629 \u063a\u064a\u0631 \u0645\u0642\u0631\u0648\u0621 \u0641\u064a \u0627\u0644\u0646\u0635.');
      delete fields.date;
    }
  }
  if (!items.length) warnings.push('\u0644\u0645 \u064a\u062a\u0645 \u0627\u0644\u0639\u062b\u0648\u0631 \u0639\u0644\u0649 \u0628\u0646\u0648\u062f \u0641\u064a \u0627\u0644\u0646\u0635.');

  return {
    provider: options.provider || 'text',
    confidence: null,
    pages: [{ page: options.page ?? 1, text: String(input ?? '').slice(0, 20_000) }],
    fields,
    lines: items,
    warnings,
  };
}

/**
 * Merge page-level extractions (e.g. two photos of the same invoice) into one.
 * The first page that has a header field wins; lines are appended in order.
 */
export function mergeExtractions(results: ExtractionResult[]): ExtractionResult {
  const fields: ExtractionResult['fields'] = {};
  const lines: RawLine[] = [];
  const pages: ExtractionResult['pages'] = [];
  const warnings: string[] = [];
  let confidence: number | null = null;
  let provider = 'none';

  for (const result of results) {
    for (const [key, value] of Object.entries(result.fields)) {
      if (!(key in fields) && value !== null && value !== undefined && String(value).trim() !== '') {
        (fields as Record<string, unknown>)[key] = value;
      }
    }
    lines.push(...result.lines);
    pages.push(...result.pages);
    warnings.push(...result.warnings);
    if (confidence === null && result.confidence !== null) confidence = result.confidence;
    if (provider === 'none') provider = result.provider;
  }

  return { provider, confidence, pages, fields, lines, warnings };
}
