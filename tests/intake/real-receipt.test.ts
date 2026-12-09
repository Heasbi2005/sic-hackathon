/**
 * A REAL photograph, not a synthetic layout.
 *
 * Every assertion here came from a defect the general fixtures missed, because those
 * fixtures were written by the same person who wrote the parser — they shared its
 * assumptions. This receipt came from a phone camera in an Egyptian supermarket and
 * disagreed with six of them at once.
 *
 * The source image is `tests/intake/fixtures/mansour-receipt.jpeg`; the geometry in
 * `mansour-receipt.ts` was measured from it. The arithmetic is the receipt's own.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractFields } from '../../src/intake/fields';
import { extractFromOcr } from '../../src/intake/receipt';
import { looksNumeric, numericValue } from '../../src/intake/fields';
import { columnRoleFor, looksLikeDiscountRow } from '../../src/intake/columns';
import { reconstructTable } from '../../src/intake/layout';
import { readTableRow, findTableHeader } from '../../src/intake/columns';
import { MANSOUR_RECEIPT } from './mansour-receipt';
import * as diagnosticsModule from '../../src/intake/diagnostics';
import * as messagesModule from '../../src/intake/messages';

const fields = extractFields(MANSOUR_RECEIPT);
const extraction = extractFromOcr([
  { pageIndex: 0, lines: MANSOUR_RECEIPT, text: 'receipt', meanConfidence: 84, charCount: 900 },
]);

describe('numbers this receipt actually prints', () => {
  test('a scale weight with four decimals is a number', () => {
    // «0.1800» — half a kilo of cold cuts. A two-decimal cap rejected it and the
    // quantity column went empty on that line.
    assert.equal(looksNumeric('0.1800'), true);
    assert.equal(numericValue('0.1800'), 0.18);
  });

  test('a parenthesised amount is NEGATIVE', () => {
    // Accounting parentheses mean minus. Reading them as positive turned each discount
    // into a surcharge, so no discounted line could ever reconcile.
    assert.equal(numericValue('(3.00)'), -3);
    assert.equal(numericValue('(9.51)'), -9.51);
    assert.equal(looksNumeric('(3.00)'), true);
  });

  test('an ordinary amount is unaffected', () => {
    assert.equal(numericValue('40.95'), 40.95);
    assert.equal(numericValue('1'), 1);
  });
});

describe('the quantity column this receipt prints', () => {
  test('«عدد/الوزن» is the quantity column', () => {
    // The label mixes counted items and weighed ones. Unrecognised, every line lost its
    // quantity and the pack size («500 جم») became the price.
    assert.equal(columnRoleFor('عدد/الوزن'), 'quantity');
    assert.equal(columnRoleFor('عدد الوزن'), 'quantity');
  });

  test('it is recognised in the page header', () => {
    assert.ok(fields.tableReport, 'the page was not read as a table');
    assert.deepEqual(fields.tableReport!.roles, ['lineTotal', 'unitPrice', 'quantity', 'description']);
    assert.deepEqual(fields.tableReport!.unknownHeaders, []);
  });
});

describe('the four items on this receipt', () => {
  test('all four are found, with quantity, price and total', () => {
    assert.equal(fields.lines.length, 4);
    assert.deepEqual(
      fields.lines.map(line => line.quantity),
      [1, 1, 0.18, 1],
    );
    assert.deepEqual(
      fields.lines.map(line => line.unitPriceText),
      ['40.95', '16.25', '128.99', '32.50'],
    );
    assert.deepEqual(
      fields.lines.map(line => line.lineTotalText),
      ['40.95', '16.25', '23.22', '32.50'],
    );
  });

  test('every line reconciles with its own printed total', () => {
    for (const line of fields.lines) {
      assert.equal(line.assignment, 'consistent', `«${line.description}»: ${line.noteAr}`);
    }
  });

  test('the weighed line is carried, not dropped, and says why', () => {
    const weighed = fields.lines[2];
    assert.match(weighed.description, /تيدر/);
    assert.equal(weighed.quantity, 0.18);
    // The fractional quantity is stated plainly rather than rounded or discarded.
    assert.match(String(weighed.noteAr), /وزن|0.1800/);
  });

  test('the description keeps the pack size that belongs to it', () => {
    // The pack («500 جم», «1 كجم», «105 جم») is part of the product name on a receipt,
    // and must not be mined as a quantity or a price.
    assert.match(fields.lines[0].description, /500 جم/);
    assert.match(fields.lines[2].description, /1 كجم/);
    assert.match(fields.lines[3].description, /105 جم/);
  });
});

describe('the per-item discounts', () => {
  test('each discount row attaches to the item printed above it', () => {
    assert.deepEqual(
      fields.lines.map(line => line.discountCents),
      [-300, -200, -522, -951],
    );
  });

  test('a discount row is not an item of its own', () => {
    assert.ok(
      !fields.lines.some(line => /^خصم/.test(line.description)),
      'a discount row became a product',
    );
  });

  test('the discount-row detector requires the wording AND a negative amount', () => {
    const table = reconstructTable(MANSOUR_RECEIPT);
    const header = findTableHeader(table.rows.map(row => row.words))!;
    const discountRow = table.rows.find(row => row.text.includes('(3.00)'))!;
    assert.equal(looksLikeDiscountRow(readTableRow(discountRow.words, header)), true);

    // A product whose NAME contains the word is not a discount row.
    const item = table.rows.find(row => row.text.includes('تيدر'))!;
    assert.equal(looksLikeDiscountRow(readTableRow(item.words, header)), false);
  });

  test('a discount row never becomes the DOCUMENT discount total', () => {
    // It used to: the first «خصم خاص (3.00)» was consumed as `discountTotal`, which both
    // took the wrong number and stopped the line above from receiving its discount.
    assert.notEqual(fields.discountText, 'خاص (3.00)');
  });
});

describe('the totals block', () => {
  test('«المجموع الكلى» is the net total, and the amount precedes the label', () => {
    // The amount is printed to the LEFT of its label on an Arabic receipt, so taking
    // only what followed the label found nothing and fell through to a shorter label.
    assert.equal(fields.netTotalText, '93.19');
  });

  test('the money actually adds up: 112.92 gross − 19.73 discounts = 93.19', () => {
    const gross = 40.95 + 16.25 + 23.22 + 32.5;
    const discounts = 3 + 2 + 5.22 + 9.51;
    assert.equal(Number(gross.toFixed(2)), 112.92);
    assert.equal(Number(discounts.toFixed(2)), 19.73);
    assert.equal(Number((gross - discounts).toFixed(2)), 93.19);
    // And the receipt's own «توفير 19.73» equals the discount sum exactly.
    assert.equal(Number(discounts.toFixed(2)), 19.73);
  });

  test('the column header row never supplies a labelled value', () => {
    // «الصنف عدد/الوزن السعر الإجمالي» matched the «الإجمالي» label and made the net
    // total «السعر عدد/الوزن الصنف» — a heading recorded as an amount.
    assert.doesNotMatch(String(fields.netTotalText ?? ''), /الصنف|السعر|عدد/);
  });
});

describe('what the reviewer is told about this receipt', () => {
  test('the footer lines are reported as skipped, not silently dropped', () => {
    const report = extraction.diagnostics.pages[0];
    const skipped = report.skippedRows.join(' ');
    // The saving line and the returns policy are not items.
    assert.match(skipped, /توفير|الإيصال|التوصيل/);
  });

  test('no line is invented for the footer', () => {
    for (const line of extraction.lines) {
      assert.doesNotMatch(line.description, /يرجى حفظ|خدمة التوصيل/);
    }
  });
});

describe('a deployment failure is not blamed on the photo', () => {
  test('the Arabic message for an unavailable service says so explicitly', () => {
    // This is the message the reviewer saw: «المشكلة في الخدمة، مش في صورتك».
    const { diagnoseFailure } = diagnosticsModule;
    const diagnosis = diagnoseFailure({
      mimeType: 'image/jpeg',
      providerCodes: ['ENGINE_UNAVAILABLE'],
      providerUnavailable: true,
      pixels: { width: 960, height: 1280 },
    });
    assert.equal(diagnosis.code, 'PROVIDER_UNAVAILABLE');
    assert.match(diagnosis.messageAr, /المشكلة في الخدمة/);
    assert.equal(diagnosis.retryable, true);
  });

  test('and it no longer carries the code that blames the document', () => {
    // `SOURCE_UNREADABLE` means "these bytes could not be read". It was printed under a
    // message saying the opposite, and the CODE is what a reviewer quotes to support.
    const { ISSUE_MESSAGES } = messagesModule;
    assert.ok(ISSUE_MESSAGES.PROVIDER_UNAVAILABLE);
    assert.match(ISSUE_MESSAGES.PROVIDER_UNAVAILABLE.message, /مش في صورتك/);
    assert.doesNotMatch(ISSUE_MESSAGES.PROVIDER_UNAVAILABLE.message, /أعد تصوير/);
  });
});
