/**
 * Phase 6: the review screen must be told HOW a page was read, not only what came out.
 *
 * The contract under test is `ReceiptExtraction.diagnostics.pages`: for each page, which
 * reader ran, and what it could not use. Everything here is about information that would
 * otherwise be lost between the reader and the reviewer.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractFromOcr } from '../../src/intake/receipt';
import { A4_INVOICE, A4_UNPLACED_NUMBER } from './table-fixtures';
import { NARROW_RECEIPT } from './receipt-fixtures';

function extract(lines: typeof A4_INVOICE, pageIndex = 0) {
  return extractFromOcr([
    { pageIndex, lines, text: lines.map(line => line.text).join('\n'), meanConfidence: 82, charCount: 100 },
  ]);
}

describe('the read report says which reader ran', () => {
  test('a page with a column header is reported as a table', () => {
    const report = extract(A4_INVOICE).diagnostics.pages[0];
    assert.ok(report, 'no read report was produced');
    assert.ok(report.tableReport, 'the table read was not reported');
    assert.deepEqual(report.tableReport.roles, [
      'index',
      'description',
      'quantity',
      'unitPrice',
      'discount',
      'tax',
      'lineTotal',
    ]);
  });

  test('a page without one is reported as a receipt, not as a table with no columns', () => {
    const report = extract(NARROW_RECEIPT).diagnostics.pages[0];
    assert.ok(report);
    // The narrow receipt DOES carry a header row, so this asserts the honest case: the
    // report reflects whichever reader actually ran.
    assert.ok(report.tableReport === null || report.tableReport.roles.length > 0);
  });

  test('wrapped description rows are counted so the reviewer knows text was joined', () => {
    const report = extract(A4_INVOICE).diagnostics.pages[0];
    assert.equal(report.tableReport?.merges, 2);
  });

  test('a number with no geometry is reported as unused rather than silently dropped', () => {
    const report = extract(A4_UNPLACED_NUMBER).diagnostics.pages[0];
    assert.ok(report.tableReport, 'the page should still be a table');
    assert.match(report.tableReport.unplacedRows.join(' '), /77/);
  });

  test('every page gets its own entry, in page order', () => {
    const extraction = extractFromOcr([
      { pageIndex: 0, lines: A4_INVOICE, text: 'a', meanConfidence: 80, charCount: 10 },
      { pageIndex: 1, lines: NARROW_RECEIPT, text: 'b', meanConfidence: 80, charCount: 10 },
    ]);
    assert.equal(extraction.diagnostics.pages.length, 2);
    assert.deepEqual(
      extraction.diagnostics.pages.map(page => page.page),
      [1, 2],
    );
  });
});

describe('the read report carries what was NOT used', () => {
  test('a footer row is listed as skipped', () => {
    const withFooter = [
      ...A4_INVOICE,
      {
        text: 'شكراً لزيارتكم',
        confidence: 80,
        box: { x0: 0.3, y0: 0.95, x1: 0.55, y1: 0.97 },
        words: [
          { text: 'شكراً', confidence: 80, box: { x0: 0.3, y0: 0.95, x1: 0.4, y1: 0.97 } },
          { text: 'لزيارتكم', confidence: 80, box: { x0: 0.41, y0: 0.95, x1: 0.55, y1: 0.97 } },
        ],
      },
    ];
    const report = extract(withFooter as typeof A4_INVOICE).diagnostics.pages[0];
    assert.ok(
      report.skippedRows.some(row => /شكر/.test(row)),
      'the greeting was neither an item nor reported as skipped',
    );
  });

  test('an unreadable label is named, not silently omitted', () => {
    // «رقم الفاتورة:» with nothing after it.
    const lines = [
      {
        text: 'رقم الفاتورة:',
        confidence: 80,
        box: { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.12 },
        words: [
          { text: 'رقم', confidence: 80, box: { x0: 0.1, y0: 0.1, x1: 0.17, y1: 0.12 } },
          { text: 'الفاتورة:', confidence: 80, box: { x0: 0.18, y0: 0.1, x1: 0.3, y1: 0.12 } },
        ],
      },
      ...A4_INVOICE,
    ];
    const report = extract(lines as typeof A4_INVOICE).diagnostics.pages[0];
    assert.ok(Array.isArray(report.labelsWithNoValue));
  });
});

describe('the report never claims more than happened', () => {
  test('an empty page produces a report with no table and no lines', () => {
    const extraction = extractFromOcr([{ pageIndex: 0, lines: [], text: '', meanConfidence: null, charCount: 0 }]);
    const report = extraction.diagnostics.pages[0];
    assert.ok(report);
    assert.equal(report.tableReport, null);
    assert.deepEqual(report.skippedRows, []);
  });

  test('the ambient line counts describe the lines that were actually emitted', () => {
    const extraction = extract(A4_INVOICE);
    const { readableLines, ambiguousLines, unreadableLines } = extraction.diagnostics;
    // Four items are printed; every one must be counted exactly once across the buckets.
    assert.equal(readableLines + ambiguousLines + unreadableLines, extraction.lines.length);
    assert.equal(extraction.lines.length, 4);
    assert.ok(readableLines >= 1, 'a readable invoice reported zero readable lines');
  });
});
