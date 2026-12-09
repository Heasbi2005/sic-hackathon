/**
 * Reading a column table, which is a different problem from reading a receipt.
 *
 * Every assertion here corresponds to a defect found while building the reader: a
 * column that vanished, a percentage counted as money, a wrapped name attached to the
 * wrong product, a footer turned into an item.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { columnBands, columnRoleFor, findTableHeader, looksLikeFooter, mergeContinuations, readTableRow } from '../../src/intake/columns';
import { readTableLine } from '../../src/intake/tableReading';
import { extractFields } from '../../src/intake/fields';
import { reconstructTable } from '../../src/intake/layout';
import { NARROW_RECEIPT } from './receipt-fixtures';
import {
  A4_AMBIGUOUS_DISCOUNT,
  A4_BAD_ROW,
  A4_COLUMNS_REORDERED,
  A4_HEADER_ONLY,
  A4_INVOICE,
  A4_UNPLACED_NUMBER,
} from './table-fixtures';

/** The header + rows of a fixture, as the layout stage sees them. */
function layoutOf(lines: Parameters<typeof reconstructTable>[0]) {
  const table = reconstructTable(lines);
  const header = findTableHeader(table.rows.map(row => row.words));
  return { table, header };
}

describe('recognising a column header', () => {
  test('the Arabic and English spellings of every column are recognised', () => {
    const cases: Array<[string, string]> = [
      ['الوصف', 'description'],
      ['الصنف', 'description'],
      ['الكمية', 'quantity'],
      ['qty', 'quantity'],
      ['سعر الوحدة', 'unitPrice'],
      ['unit price', 'unitPrice'],
      ['الإجمالي', 'lineTotal'],
      ['إجمالي السطر', 'lineTotal'],
      ['الخصم', 'discount'],
      ['ضريبة', 'tax'],
      ['ضريبة القيمة المضافة', 'tax'],
      ['الباركود', 'barcode'],
      ['الصلاحية', 'expiry'],
      ['#', 'index'],
    ];
    for (const [text, role] of cases) assert.equal(columnRoleFor(text), role, `«${text}»`);
  });

  test('spelling variants collapse, so a missing diacritic does not lose a column', () => {
    // «ضريبة» vs «ضريبه» is the pair that silently dropped the VAT column.
    assert.equal(columnRoleFor('ضريبه'), 'tax');
    assert.equal(columnRoleFor('الاجمالي'), 'lineTotal');
    assert.equal(columnRoleFor('الكميه'), 'quantity');
  });

  test('the most specific label wins', () => {
    // «سعر الوحدة» must not be read as «سعر», and «إجمالي السطر» must not be «إجمالي».
    assert.equal(columnRoleFor('سعر الوحدة'), 'unitPrice');
    assert.equal(columnRoleFor('سعر'), 'unitPrice');
    assert.equal(columnRoleFor('إجمالي السطر'), 'lineTotal');
  });

  test('a header needs a name column and at least two numeric columns', () => {
    const words = (cells: Array<[string, number, number]>) =>
      cells.map(([text, x0, x1]) => ({ text, box: { x0, y0: 0, x1, y1: 0.02 }, confidence: 90, words: [] }));

    // Name + one number: a receipt printed with a header for looks, not a table.
    assert.equal(findTableHeader([words([['الصنف', 0.1, 0.2], ['الكمية', 0.5, 0.55]])]), null);
    // Two numbers but no name column.
    assert.equal(findTableHeader([words([['الكمية', 0.1, 0.15], ['السعر', 0.5, 0.55]])]), null);
    // The real thing.
    assert.ok(findTableHeader([words([['الصنف', 0.1, 0.2], ['الكمية', 0.5, 0.55], ['السعر', 0.6, 0.65]])]));
  });

  test('overlapping header cells are marked ambiguous rather than ordered arbitrarily', () => {
    const words = [
      { text: 'الصنف', box: { x0: 0.1, y0: 0, x1: 0.3, y1: 0.02 }, confidence: 90, words: [] },
      { text: 'الكمية', box: { x0: 0.2, y0: 0, x1: 0.35, y1: 0.02 }, confidence: 90, words: [] },
      { text: 'الإجمالي', box: { x0: 0.6, y0: 0, x1: 0.7, y1: 0.02 }, confidence: 90, words: [] },
    ];
    const header = findTableHeader([words])!;
    assert.ok(header.columns.some(column => column.ambiguous));
  });
});

