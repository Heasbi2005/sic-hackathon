/**
 * Spreadsheet (xlsx / csv) → ExtractionResult.
 *
 * `xlsx@0.18.5` is already a dependency of this repo, so a supplier price list
 * or an exported invoice can be read with zero new infrastructure and zero
 * network calls. This is the one extraction source that is fully real today.
 *
 * The reader is deliberately tolerant about LAYOUT and strict about VALUES:
 *   - it looks for known Arabic/English header words in the first ~15 rows,
 *   - it accepts any column order,
 *   - it stops a table when the description column goes blank twice,
 *   - every cell it cannot map is simply not mapped (the validator reports it).
 */

import * as XLSX from 'xlsx';
import { cleanText, parseDocumentDate } from '../normalize';
import type { ExtractionResult, RawLine } from '../types';

export interface SpreadsheetExtractionOptions {
  /** Sheet name; defaults to the first sheet. */
  sheet?: string;
  /** Max rows read from one sheet. */
  maxRows?: number;
}

const HEADER_PATTERNS: Array<{ key: keyof RawLine | 'unit'; match: RegExp }> = [
  { key: 'barcode', match: /الباركود|باركود|barcode|gtin|ean|upc/i },
  { key: 'description', match: /الصنف|صنف|البيان|بيان|الوصف|وصف|الاسم|اسم|item|product|description|desc/i },
  { key: 'quantity', match: /الكمية|كمية|العدد|عدد|qty|quantity/i },
  { key: 'unit', match: /الوحدة|وحدة|unit|uom/i },
  { key: 'piecesPerCarton', match: /ق[.\s]*د[.\s]*الكرتون|قطع[ةه]?\s*بالكرتون|عدد\s*القطع|pack|pieces\s*per\s*carton|pcs\/ctn/i },
  { key: 'cartonPrice', match: /سعر\s*الكرتون|سعر\s*الكرتون[ةه]|carton\s*price|ctn\s*price/i },
  { key: 'unitPrice', match: /سعر\s*(القطعة|الوحدة|الحبة|الفرد)|سعر|price|unit\s*price|rate/i },
  { key: 'lineTotal', match: /الإجمالي|اجمالي|إجمالي|الصافي|صافي|total|amount|value/i },
  { key: 'discount', match: /الخصم|خصم|discount/i },
  { key: 'expiryDate', match: /الصلاحية|صلاحية|الانتهاء|expiry|expiration|best\s*before/i },
];

