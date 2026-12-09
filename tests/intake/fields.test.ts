/**
 * Reading a receipt — the rules, on the layouts that actually appear.
 *
 * The assertions are about *what the pipeline is willing to claim*: a complete row
 * must be read, an ambiguous row must be left ambiguous, and a row that does not
 * add up must be reported rather than silently repaired.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractFields, isColumnHeader, isLetterhead, looksNumeric, numericValue, readLine } from '../../src/intake/fields';
import { reconstructTable, splitRowIntoCells } from '../../src/intake/layout';
import {
  AMBIGUOUS_TWO_NUMBER_ROW,
  HALF_READ_LINE,
  NARROW_RECEIPT,
  RECEIPT_WITH_BAD_LINE,
} from './receipt-fixtures';

describe('numbers as printed', () => {
  test('Arabic-Indic and Latin digits are both numbers', () => {
    assert.equal(looksNumeric('١٢'), true);
    assert.equal(looksNumeric('12'), true);
    assert.equal(looksNumeric('1,250.50'), true);
    assert.equal(looksNumeric('شيبسي'), false);
    assert.equal(looksNumeric('9.50.'), false);
  });

  test('Arabic and Western amounts parse to the same value', () => {
    assert.equal(numericValue('١٢٫٥٠'), 12.5);
    assert.equal(numericValue('12.50'), 12.5);
    assert.equal(numericValue('1,250.50'), 1250.5);
  });

  test('an unparsable amount is null, never zero', () => {
    assert.equal(numericValue('--'), null);
    assert.equal(numericValue(''), null);
  });
});

describe('layout', () => {
  test('a wrapped product name stays one cell', () => {
    const table = reconstructTable([
      { text: 'شيبسي عائلي كبير', confidence: 80, box: { x0: 0.05, y0: 0.1, x1: 0.5, y1: 0.12 }, words: [
        { text: 'شيبسي', confidence: 80, box: { x0: 0.05, y0: 0.1, x1: 0.2, y1: 0.12 } },
        { text: 'عائلي', confidence: 80, box: { x0: 0.21, y0: 0.1, x1: 0.35, y1: 0.12 } },
        { text: 'كبير', confidence: 80, box: { x0: 0.36, y0: 0.1, x1: 0.5, y1: 0.12 } },
      ] },
    ]);
    assert.equal(table.cells[0].length, 1);
  });

  test('a wide gap splits a row into cells, which is what makes a receipt row readable', () => {
    const table = reconstructTable([NARROW_RECEIPT[6]]);
    const cells = splitRowIntoCells(table.rows[0]);
    assert.ok(cells.length >= 3, `expected the row to split into columns, got ${cells.length}`);
  });

  test('rows are ordered top-to-bottom without dropping any', () => {
    const table = reconstructTable(NARROW_RECEIPT);
    const ys = table.rows.map(row => row.box.y0);
    assert.deepEqual(ys, [...ys].sort((a, b) => a - b));
    assert.equal(table.rows.length, NARROW_RECEIPT.length);
  });
});

describe('a complete thermal receipt', () => {
  const fields = extractFields(NARROW_RECEIPT);

  test('the three line items are read with a quantity and a price', () => {
    assert.equal(fields.lines.length, 3);
    assert.deepEqual(fields.lines.map(line => line.description), ['شيبسي عائلي', 'عصير جهينة', 'نسكافيه']);
    assert.deepEqual(fields.lines.map(line => line.quantity), [2, 3, 1]);
    assert.deepEqual(fields.lines.map(line => line.unitPriceText), ['9.50', '4.00', '12.00']);
    assert.deepEqual(fields.lines.map(line => line.lineTotalText), ['19.00', '12.00', '12.00']);
    assert.deepEqual(fields.lines.map(line => line.assignment), ['consistent', 'consistent', 'consistent']);
    assert.deepEqual(fields.lines.map(line => line.unitPriceDerived), [false, false, false]);
  });

  test('header fields come from the labels, not from guessing', () => {
    assert.equal(fields.invoiceNumber, '1024');
    assert.equal(fields.date, '07/12/2026');
    assert.equal(fields.subtotalText, '43.00');
    assert.equal(fields.netTotalText, '43.00');
    assert.equal(fields.paidText, '50.00');
    assert.equal(fields.remainingText, '7.00');
  });

  test('the shop name is offered as a letterhead guess, not as a confirmed supplier', () => {
    assert.equal(fields.letterhead, 'سوبر ماركت النور');
    assert.equal(fields.supplierName, null, 'a letterhead must never be promoted to supplier without a match');
  });

  test('address, phone and the greeting are not mistaken for items', () => {
    assert.ok(!fields.lines.some(line => /شارع|تليفون|شكر/.test(line.description)));
    assert.ok(fields.skippedRows.includes('شكراً لزيارتكم'));
  });

  test('the phone number is not read as the invoice number or a total', () => {
    const values = [fields.invoiceNumber, fields.subtotalText, fields.netTotalText].filter(Boolean);
    assert.ok(!values.includes('01001234567'));
  });
});

describe('a receipt whose line does not add up', () => {
  const fields = extractFields(RECEIPT_WITH_BAD_LINE);

  test('the printed numbers are kept exactly as printed', () => {
    const bad = fields.lines.find(line => line.description === 'شيبسي')!;
    assert.equal(bad.unitPriceText, '9.50');
    assert.equal(bad.lineTotalText, '19.50');
    assert.equal(bad.quantity, 2);
  });

  test('it is marked inconsistent and the note names the arithmetic', () => {
    const bad = fields.lines.find(line => line.description === 'شيبسي')!;
    assert.equal(bad.assignment, 'inconsistent');
    assert.match(String(bad.noteAr), /الكمية × سعر الوحدة/);
  });

  test('the price is NOT rewritten to 9.75 to make the total work', () => {
    const bad = fields.lines.find(line => line.description === 'شيبسي')!;
    assert.notEqual(bad.unitPriceText, '9.75');
  });
});

describe('a two-number row', () => {
  const fields = extractFields(AMBIGUOUS_TWO_NUMBER_ROW);

  test('the unit price is marked as derived, never as printed', () => {
    const line = fields.lines[0];
    assert.equal(line.quantity, 12);
    assert.equal(line.lineTotalText, '144');
    assert.equal(line.unitPriceDerived, true);
    assert.match(String(line.noteAr), /محسوب/);
  });

  test('a derived reading is not claimed as consistent', () => {
    assert.equal(fields.lines[0].assignment, 'unresolved');
  });
});

describe('a half-read line', () => {
  const fields = extractFields(HALF_READ_LINE);

  test('the readable name is kept even though the numbers are not', () => {
    assert.equal(fields.lines.length, 1);
    assert.equal(fields.lines[0].description, 'جبنة رومي');
    assert.equal(fields.lines[0].unitPriceText, null);
    assert.equal(fields.lines[0].assignment, 'unresolved');
  });

  test('the supplier label is read even when everything else is not', () => {
    assert.equal(fields.supplierName, 'شركة النيل');
  });
});

describe('label and letterhead guards', () => {
  test('a column header is recognised', () => {
    assert.equal(isColumnHeader('الصنف الكمية السعر الإجمالي'), true);
    assert.equal(isColumnHeader('Item Qty Price Total'), true);
    assert.equal(isColumnHeader('شيبسي 2 9.50 19.00'), false);
  });

  test('the letterhead guard rejects rows that are not names', () => {
    assert.equal(isLetterhead('سوبر ماركت النور'), true);
    assert.equal(isLetterhead('تليفون: 0100'), false);
    assert.equal(isLetterhead('شكراً لزيارتكم'), false);
    assert.equal(isLetterhead('الصنف الكمية السعر'), false);
    assert.equal(isLetterhead('27 شارع الجيش'), false);
  });

  test('a row with no numbers is not an item', () => {
    const row = { index: 0, text: 'شكراً لزيارتكم', box: { x0: 0, y0: 0, x1: 1, y1: 0.02 }, confidence: 70, words: [] };
    assert.equal(readLine(row), null);
  });
});