describe('column bands', () => {
  test('bands meet at the midpoint between headers', () => {
    const header = layoutOf(A4_INVOICE).header!;
    const bands = columnBands(header.columns);
    for (let i = 1; i < bands.length; i += 1) {
      assert.ok(Math.abs(bands[i].x0 - bands[i - 1].x1) < 1e-9, 'bands must not overlap or leave a gap');
    }
  });

  test('the outer bands reach the page edges, so a margin value still lands somewhere', () => {
    const header = layoutOf(A4_INVOICE).header!;
    const bands = columnBands(header.columns);
    assert.equal(bands[0].x0, 0);
    assert.equal(bands[bands.length - 1].x1, 1);
  });
});

describe('a real A4 invoice', () => {
  const fields = extractFields(A4_INVOICE);

  test('the header was found, and every column was identified', () => {
    assert.ok(fields.tableReport, 'the page was not read as a table');
    assert.deepEqual(fields.tableReport!.roles, ['index', 'description', 'quantity', 'unitPrice', 'discount', 'tax', 'lineTotal']);
    assert.deepEqual(fields.tableReport!.unknownHeaders, []);
  });

  test('all four items are read, with a quantity, a price and a total', () => {
    assert.equal(fields.lines.length, 4);
    assert.deepEqual(
      fields.lines.map(line => line.quantity),
      [5, 3, 10, 2],
    );
    assert.deepEqual(
      fields.lines.map(line => line.unitPriceText),
      ['24.00', '45.50', '12.00', '250.00'],
    );
    assert.deepEqual(
      fields.lines.map(line => line.lineTotalText),
      ['136.80', '155.61', '123.12', '570.00'],
    );
  });

  test('a wrapped description belongs to the item ABOVE it, in printed order', () => {
    assert.equal(fields.lines[0].description, 'شيبسي مقاس 90 جرام');
    assert.equal(fields.lines[1].description, 'عصير جهينة');
  });

  test('no line mixes two products, which is what a wrong merge produces', () => {
    for (const line of fields.lines) {
      assert.ok(!/جرام\s+عصير/.test(line.description), `«${line.description}» joined two products`);
    }
  });

  test('every line reconciles, and the basis is stated rather than assumed', () => {
    for (const line of fields.lines) {
      assert.equal(line.assignment, 'consistent', `«${line.description}»: ${line.noteAr}`);
      assert.ok(line.totalBasis && line.totalBasis !== 'net', 'the VAT basis was not recorded');
    }
  });

  test('the percentage discount is read as a percentage, not as 10 pounds', () => {
    const coffee = fields.lines[2];
    assert.match(String(coffee.noteAr), /خصم/);
    assert.match(String(coffee.noteAr), /ضريبة/);
    // The basis is recorded structurally too, not only in prose.
    assert.equal(coffee.totalBasis, 'less_discount_plus_tax');
  });

  test('the printed totals block is read as totals, not as items', () => {
    assert.equal(fields.netTotalText, '985.53');
    assert.equal(fields.taxText, '121.03');
    assert.equal(fields.subtotalText, '864.50');
    // A totals row must not also become a line.
    assert.ok(!fields.lines.some(line => /المجموع|الإجمالي/.test(line.description)));
  });

  test('a label word left over after the match does not become part of the value', () => {
    // «المجموع قبل الضريبة 864.50» used to store «قبل الضريبة 864.50».
    assert.doesNotMatch(String(fields.subtotalText), /[^\d.]/);
  });

  test('the header row itself is not mined for items', () => {
    assert.ok(!fields.lines.some(line => /الوصف|الكمية/.test(line.description)));
  });
});

describe('columns in a different order', () => {
  test('the header decides, not the reading order', () => {
    const fields = extractFields(A4_COLUMNS_REORDERED);
    assert.deepEqual(fields.tableReport!.roles, ['description', 'lineTotal', 'quantity', 'unitPrice']);
    const line = fields.lines[0];
    // Reading order would have taken 120.00 as the quantity.
    assert.equal(line.quantity, 5);
    assert.equal(line.unitPriceText, '24.00');
    assert.equal(line.lineTotalText, '120.00');
    assert.equal(line.assignment, 'consistent');
  });
});

