/**
 * Candidate + validation + draft.
 *
 * These tests pin the four promises that matter to the business:
 *   1. a missing value stays missing and is reported (never 0),
 *   2. an ambiguous line blocks the draft instead of guessing,
 *   3. the draft's money comes from integer cents and the repo's own invoice
 *      helpers, and the printed total is only ever compared,
 *   4. the computed total is INDEPENDENT of the printed total, so a misread
 *      total cannot change what will be posted.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildCandidate, documentKey, normalizeLine } from '../../src/intake/candidate';
import { buildDraft, reviewCandidate, splitIssues, validateCandidate } from '../../src/intake/draft';
import { mergeExtractions } from '../../src/intake/extract/text';
import type { Catalog, ExtractionResult } from '../../src/intake/types';
import { CATALOG, CLEAN_PAGES, PAGE_ONE, PAGE_TWO, PRODUCTS, SUPPLIERS } from './fixtures';

const AS_OF = '2026-12-08';
const ctx = { catalog: CATALOG };

const codes = (issues: Array<{ code: string }>) => issues.map(issue => issue.code);

describe('buildCandidate — normalization', () => {
  test('cartons are converted to pieces using the printed pack size', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.lines[0].cartons, 5);
    assert.equal(candidate.lines[0].piecesPerCarton, 24);
    assert.equal(candidate.lines[0].quantityPieces, 120);
  });

  test('a carton price becomes a per-piece price', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    // the fixture prints cartons at 5.50/piece for line 1, so the piece price is
    // read directly; line 2 prints 102.00 per carton of 24
    assert.equal(candidate.lines[0].unitPriceCents, 550);
  });

  test('a two-page invoice merges in page order', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.lines.length, 4);
    assert.deepEqual(candidate.lines.map(line => line.index), [1, 2, 3, 4]);
    assert.deepEqual(candidate.lines.map(line => line.sourcePage), [1, 1, 2, 2]);
  });

  test('header fields come from the first page that has them', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.supplierName, 'شركة النور للتوزيع');
    assert.equal(candidate.invoiceNumber, 'INV-7781');
    assert.equal(candidate.date, '2026-12-01');
  });

  test('the printed totals are kept as cents, untouched', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.printed.subtotalCents, 156600);
    assert.equal(candidate.printed.netTotalCents, 151800);
  });

  test('an empty extraction is marked unreadable, not "empty but fine"', () => {
    const empty: ExtractionResult = { provider: 'none', confidence: null, pages: [], fields: {}, lines: [], warnings: [] };
    const candidate = buildCandidate(empty, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.status, 'unreadable');
  });

  test('an unparseable date stays null (never today)', () => {
    const extraction: ExtractionResult = {
      ...CLEAN_PAGES,
      fields: { ...CLEAN_PAGES.fields, date: '٣١/٠٢/٢٠٢٦' },
    };
    const candidate = buildCandidate(extraction, CATALOG, { asOf: AS_OF });
    assert.equal(candidate.date, null);
  });
});

describe('normalizeLine — a missing number is null, never 0', () => {
  test('no quantity → null pieces', () => {
    const line = normalizeLine({ description: 'شيتوس جبنة' }, 1, CATALOG);
    assert.equal(line.quantityPieces, null);
  });

  test('no price → null cents', () => {
    const line = normalizeLine({ description: 'شيتوس جبنة', quantity: '3' }, 1, CATALOG);
    assert.equal(line.unitPriceCents, null);
    assert.equal(line.cartonPriceCents, null);
  });

  test('cartons without a pack size cannot become pieces', () => {
    const catalog: Catalog = {
      products: [{ id: 'X', name: 'منتج بلا كرتونة' }],
      suppliers: SUPPLIERS,
    };
    const line = normalizeLine(
      { description: 'منتج بلا كرتونة', quantity: '5', quantityMode: 'cartons' },
      1,
      catalog,
    );
    assert.equal(line.piecesPerCarton, null);
    assert.equal(line.quantityPieces, null);
  });

  test('a fractional quantity is not rounded', () => {
    const line = normalizeLine({ description: 'شيتوس جبنة', quantity: '2.5' }, 1, CATALOG);
    assert.equal(line.quantityPieces, null);
  });
});

describe('validateCandidate — codes', () => {
  test('a fully consistent document has no blockers and no total warnings', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, ctx);
    assert.deepEqual(splitIssues(issues).blockers.map(i => i.code), []);
    assert.deepEqual(codes(issues), []);
  });

  test('two identical names produce one blocker per ambiguous line', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    const { blockers } = splitIssues(validateCandidate(candidate, ctx));
    const ambiguous = blockers.filter(issue => issue.code === 'LINE_PRODUCT_AMBIGUOUS');
    assert.equal(ambiguous.length, 2);
    assert.deepEqual(ambiguous.map(i => i.lineIndex), [1, 4]);
  });

  test('a wrong printed line total is a warning, not a blocker', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    const { warnings } = splitIssues(validateCandidate(candidate, ctx));
    const mismatch = warnings.find(issue => issue.code === 'LINE_TOTAL_MISMATCH');
    assert.ok(mismatch);
    assert.equal(mismatch.lineIndex, 4);
    assert.equal(mismatch.details?.printedCents, 25500);
    assert.equal(mismatch.details?.computedCents, 26400);
    assert.equal(mismatch.details?.deltaCents, -900);
  });

  test('a missing supplier is a blocker with the Arabic message', () => {
    const candidate = buildCandidate({ ...CLEAN_PAGES, fields: {} }, CATALOG, { asOf: AS_OF });
    const { blockers } = splitIssues(validateCandidate(candidate, ctx));
    const issue = blockers.find(entry => entry.code === 'MISSING_SUPPLIER');
    assert.ok(issue);
    assert.match(issue.message, /اسم المورد/);
  });

  test('an unregistered supplier is a blocker', () => {
    const candidate = buildCandidate(
      { ...CLEAN_PAGES, fields: { ...CLEAN_PAGES.fields, supplierName: 'مصنع الفجر للبلاستيك' } },
      CATALOG,
      { asOf: AS_OF },
    );
    assert.ok(codes(validateCandidate(candidate, ctx)).includes('SUPPLIER_UNKNOWN'));
  });

  test('a duplicate invoice number for the same supplier blocks', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, {
      ...ctx,
      existingInvoices: [
        { id: 'PINV-1', invoiceNumber: 'INV 9001', supplierName: 'شركة النور للتوزيع', supplierId: 'SUP-01' },
      ],
    });
    const duplicate = issues.find(issue => issue.code === 'DUPLICATE_INVOICE_NUMBER');
    assert.ok(duplicate, 'expected DUPLICATE_INVOICE_NUMBER');
    assert.equal(duplicate.details?.existingInvoiceId, 'PINV-1');
  });

  test('the same number for a DIFFERENT supplier does not block', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, {
      ...ctx,
      existingInvoices: [
        { id: 'PINV-2', invoiceNumber: 'INV-9001', supplierName: 'شركة الدلتا للتجارة', supplierId: 'SUP-03' },
      ],
    });
    assert.equal(codes(issues).includes('DUPLICATE_INVOICE_NUMBER'), false);
  });

  test('re-uploading the same file bytes blocks', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, {
      ...ctx,
      sourceHash: 'abc123',
      knownSourceHashes: ['abc123'],
    });
    assert.ok(codes(issues).includes('DUPLICATE_DOCUMENT'));
  });

  test('a second intake document for the same business invoice blocks', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, {
      ...ctx,
      otherDocuments: [
        { id: 'DOC-1', status: 'needs_review', supplierName: 'شركة النور للتوزيع', invoiceNumber: 'inv 9001' },
      ],
    });
    assert.ok(codes(issues).includes('DUPLICATE_INVOICE_NUMBER'));
  });

  test('a rejected other document does not block', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const issues = validateCandidate(candidate, {
      ...ctx,
      otherDocuments: [
        { id: 'DOC-1', status: 'rejected', supplierName: 'شركة النور للتوزيع', invoiceNumber: 'INV-9001' },
      ],
    });
    assert.equal(codes(issues).includes('DUPLICATE_INVOICE_NUMBER'), false);
  });

  test('a negative amount blocks', () => {
    const candidate = buildCandidate(
      {
        ...CLEAN_PAGES,
        lines: [{ ...CLEAN_PAGES.lines[0], quantity: '-3' }],
      },
      CATALOG,
      { asOf: AS_OF },
    );
    assert.ok(codes(validateCandidate(candidate, ctx)).includes('NEGATIVE_AMOUNT'));
  });

  test('an expiry before the invoice date warns', () => {
    const candidate = buildCandidate(
      {
        ...CLEAN_PAGES,
        lines: [{ ...CLEAN_PAGES.lines[0], expiryDate: '2026-01-01' }],
      },
      CATALOG,
      { asOf: AS_OF },
    );
    const issue = validateCandidate(candidate, ctx).find(entry => entry.code === 'EXPIRY_BEFORE_INVOICE');
    assert.ok(issue);
    assert.equal(issue.severity, 'warning');
  });

  test('an unparseable document blocks with SOURCE_UNREADABLE', () => {
    const candidate = buildCandidate(
      { provider: 'none', confidence: null, pages: [], fields: {}, lines: [], warnings: [] },
      CATALOG,
      { asOf: AS_OF },
    );
    assert.ok(codes(validateCandidate(candidate, ctx)).includes('SOURCE_UNREADABLE'));
  });
});

describe('buildDraft — the only postable shape', () => {
  test('no draft while a blocker remains', () => {
    const merged = mergeExtractions([PAGE_ONE, PAGE_TWO]);
    const candidate = buildCandidate(merged, CATALOG, { asOf: AS_OF });
    const result = buildDraft(candidate, ctx, { asOf: AS_OF });
    assert.equal(result.draft, null);
  });

  test('a clean document produces a draft with integer-cent-derived money', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const { draft } = buildDraft(candidate, ctx, { asOf: AS_OF });
    assert.ok(draft);
    assert.equal(draft.items.length, 2);
    assert.equal(draft.items[0].pieces, 120);
    assert.equal(draft.items[0].unitCost, 5.5);
    assert.equal(draft.items[1].unitCost, 4.25);
    assert.equal(draft.totals.totalGross, 966);
    assert.equal(draft.totals.netTotal, 966);
    assert.equal(draft.totals.totalPieces, 192);
    assert.equal(draft.supplierId, 'SUP-01');
    assert.equal(draft.invoiceNumber, 'INV-9001');
  });

  test('the printed total cannot change the computed total', () => {
    const base = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const tampered = buildCandidate(
      { ...CLEAN_PAGES, fields: { ...CLEAN_PAGES.fields, netTotal: '1.00', subtotal: '1.00' } },
      CATALOG,
      { asOf: AS_OF },
    );
    const original = buildDraft(base, ctx, { asOf: AS_OF }).draft!;
    const result = buildDraft(tampered, ctx, { asOf: AS_OF });
    assert.ok(result.draft);
    // Same money, different comparison — and the difference is reported.
    assert.equal(result.draft!.totals.netTotal, original.totals.netTotal);
    assert.equal(result.draft!.comparison.netTotalDeltaCents, 100 - 96600);
    // subtotal and netTotal agree with each other (100 = 100 - no discount), so
    // the single inconsistency is reported once, on the subtotal.
    assert.ok(result.issues.some(issue => issue.code === 'SUBTOTAL_MISMATCH'));
    assert.equal(result.issues.filter(issue => issue.code === 'TOTAL_MISMATCH').length, 0);
  });

  test('a printed net that disagrees with subtotal - discount warns TOTAL_MISMATCH', () => {
    const candidate = buildCandidate(
      { ...CLEAN_PAGES, fields: { ...CLEAN_PAGES.fields, subtotal: '966.00', discountTotal: '0.00', netTotal: '900.00' } },
      CATALOG,
      { asOf: AS_OF },
    );
    const { issues, draft } = buildDraft(candidate, ctx, { asOf: AS_OF });
    const mismatch = issues.find(issue => issue.code === 'TOTAL_MISMATCH');
    assert.ok(mismatch, 'expected TOTAL_MISMATCH');
    assert.equal(mismatch.details?.deltaCents, -6600);
    // the draft still uses the computed money
    assert.equal(draft!.totals.netTotal, 966);
    assert.equal(draft!.comparison.printedNetTotalCents, 90000);
  });

  test('when the document prints no totals, comparison is null (not zero)', () => {
    const candidate = buildCandidate({ ...CLEAN_PAGES, fields: { supplierName: CLEAN_PAGES.fields.supplierName, invoiceNumber: 'X1' } }, CATALOG, { asOf: AS_OF });
    const { draft } = buildDraft(candidate, ctx, { asOf: AS_OF });
    assert.ok(draft);
    assert.equal(draft.comparison.printedSubtotalCents, null);
    assert.equal(draft.comparison.subtotalDeltaCents, null);
  });

  test('the draft date falls back to asOf only when the document had none', () => {
    const candidate = buildCandidate(
      { ...CLEAN_PAGES, fields: { ...CLEAN_PAGES.fields, date: null } },
      CATALOG,
      { asOf: AS_OF },
    );
    const { draft, issues } = buildDraft(candidate, ctx, { asOf: AS_OF });
    assert.ok(draft);
    assert.equal(draft!.date, AS_OF);
    assert.ok(issues.some(issue => issue.code === 'MISSING_DATE'));
  });

  test('every draft line carries a real product id', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const { draft } = buildDraft(candidate, ctx, { asOf: AS_OF });
    for (const item of draft!.items) {
      assert.ok(PRODUCTS.some(product => product.id === item.productId));
    }
  });
});

describe('reviewCandidate', () => {
  test('returns blockers, warnings and a draft when possible', () => {
    const candidate = buildCandidate(CLEAN_PAGES, CATALOG, { asOf: AS_OF });
    const review = reviewCandidate(candidate, ctx, { asOf: AS_OF });
    assert.equal(review.blockers.length, 0);
    assert.equal(review.warnings.length, 0);
    assert.ok(review.draft);
    assert.equal(review.issues.length, 0);
  });

  test('no draft when blocked', () => {
    const candidate = buildCandidate({ ...CLEAN_PAGES, fields: {} }, CATALOG, { asOf: AS_OF });
    const review = reviewCandidate(candidate, ctx, { asOf: AS_OF });
    assert.ok(review.blockers.length > 0);
    assert.equal(review.draft, null);
  });
});

describe('documentKey', () => {
  test('normalizes supplier and invoice number', () => {
    assert.equal(
      documentKey('شركة النور للتوزيع', 'inv-0007781'),
      documentKey('  شركة النور للتوزيع ', 'INV 7781'),
    );
  });
  test('different numbers differ', () => {
    assert.notEqual(documentKey('a', '1'), documentKey('a', '2'));
  });
});