const FIELD_PATTERNS: Array<{ key: 'supplierName' | 'invoiceNumber' | 'date' | 'subtotal' | 'discountTotal' | 'netTotal' | 'totalPieces'; match: RegExp }> = [
  { key: 'supplierName', match: /^(المورد|اسم\s*المورد|شركة\s*التوريد|supplier|vendor|from)\s*[:\-]?\s*$/i },
  { key: 'invoiceNumber', match: /^(رقم\s*الفاتورة|فاتورة\s*رقم|invoice\s*(no|number|#)|inv\s*#?)\s*[:\-]?\s*$/i },
  { key: 'date', match: /^(التاريخ|تاريخ\s*الفاتورة|date|invoice\s*date)\s*[:\-]?\s*$/i },
  { key: 'subtotal', match: /^(الإجمالي\s*قبل\s*الخصم|اجمالي\s*قبل\s*الخصم|subtotal|sub\s*total|total\s*before\s*discount)\s*[:\-]?\s*$/i },
  { key: 'discountTotal', match: /^(إجمالي\s*الخصم|اجمالي\s*الخصم|total\s*discount|discount\s*total)\s*[:\-]?\s*$/i },
  { key: 'netTotal', match: /^(الصافي|صافي\s*الفاتورة|الإجمالي\s*النهائي|الاجمالي|grand\s*total|net\s*total|total)\s*[:\-]?\s*$/i },
  { key: 'totalPieces', match: /^(إجمالي\s*القطع|اجمالي\s*القطع|total\s*pieces)\s*[:\-]?\s*$/i },
];

type Cell = string | number | boolean | null;

function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  return String(cell).replace(/\s+/g, ' ').trim();
}

/** A cell that looks like a label with its value inline ("المورد: شركة النور"). */
function splitLabelValue(text: string): { label: string; value: string } | null {
  const match = text.match(/^(.{2,40}?)\s*[:：]\s*(.+)$/);
  if (match) return { label: match[1].trim(), value: match[2].trim() };
  return null;
}

function isBlankRow(row: Cell[]): boolean {
  return row.every(cell => cellText(cell) === '');
}

/**
 * Read the first worksheet (or a named one) and map it to an ExtractionResult.
 * Throws only for a genuinely unreadable workbook; a readable-but-unknown layout
 * returns fields `{}` + `warnings`, so the caller can show "needs review".
 */
export function extractSpreadsheet(
  bytes: Uint8Array | Buffer,
  options: SpreadsheetExtractionOptions = {},
): ExtractionResult {
  const workbook = XLSX.read(bytes, { type: 'buffer', cellDates: false });
  const sheetName = options.sheet && workbook.SheetNames.includes(options.sheet)
    ? options.sheet
    : workbook.SheetNames[0];
  const warnings: string[] = [];
  if (!sheetName) {
    return {
      provider: 'spreadsheet',
      confidence: null,
      pages: [],
      fields: {},
      lines: [],
      warnings: ['\u0627\u0644\u0645\u0644\u0641 \u0644\u0627 \u064a\u062d\u062a\u0648\u064a \u0639\u0644\u0649 \u0623\u064a \u062c\u062f\u0648\u0644.'],
    };
  }

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true });
  const maxRows = options.maxRows ?? 2000;
  const limited = rows.slice(0, maxRows);
  if (rows.length > maxRows) warnings.push(`\u062a\u0645 \u0642\u0631\u0627\u0621\u0629 \u0623\u0648\u0644 ${maxRows} \u0635\u0641 \u0641\u0642\u0637 \u0645\u0646 \u0627\u0644\u062c\u062f\u0648\u0644.`);

  const fields: ExtractionResult['fields'] = {};
  let headerRow = -1;
  let columns: Partial<Record<keyof RawLine | 'unit', number>> = {};

  // ---- pass 1: header fields + the line-table header ----------------------
  for (let r = 0; r < Math.min(limited.length, 60); r++) {
    const row = limited[r] || [];
    const texts = row.map(cellText);

    for (let c = 0; c < texts.length; c++) {
      const text = texts[c];
      if (!text) continue;

      // label and value in the same cell
      const inline = splitLabelValue(text);
      if (inline) {
        const spec = FIELD_PATTERNS.find(entry => entry.match.test(inline.label));
        if (spec && !fields[spec.key]) fields[spec.key] = inline.value;
        continue;
      }

      // label in this cell, value in the next non-empty cell of the row
      const spec = FIELD_PATTERNS.find(entry => entry.match.test(text));
      if (spec && !fields[spec.key]) {
        const value = texts.slice(c + 1).find(candidate => candidate !== '');
        if (value) fields[spec.key] = value;
      }
    }

    // Is this row the line-table header?
    const mapping: Partial<Record<keyof RawLine | 'unit', number>> = {};
    for (let c = 0; c < texts.length; c++) {
      if (!texts[c]) continue;
      for (const pattern of HEADER_PATTERNS) {
        if (pattern.match.test(texts[c]) && mapping[pattern.key] === undefined) {
          mapping[pattern.key] = c;
          break;
        }
      }
    }
    const hasDescription = mapping.description !== undefined;
    const hasValue = mapping.quantity !== undefined || mapping.unitPrice !== undefined ||
      mapping.cartonPrice !== undefined || mapping.lineTotal !== undefined;
    if (hasDescription && hasValue) {
      headerRow = r;
      columns = mapping;
      break;
    }
  }

  // ---- pass 2: the line rows ---------------------------------------------
  const lines: RawLine[] = [];
  if (headerRow === -1) {
    warnings.push('\u0644\u0645 \u064a\u062a\u0645 \u0627\u0644\u0639\u062b\u0648\u0631 \u0639\u0644\u0649 \u062c\u062f\u0648\u0644 \u0623\u0635\u0646\u0627\u0641 \u0628\u0639\u0646\u0627\u0648\u064a\u0646 \u0645\u0639\u0631\u0648\u0641\u0629 (\u0627\u0644\u0635\u0646\u0641 / \u0627\u0644\u0643\u0645\u064a\u0629 / \u0627\u0644\u0633\u0639\u0631).');
  } else {
    let blanks = 0;
    for (let r = headerRow + 1; r < limited.length; r++) {
      const row = limited[r] || [];
      if (isBlankRow(row)) {
        blanks += 1;
        if (blanks >= 2) break;
        continue;
      }
      blanks = 0;
      const description = cellText(row[columns.description!]);
      const pick = (key: keyof RawLine | 'unit'): Cell => {
        const index = columns[key as keyof typeof columns];
        return index === undefined ? null : row[index];
      };
      const quantity = pick('quantity');
      const unitPrice = pick('unitPrice');
      const cartonPrice = pick('cartonPrice');
      const lineTotal = pick('lineTotal');

      // A footer row ("الإجمالي", "المجموع", "total") is not a line.
      if (description && /^(الإجمالي|الاجمالي|المجموع|الصافي|الخصم|total|subtotal|grand total|discount)/i.test(description)
        && !quantity && !unitPrice && !cartonPrice) {
        continue;
      }
      if (!description && !cellText(pick('barcode')) && quantity === null && unitPrice === null) continue;

      lines.push({
        description: description || '',
        barcode: cellText(pick('barcode')) || null,
        quantity: quantity === null ? null : String(quantity),
        unit: cellText(pick('unit')) || null,
        unitPrice: unitPrice === null ? null : String(unitPrice),
        cartonPrice: cartonPrice === null ? null : String(cartonPrice),
        lineTotal: lineTotal === null ? null : String(lineTotal),
        piecesPerCarton: (() => {
          const pack = pick('piecesPerCarton');
          return pack === null ? null : String(pack);
        })(),
        discount: (() => {
          const value = pick('discount');
          return value === null ? null : String(value);
        })(),
        expiryDate: cleanText(pick('expiryDate'), 30),
        page: 1,
      });
    }
  }

  // ---- normalize the date we found ---------------------------------------
  if (fields.date) {
    const parsed = parseDocumentDate(fields.date);
    if (parsed) fields.date = parsed;
    else warnings.push('\u062a\u0627\u0631\u064a\u062e \u0627\u0644\u0641\u0627\u062a\u0648\u0631\u0629 \u063a\u064a\u0631 \u0645\u0642\u0631\u0648\u0621 \u0641\u064a \u0627\u0644\u0645\u0644\u0641.');
  }

  return {
    provider: 'spreadsheet',
    confidence: null,
    pages: [{ page: 1, text: lines.map(line => line.description).join('\n') }],
    fields,
    lines,
    warnings,
  };
}