describe('numbers that do not fit', () => {
  test('a row that does not multiply out is inconsistent, not repaired', () => {
    const fields = extractFields(A4_BAD_ROW);
    const line = fields.lines[0];
    assert.equal(line.assignment, 'inconsistent');
    assert.equal(line.unitPriceText, '24.00');
    assert.equal(line.lineTotalText, '130.00');
    assert.equal(line.quantity, 5);
    // The wrong unit price is not back-solved from the wrong total.
    assert.equal(line.unitPriceDerived, false);
  });

  test('a discount that reads equally well as money or percent is left unresolved', () => {
    const fields = extractFields(A4_AMBIGUOUS_DISCOUNT);
    const line = fields.lines[0];
    assert.equal(line.assignment, 'unresolved', 'an ambiguous discount was resolved into a fact');
    assert.match(String(line.noteAr), /أكتر من تفسير|نوع الخصم/);
  });

  test('a number outside every column is reported, not snapped into one', () => {
    const fields = extractFields(A4_UNPLACED_NUMBER);
    assert.ok(fields.tableReport!.unplacedRows.length > 0, 'an unplaceable number vanished silently');
    assert.match(fields.tableReport!.unplacedRows.join(' '), /77/);
    // And it did not corrupt the item it sat next to.
    assert.equal(fields.lines[0].quantity, 5);
    assert.equal(fields.lines[0].lineTotalText, '120.00');
  });

  test('a header with no rows is a table with no items, not an empty page', () => {
    const fields = extractFields(A4_HEADER_ONLY);
    assert.ok(fields.tableReport);
    assert.equal(fields.lines.length, 0);
  });
});

describe('footers are not items and not continuations', () => {
  test('a thank-you line is reported as skipped', () => {
    const footer = { text: '', words: [{ text: 'شكراً', x0: 0.3, x1: 0.4, y: 0.9 }, { text: 'لزيارتكم', x0: 0.41, x1: 0.55, y: 0.9 }] };
    const lines = [...A4_INVOICE, ...([footer] as unknown as typeof A4_INVOICE)];
    const fields = extractFields(lines);
    assert.ok(!fields.lines.some(line => /شكر/.test(line.description)), 'a greeting became part of an item');
  });

  test('the footer vocabulary is explicit', () => {
    for (const text of ['شكراً لزيارتكم', 'الاستبدال خلال 14 يوم', 'تليفون: 0100', 'Thank you']) {
      assert.equal(looksLikeFooter(text), true, text);
    }
    for (const text of ['مقاس 90 جرام', 'شيبسي عائلي', 'عصير']) {
      assert.equal(looksLikeFooter(text), false, text);
    }
  });

  test('a trailing wrapped line attaches to the last item above it', () => {
    const readings = [
      { rowIndex: 0, cells: [{ role: 'description' as const, text: 'شيبسي', x0: 0.1, x1: 0.2, centre: 0.15 }, { role: 'quantity' as const, text: '5', x0: 0.5, x1: 0.52, centre: 0.51 }, { role: 'unitPrice' as const, text: '24.00', x0: 0.6, x1: 0.65, centre: 0.62 }, { role: 'lineTotal' as const, text: '120.00', x0: 0.7, x1: 0.8, centre: 0.75 }], unplaced: [], description: 'شيبسي', fullText: 'شيبسي 5 24.00 120.00', hasNumbers: true, continuation: false },
      { rowIndex: 1, cells: [{ role: 'description' as const, text: 'كبير', x0: 0.1, x1: 0.2, centre: 0.15 }], unplaced: [], description: 'كبير', fullText: 'كبير', hasNumbers: false, continuation: true },
    ];
    const result = mergeContinuations(readings);
    assert.equal(result.merged.length, 1);
    assert.equal(result.merged[0].extraDescription, 'كبير');
  });

  test('a body row with numbers is never treated as a continuation', () => {
    // The bug: "2 عصير 3 45.50" was folded into the item above because its
    // description cell existed, losing a whole product line.
    const { table, header } = layoutOf(A4_INVOICE);
    const itemRow = table.rows.find(row => row.text.includes('عصير'))!;
    const reading = readTableRow(itemRow.words, header!);
    assert.equal(reading.continuation, false);
    assert.equal(reading.hasNumbers, true);
  });
});

describe('the two readers produce the same contract', () => {
  test('a table line is a ReceiptLineReading, so nothing downstream branches', () => {
    const { table, header } = layoutOf(A4_BAD_ROW);
    const itemRow = table.rows.find(row => row.index > header!.rowIndex)!;
    const line = readTableLine(readTableRow(itemRow.words, header!))!;
    // Phase 5 widened the reading with the tax/discount basis. What matters for the
    // contract is that it is still ONE shape shared with the receipt path, and that
    // draft.ts is still the only arithmetic validator.
    const receiptKeys = Object.keys(extractFields(NARROW_RECEIPT).lines[0]).sort();
    assert.deepEqual(Object.keys(line).sort(), receiptKeys);
  });
});
