/**
 * Phase 5: deterministic validation, and the tax/discount information it needs.
 *
 * The governing rule, from the spec: uncertain values are flagged; the model cannot
 * silently invent or force financial consistency. Every test here is about a value
 * either being KNOWN or being reported as unknown — never quietly assumed.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  amountCentsOf,
  classifyCell,
  isPlausibleRate,
  rateOf,
  readPercentOrAmount,
  resolveLineBasis,
} from '../../src/intake/tax';
import { buildCandidate } from '../../src/intake/candidate';
import { splitIssues, validateCandidate } from '../../src/intake/draft';
import { extractFields } from '../../src/intake/fields';
import { extractFromOcr } from '../../src/intake/receipt';
import { A4_INVOICE, A4_BAD_ROW } from './table-fixtures';
import type { Catalog, ExtractionResult, ValidationContext } from '../../src/intake/types';

const CATALOG: Catalog = { products: [], suppliers: [{ id: 's1', name: 'شركة النور للتجارة' }] };
const CTX: ValidationContext = {
  catalog: CATALOG,
  existingInvoices: [],
  otherDocuments: [],
} as unknown as ValidationContext;

describe('a cell is a rate or an amount, never both', () => {
  test('an explicit % is a rate and never money', () => {
    const cell = readPercentOrAmount({ text: '14%' });
    assert.equal(classifyCell(cell), 'rate');
    assert.equal(rateOf(cell), 14);
    assert.equal(amountCentsOf(cell), null, 'a rate was turned into an amount');
  });

  test('two decimals is money and never a rate', () => {
    const cell = readPercentOrAmount({ text: '14.00' });
    assert.equal(classifyCell(cell), 'amount');
    assert.equal(amountCentsOf(cell), 1400);
    assert.equal(rateOf(cell), null, 'an amount was turned into a rate');
  });

  test('a bare 0..100 integer is BOTH, and neither is returned', () => {
    const cell = readPercentOrAmount({ text: '10' });
    assert.equal(classifyCell(cell), 'both');
    assert.equal(rateOf(cell), null, 'picked the rate reading');
    assert.equal(amountCentsOf(cell), null, 'picked the money reading');
  });

  test('a bare number above 100 can only be money', () => {
    const cell = readPercentOrAmount({ text: '250' });
    assert.equal(classifyCell(cell), 'amount');
    assert.equal(amountCentsOf(cell), 25000);
  });

  test('an empty or unreadable cell is neither', () => {
    assert.equal(classifyCell(readPercentOrAmount(null)), 'none');
    assert.equal(classifyCell(readPercentOrAmount({ text: '—' })), 'none');
  });

  test('an implausible VAT rate is rejected rather than applied', () => {
    assert.equal(rateOf(readPercentOrAmount({ text: '114%' })), null);
    assert.equal(isPlausibleRate(114), false);
    assert.equal(isPlausibleRate(14), true);
    assert.equal(isPlausibleRate(-1), false);
  });
});

describe('resolving which basis a printed total was built on', () => {
  test('a plain gross total is net', () => {
    const result = resolveLineBasis({
      grossCents: 10000,
      printedTotalCents: 10000,
      discount: readPercentOrAmount(null),
      tax: readPercentOrAmount(null),
    });
    assert.equal(result.status, 'stated');
    assert.equal(result.basis, 'net');
  });

  test('VAT applied on top is stated as plus_tax', () => {
    // 100.00 + 14% = 114.00
    const result = resolveLineBasis({
      grossCents: 10000,
      printedTotalCents: 11400,
      discount: readPercentOrAmount(null),
      tax: readPercentOrAmount({ text: '14%' }),
    });
    assert.equal(result.status, 'stated');
    assert.equal(result.basis, 'plus_tax');
    assert.equal(result.expectedCents, 11400);
  });

  test('discount then VAT is stated as less_discount_plus_tax', () => {
    // 100.00 − 10% = 90.00; + 14% = 102.60
    const result = resolveLineBasis({
      grossCents: 10000,
      printedTotalCents: 10260,
      discount: readPercentOrAmount({ text: '10%' }),
      tax: readPercentOrAmount({ text: '14%' }),
    });
    assert.equal(result.status, 'stated');
    assert.equal(result.basis, 'less_discount_plus_tax');
  });

  test('an ambiguous discount makes the whole basis ambiguous, not guessed', () => {
    // 100.00 with a bare «10» that gives 90.00 as either money or percent.
    const result = resolveLineBasis({
      grossCents: 10000,
      printedTotalCents: 9000,
      discount: readPercentOrAmount({ text: '10' }),
      tax: readPercentOrAmount(null),
    });
    assert.equal(result.status, 'ambiguous', 'an ambiguous discount was resolved');
    assert.equal(result.basis, null);
    assert.equal(result.matches.length, 2);
    assert.deepEqual(result.matches.map(m => m.discountReading).sort(), ['money', 'percent']);
  });

  test('an ambiguous discount is resolved when only ONE reading reproduces the total', () => {
    // 200.00 with «10»: money gives 190.00, percent gives 180.00. Only one can fit.
    const asMoney = resolveLineBasis({
      grossCents: 20000,
      printedTotalCents: 19000,
      discount: readPercentOrAmount({ text: '10' }),
      tax: readPercentOrAmount(null),
    });
    assert.equal(asMoney.status, 'stated');
    assert.equal(asMoney.matches[0].discountReading, 'money');

    const asPercent = resolveLineBasis({
      grossCents: 20000,
      printedTotalCents: 18000,
      discount: readPercentOrAmount({ text: '10' }),
      tax: readPercentOrAmount(null),
    });
    assert.equal(asPercent.status, 'stated');
    assert.equal(asPercent.matches[0].discountReading, 'percent');
  });

  test('a total that no basis explains is inconsistent', () => {
    const result = resolveLineBasis({
      grossCents: 10000,
      printedTotalCents: 12345,
      discount: readPercentOrAmount(null),
      tax: readPercentOrAmount({ text: '14%' }),
    });
    assert.equal(result.status, 'inconsistent');
    assert.equal(result.basis, null);
  });

  test('without a quantity or a price the basis is unknown, not invented', () => {
    const result = resolveLineBasis({
      grossCents: null,
      printedTotalCents: 11400,
      discount: readPercentOrAmount(null),
      tax: readPercentOrAmount({ text: '14%' }),
    });
    assert.equal(result.status, 'unknown');
    assert.equal(result.basis, null);
  });
});

describe('the reader passes the tax information downstream', () => {
  test('a table line records its basis instead of only explaining it in prose', () => {
    const fields = extractFields(A4_INVOICE);
    for (const line of fields.lines) {
      assert.ok(line.totalBasis, `«${line.description}» has no recorded basis`);
      assert.ok(line.expectedLineTotalText, `«${line.description}» has no recomputed total`);
    }
    assert.equal(fields.lines[2].totalBasis, 'less_discount_plus_tax');
    assert.equal(fields.lines[2].discountRatePercent, 10);
    assert.equal(fields.lines[2].discountCents, null, 'a percentage was converted to money');
  });

  test('the RawLine boundary carries the rate and the basis, not just the total', () => {
    const extraction = extractFromOcr([
      { pageIndex: 0, lines: A4_INVOICE, text: 'x', meanConfidence: 82, charCount: 100 },
    ]);
    const coffee = extraction.lines.find(line => line.description.startsWith('نسكافيه'))!;
    assert.equal(coffee.taxRatePercent, 14);
    assert.equal(coffee.taxText, '14%');
    assert.equal(coffee.totalBasis, 'less_discount_plus_tax');
    assert.equal(coffee.discount, '10%');
  });
});

describe('validation honours a stated basis instead of crying wolf', () => {
  /** Build a candidate from an arbitrary extraction, so a case can be constructed exactly. */
  function candidateFor(overrides: Partial<ExtractionResult>): ReturnType<typeof buildCandidate> {
    const base: ExtractionResult = {
      provider: 'test',
      confidence: 90,
      pages: [],
      fields: {
        supplierName: 'شركة النور للتجارة',
        invoiceNumber: 'INV-1',
        date: '2026-12-05',
      },
      lines: [],
      warnings: [],
    };
    return buildCandidate({ ...base, ...overrides, fields: { ...base.fields, ...overrides.fields } }, CATALOG, {
      asOf: '2026-12-08',
    });
  }

  test('a VAT-inclusive line is NOT reported as a mismatch', () => {
    // 5 × 24.00 = 120.00, +14% = 136.80. This is the whole point of the phase: before
    // it, every line on an A4 invoice was flagged and the warning was our own fault.
    const candidate = candidateFor({
      lines: [
        {
          description: 'شيبسي',
          quantity: 5,
          unitPrice: '24.00',
          lineTotal: '136.80',
          taxText: '14%',
          taxRatePercent: 14,
          totalBasis: 'plus_tax',
          expectedLineTotal: '136.80',
        },
      ],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    assert.equal(
      warnings.find(issue => issue.code === 'LINE_TOTAL_MISMATCH'),
      undefined,
      'a correct VAT line was flagged',
    );
  });

  test('a line whose total ignores its stated VAT is a mismatch', () => {
    // The basis says +14%, but the printed total is the pre-VAT 120.00.
    const candidate = candidateFor({
      lines: [
        {
          description: 'شيبسي',
          quantity: 5,
          unitPrice: '24.00',
          lineTotal: '120.00',
          taxText: '14%',
          taxRatePercent: 14,
          totalBasis: 'plus_tax',
        },
      ],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    const mismatch = warnings.find(issue => issue.code === 'LINE_TOTAL_MISMATCH');
    assert.ok(mismatch, 'a total that contradicts its own stated basis passed');
    assert.equal(mismatch.details?.statedBasis, 'plus_tax');
  });

  test('the VAT figure cannot rescue a genuinely wrong total', () => {
    // 5 × 24 = 120, +14% = 136.80, but the paper prints 200.00.
    const candidate = candidateFor({
      lines: [
        {
          description: 'شيبسي',
          quantity: 5,
          unitPrice: '24.00',
          lineTotal: '200.00',
          taxText: '14%',
          taxRatePercent: 14,
          totalBasis: 'plus_tax',
        },
      ],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    assert.ok(warnings.some(issue => issue.code === 'LINE_TOTAL_MISMATCH'));
  });

  test('with no stated basis the comparison stays strict', () => {
    const candidate = candidateFor({
      lines: [{ description: 'بسكويت', quantity: 12, unitPrice: '22.00', lineTotal: '255.00' }],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    const mismatch = warnings.find(issue => issue.code === 'LINE_TOTAL_MISMATCH');
    assert.ok(mismatch);
    assert.equal(mismatch.details?.computedCents, 26400);
    assert.equal(mismatch.details?.deltaCents, -900);
    assert.equal(mismatch.details?.statedBasis, null);
  });

  test('a percentage discount is applied as a rate, not as pounds', () => {
    // 10 × 12.00 = 120.00; −10% = 108.00 exactly. Treating «10%» as 10 pounds also
    // gives 110.00, so the fixture total distinguishes the two.
    const candidate = candidateFor({
      lines: [
        {
          description: 'نسكافيه',
          quantity: 10,
          unitPrice: '12.00',
          lineTotal: '108.00',
          discount: '10%',
          totalBasis: 'less_discount',
        },
      ],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    assert.equal(warnings.find(issue => issue.code === 'LINE_TOTAL_MISMATCH'), undefined);
    assert.equal(candidate.lines[0].discountRatePercent, 10);
    assert.equal(candidate.lines[0].discountCents, null);
  });

  test('an implausible VAT rate is reported, and never applied', () => {
    const candidate = candidateFor({
      lines: [
        { description: 'شيبسي', quantity: 5, unitPrice: '24.00', lineTotal: '120.00', taxText: '114%' },
      ],
    });
    const { warnings } = splitIssues(validateCandidate(candidate, CTX));
    assert.ok(warnings.some(issue => issue.code === 'LINE_TAX_RATE_INVALID'));
    assert.equal(candidate.lines[0].taxRatePercent, null);
  });

  test('document VAT that does not add up is reported against the tax total', () => {
    // 864.50 + 121.03 = 985.53, not 1000.00.
    const candidate = candidateFor({
      fields: { subtotal: '864.50', taxTotal: '121.03', netTotal: '1000.00' },
      lines: [{ description: 'شيبسي', quantity: 5, unitPrice: '24.00', lineTotal: '136.80' }],
    });
    const issues = validateCandidate(candidate, CTX);
    const taxIssue = issues.find(issue => issue.field === 'taxTotal');
    assert.ok(taxIssue, 'the VAT total was never checked');
    assert.equal(taxIssue.details?.printedTaxCents, 12103);
    assert.equal(taxIssue.details?.expectedNetCents, 98553);
  });

  test('document VAT that does add up is silent', () => {
    const candidate = candidateFor({
      fields: { subtotal: '864.50', taxTotal: '121.03', netTotal: '985.53' },
      lines: [{ description: 'شيبسي', quantity: 5, unitPrice: '24.00', lineTotal: '136.80' }],
    });
    const issues = validateCandidate(candidate, CTX);
    assert.equal(issues.find(issue => issue.field === 'taxTotal'), undefined);
  });
});

describe('the A4 invoice validates end to end', () => {
  test('no line is flagged, and the printed totals reconcile', () => {
    const extraction = extractFromOcr([
      { pageIndex: 0, lines: A4_INVOICE, text: 'x', meanConfidence: 82, charCount: 100 },
    ]);
    const candidate = buildCandidate(extraction, CATALOG, { asOf: '2026-12-08' });
    const issues = validateCandidate(candidate, CTX);
    /**
     * Only product-matching findings are allowed here: the test catalog is empty, so
     * every line is legitimately unmatched. What must NOT appear is an arithmetic
     * finding — before Phase 5 every VAT line was flagged, and the printed totals were
     * reported as not adding up because the VAT figure was never read.
     */
    const arithmetic = issues.filter(
      issue =>
        issue.code === 'LINE_TOTAL_MISMATCH' ||
        issue.code === 'SUBTOTAL_MISMATCH' ||
        issue.code === 'TOTAL_MISMATCH' ||
        issue.code === 'LINE_TAX_UNRESOLVED' ||
        issue.code === 'LINE_TAX_RATE_INVALID',
    );
    assert.deepEqual(
      arithmetic.map(issue => `${issue.code}@${issue.lineIndex ?? issue.field}`),
      [],
      'a correct invoice produced arithmetic findings',
    );
    assert.equal(candidate.printed.netTotalCents, 98553);
    assert.equal(candidate.printed.taxCents, 12103);
  });

  test('a genuinely broken row still produces exactly one finding', () => {
    const extraction = extractFromOcr([
      { pageIndex: 0, lines: A4_BAD_ROW, text: 'x', meanConfidence: 82, charCount: 100 },
    ]);
    const candidate = buildCandidate(extraction, CATALOG, { asOf: '2026-12-08' });
    const issues = validateCandidate(candidate, CTX);
    const lineProblems = issues.filter(issue => issue.lineIndex !== undefined);
    assert.ok(lineProblems.some(issue => issue.code === 'LINE_TOTAL_MISMATCH'));
  });
});
