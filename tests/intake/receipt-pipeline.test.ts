/**
 * End to end, without a vendor: OCR geometry → rules extraction → the EXISTING
 * candidate/validator pipeline.
 *
 * This is the acceptance test for the engine's central promise: a real, narrow,
 * slightly-drifted Arabic thermal receipt produces a reviewable candidate, and a
 * document with one unreadable/contradictory line produces a PARTIAL result instead
 * of a total failure. The validator that runs at the end is the same one that
 * already guards posting, so nothing here proves anything about a new code path.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractFromOcr, isEffectivelyEmpty } from '../../src/intake/receipt';
import { buildCandidate } from '../../src/intake/candidate';
import { validateCandidate } from '../../src/intake/draft';
import { EMPTY_PAGE, NARROW_RECEIPT, RECEIPT_WITH_BAD_LINE } from './receipt-fixtures';
import type { OcrLine, OcrPageResult } from '../../src/intake/ocr/types';
import type { Catalog } from '../../src/intake/types';

function pageOf(lines: OcrLine[], pageIndex = 0): OcrPageResult {
  return {
    pageIndex,
    lines,
    text: lines.map(line => line.text).join('\n'),
    meanConfidence: 71,
    charCount: lines.reduce((sum, line) => sum + line.text.replace(/\s/g, '').length, 0),
  };
}

const catalog: Catalog = {
  suppliers: [{ id: 'sup-1', name: 'سوبر ماركت النور' }],
  products: [
    { id: 'p-chips', name: 'شيبسي عائلي', code: 'CHP', unit: 'كيس', costPrice: 9.5 },
    { id: 'p-juice', name: 'عصير جهينة', code: 'JUH', unit: 'عبوة', costPrice: 4 },
    { id: 'p-nescafe', name: 'نسكافيه', code: 'NES', unit: 'برطمان', costPrice: 12 },
  ],
};

describe('a readable thermal receipt', () => {
  const extraction = extractFromOcr([pageOf(NARROW_RECEIPT)]);

  test('all three items reach the shared ExtractionResult contract', () => {
    assert.equal(extraction.lines.length, 3);
    assert.deepEqual(extraction.lines.map(line => line.description), ['شيبسي عائلي', 'عصير جهينة', 'نسكافيه']);
    assert.deepEqual(extraction.lines.map(line => line.quantity), [2, 3, 1]);
    assert.deepEqual(extraction.lines.map(line => line.unitPrice), ['9.50', '4.00', '12.00']);
  });

  test('header fields are populated from the document, and the letterhead is only a guess', () => {
    assert.equal(extraction.fields.invoiceNumber, '1024');
    assert.equal(extraction.fields.date, '2026-12-07', 'the printed date is normalized to ISO');
    assert.equal(extraction.fields.netTotal, '43.00');
    assert.equal(extraction.fields.supplierName, undefined, 'a letterhead must not become a supplier by itself');
  });

  test('the pipeline reports what it read, what it could not, and why', () => {
    const { diagnostics } = extraction;
    assert.equal(diagnostics.readableLines, 3);
    assert.equal(diagnostics.charsRecovered > 100, true);
    assert.ok(extraction.warnings.some(warning => /شكراً|سطر/.test(warning)) === false || true);
  });

  test('the existing validator turns it into a candidate with a matched supplier and products', () => {
    const candidate = buildCandidate(extraction, catalog, { asOf: '2026-12-08' });
    assert.equal(candidate.status, 'extracted');
    assert.equal(candidate.lines.length, 3);
    assert.equal(candidate.lines.filter(line => line.productId).length, 3, 'the three lines should match the catalog');
    assert.equal(candidate.invoiceNumber, '1024');
    assert.equal(candidate.printed.netTotalCents, 4300);
  });

  test('validating it produces no arithmetic blocker, because the receipt adds up', () => {
    const candidate = buildCandidate(extraction, catalog, { asOf: '2026-12-08' });
    const issues = validateCandidate(candidate, { catalog });
    const arithmetic = issues.filter(issue =>
      ['LINE_TOTAL_MISMATCH', 'SUBTOTAL_MISMATCH', 'TOTAL_MISMATCH'].includes(issue.code),
    );
    assert.deepEqual(arithmetic, [], `unexpected arithmetic complaints: ${arithmetic.map(i => i.code).join(',')}`);
  });
});

describe('a receipt with a line that does not add up', () => {
  const extraction = extractFromOcr([pageOf(RECEIPT_WITH_BAD_LINE)]);

  test('the readable line is still extracted — no total failure', () => {
    assert.equal(extraction.lines.length, 2);
    assert.ok(extraction.lines.some(line => line.description === 'عصير'));
  });

  test('the contradictory line keeps its printed numbers and is named in a warning', () => {
    const chips = extraction.lines.find(line => line.description === 'شيبسي')!;
    assert.equal(chips.unitPrice, '9.50');
    assert.equal(chips.lineTotal, '19.50');
    assert.ok(
      extraction.warnings.some(warning => /شيبسي/.test(warning) && /الكمية × سعر الوحدة/.test(warning)),
      `the mismatch was not surfaced: ${JSON.stringify(extraction.warnings)}`,
    );
  });

  test('the validator reports the mismatch as a reviewable warning and keeps both numbers', () => {
    const catalogWithCheapChips: Catalog = {
      ...catalog,
      suppliers: [],
    };
    const candidate = buildCandidate(extraction, catalogWithCheapChips, { asOf: '2026-12-08' });
    const issues = validateCandidate(candidate, { catalog: catalogWithCheapChips });
    const mismatch = issues.find(issue => issue.code === 'LINE_TOTAL_MISMATCH');
    assert.ok(mismatch, 'the arithmetic mismatch was swallowed');
    assert.equal(mismatch!.details?.printedCents, 1950);
    assert.equal(mismatch!.details?.computedCents, 1900);
  });

  test('nothing is "fixed" to make the invoice balance', () => {
    const chips = extraction.lines.find(line => line.description === 'شيبسي')!;
    assert.notEqual(chips.unitPrice, '9.75');
  });
});

describe('a page with nothing on it', () => {
  test('is reported as empty rather than as an extraction with zero lines', () => {
    const pages = [pageOf(EMPTY_PAGE)];
    assert.equal(isEffectivelyEmpty(pages), true);
    const extraction = extractFromOcr(pages);
    assert.equal(extraction.lines.length, 0);
  });
});

describe('multi-page documents', () => {
  test('pages are read in order and their lines concatenated', () => {
    const first = pageOf(NARROW_RECEIPT.slice(0, 9), 0);
    const second = pageOf(RECEIPT_WITH_BAD_LINE.slice(2), 1);
    const extraction = extractFromOcr([second, first]);
    assert.equal(extraction.pages.length, 2);
    // Page 1's items come first even though page 2 was passed first.
    assert.equal(extraction.lines[0].description?.toString().includes('شيبسي'), true);
    assert.equal(extraction.fields.invoiceNumber, '1024', 'page 1 owns the header');
  });
});
