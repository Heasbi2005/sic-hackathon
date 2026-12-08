/**
 * Extraction: the two sources that are REAL today.
 *
 *  - spreadsheet: built here with `xlsx` itself, then read back, so the test
 *    exercises the same code path a supplier price list takes.
 *  - text: an invoice transcribed as text (what a PDF viewer or an external OCR
 *    would give us).
 *
 * The vision provider is NOT tested as working, because it is not configured.
 * Its only tested behaviour is the honest failure.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { extractSpreadsheet } from '../../src/intake/extract/spreadsheet';
import { extractText, parseTextLine } from '../../src/intake/extract/text';
import { resolveOcrProvider, notConfiguredProvider } from '../../src/intake/extract/ocrProvider';
import { buildCandidate } from '../../src/intake/candidate';
import { reviewCandidate } from '../../src/intake/draft';
import { CATALOG } from './fixtures';

function workbook(sheets: Record<string, Array<Array<string | number | null>>>): Buffer {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

const PRICE_LIST = [
  ['شركة النور للتوزيع', null, null, null],
  ['رقم الفاتورة:', 'INV-7781', null, null],
  ['التاريخ:', '2026-12-01', null, null],
  [null, null, null, null],
  ['الصنف', 'الكمية', 'سعر القطعة', 'الإجمالي'],
  ['شيبسي كبير ٥٠ جرام', 5, 5.5, 660],
  ['شيتوس جبنة ٤٠ جرام', 3, 4.25, 306],
  [null, null, null, null],
  ['الإجمالي', null, null, 966],
];

describe('extractSpreadsheet', () => {
  test('reads the header fields', () => {
    const result = extractSpreadsheet(workbook({ Invoice: PRICE_LIST }));
    assert.equal(result.fields.invoiceNumber, 'INV-7781');
    assert.equal(result.fields.date, '2026-12-01');
    assert.equal(result.provider, 'spreadsheet');
  });

  test('reads the line table in document order', () => {
    const result = extractSpreadsheet(workbook({ Invoice: PRICE_LIST }));
    // The label "شركة النور للتوزيع" is on its own row with no header word, so the
    // supplier name comes from the invoice header scan only when labelled. Here it
    // is a bare first cell, so we assert what we actually support.
    assert.equal(result.lines.length, 2);
    assert.equal(result.lines[0].description, 'شيبسي كبير ٥٠ جرام');
    assert.equal(result.lines[0].quantity, '5');
    assert.equal(result.lines[1].unitPrice, '4.25');
  });

  test('a footer row is not treated as a line', () => {
    const result = extractSpreadsheet(workbook({ Invoice: PRICE_LIST }));
    assert.equal(result.lines.filter(line => /الإجمالي/.test(line.description)).length, 0);
  });

  test('column order does not matter', () => {
    const reordered = [
      ['الصنف', 'الإجمالي', 'سعر القطعة', 'الكمية'],
      ['شيبسي كبير ٥٠ جرام', 660, 5.5, 5],
    ];
    const result = extractSpreadsheet(workbook({ S: reordered }));
    assert.equal(result.lines[0].description, 'شيبسي كبير ٥٠ جرام');
    assert.equal(result.lines[0].quantity, '5');
    assert.equal(result.lines[0].unitPrice, '5.5');
    assert.equal(result.lines[0].lineTotal, '660');
  });

  test('English headers work too', () => {
    const english = [
      ['Item', 'Qty', 'Price', 'Total'],
      ['Pepsi Cola 330ml', 4, 8, 32],
    ];
    const result = extractSpreadsheet(workbook({ Sheet1: english }));
    assert.equal(result.lines.length, 1);
    assert.equal(result.lines[0].quantity, '4');
  });

  test('an unknown layout yields no lines and says so', () => {
    const result = extractSpreadsheet(workbook({ S: [['a', 'b'], ['1', '2']] }));
    assert.equal(result.lines.length, 0);
    assert.ok(result.warnings.length > 0);
  });

  test('the barcode column is carried through', () => {
    const withBarcode = [
      ['الصنف', 'الباركود', 'الكمية', 'السعر'],
      ['شيتوس جبنة', '6221031001241', 3, 4.25],
    ];
    const result = extractSpreadsheet(workbook({ S: withBarcode }));
    assert.equal(result.lines[0].barcode, '6221031001241');
  });

  test('a named sheet can be selected', () => {
    const result = extractSpreadsheet(
      workbook({ Cover: [['x']], Data: [['الصنف', 'الكمية', 'السعر'], ['بيبسي', 1, 8]] }),
      { sheet: 'Data' },
    );
    assert.equal(result.lines.length, 1);
  });

  test('a junk buffer yields no lines rather than throwing', () => {
    // xlsx accepts arbitrary text as a single-column sheet, so the honest
    // contract is "no lines + a warning", not "rejected file".
    const result = extractSpreadsheet(Buffer.from('not a workbook'));
    assert.equal(result.lines.length, 0);
  });

  test('end to end: a real xlsx becomes a clean draft', () => {
    const rows: Array<Array<string | number>> = [
      ['المورد:', 'شركة النور للتوزيع'],
      ['رقم الفاتورة:', 'INV-7781'],
      ['التاريخ:', '2026-12-01'],
      ['الصنف', 'الباركود', 'الكمية', 'عدد القطع بالكرتونة', 'سعر القطعة', 'الإجمالي'],
      ['شيبسي كبير ٥٠ جرام', '6221031001234', 5, 24, 5.5, 660],
      ['شيتوس جبنة ٤٠ جرام', '6221031001241', 3, 24, 4.25, 306],
    ];
    const extraction = extractSpreadsheet(workbook({ Invoice: rows }));
    const candidate = buildCandidate(extraction, CATALOG, { asOf: '2026-12-08' });
    const review = reviewCandidate(candidate, { catalog: CATALOG }, { asOf: '2026-12-08' });
    assert.deepEqual(review.blockers.map(issue => issue.code), []);
    assert.ok(review.draft);
    assert.equal(review.draft!.totals.netTotal, 966);
    assert.equal(review.draft!.totals.totalPieces, 192);
  });
});

describe('extractText', () => {
  const invoiceText = [
    'شركة النور للتوزيع',
    'رقم الفاتورة: INV-7781',
    'التاريخ: 2026-12-01',
    '',
    'الصنف  الكمية  السعر  الإجمالي',
    'شيبسي كبير ٥٠ جرام  5  5.50  660.00',
    'شيتوس جبنة ٤٠ جرام  3  4.25  306.00',
    '',
    'الإجمالي قبل الخصم: 966.00',
    'الصافي: 966.00',
  ].join('\n');

  test('reads labelled header fields', () => {
    const result = extractText(invoiceText);
    assert.equal(result.fields.invoiceNumber, 'INV-7781');
    assert.equal(result.fields.date, '2026-12-01');
    assert.equal(result.fields.subtotal, '966.00');
    assert.equal(result.fields.netTotal, '966.00');
  });

  test('reads table lines', () => {
    const result = extractText(invoiceText);
    assert.equal(result.lines.length, 2);
    assert.equal(result.lines[0].description, 'شيبسي كبير ٥٠ جرام');
    assert.equal(result.lines[0].quantity, '5');
    assert.equal(result.lines[0].lineTotal, '660.00');
  });

  test('an unparseable date is dropped with a warning', () => {
    const result = extractText('التاريخ: ٣١/٠٢/٢٠٢٦\nالصنف الكمية السعر\nبيبسي 1 8');
    assert.equal(result.fields.date, undefined);
    assert.ok(result.warnings.length > 0);
  });

  test('plain text with no table has no lines and says so', () => {
    const result = extractText('مجرد كلام لا يحتوي جدول');
    assert.equal(result.lines.length, 0);
    assert.ok(result.warnings.length > 0);
  });
});

describe('parseTextLine', () => {
  test('description plus three numbers', () => {
    const line = parseTextLine('بيبسي كولا ٣٣٠ مل  4  8.00  384.00');
    assert.ok(line);
    assert.equal(line!.description, 'بيبسي كولا ٣٣٠ مل');
    assert.equal(line!.quantity, '4');
    assert.equal(line!.unitPrice, '8.00');
    assert.equal(line!.lineTotal, '384.00');
  });

  test('two numbers: quantity then price', () => {
    const line = parseTextLine('شيتوس  3  4.25');
    assert.equal(line!.quantity, '3');
    assert.equal(line!.unitPrice, '4.25');
    assert.equal(line!.lineTotal, null);
  });

  test('a line with no number is not a line', () => {
    assert.equal(parseTextLine('الإجمالي'), null);
  });

  test('a line with no text is not a line', () => {
    assert.equal(parseTextLine('12 34'), null);
  });
});

describe('OCR provider — honest state', () => {
  test('with no configuration the provider reports NOT_CONFIGURED', async () => {
    assert.equal(resolveOcrProvider({}).available, false);
    const outcome = await resolveOcrProvider({}).extract({
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'image/jpeg',
      fileName: 'invoice.jpg',
      tenantId: 't1',
      languages: ['ar'],
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.ok === false && outcome.code, 'NOT_CONFIGURED');
  });

  test('asking for a vendor that is not implemented still reports NOT_CONFIGURED', async () => {
    const provider = resolveOcrProvider({ provider: 'google-vision', apiKey: 'not-a-real-key' });
    assert.equal(provider.name, 'none');
    assert.equal(provider.available, false);
  });

  test('the default provider does not pretend to read anything', async () => {
    const outcome = await notConfiguredProvider.extract({
      bytes: new Uint8Array(),
      mimeType: 'image/png',
      fileName: 'x.png',
      tenantId: 't1',
      languages: ['ar'],
    });
    assert.equal(outcome.ok, false);
  });
});
