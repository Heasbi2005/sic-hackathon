/**
 * tests/intake/vision-self-check.test.ts
 *
 * The prompt asks the model to verify its arithmetic. Models often claim they did
 * and are wrong — so the invariants are re-run deterministically here.
 *
 * The critical property: the checker DETECTS and NAMES an inconsistency, and never
 * repairs one. If 12 × 8.00 ≠ 86.00, we do not know whether the 12, the 8.00 or the
 * 86.00 was misread; choosing is inventing stock. A test asserts no value is
 * changed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkLineMath,
  selfCheckExtraction,
  findingsToWarnings,
} from '../../src/intake/extract/visionSelfCheck';

const lines = (...items: any[]) => items;

describe('per-line arithmetic', () => {
  test('a line that multiplies out is clean', () => {
    assert.equal(checkLineMath({ quantity: '12', unitPrice: '8.00', lineTotal: '96.00' }, 1), null);
  });

  test('rounding of a piastre or two is tolerated', () => {
    // 3 × 3.33 = 9.99, printed 10.00 — one piastre of line rounding.
    assert.equal(checkLineMath({ quantity: '3', unitPrice: '3.33', lineTotal: '10.00' }, 1), null);
    // Three digits after a single separator is read as thousands by the documented
    // rule, so "3.333" is not a price at all — not a rounding case.
    assert.equal(checkLineMath({ quantity: '3', unitPrice: '3.333', lineTotal: '10.00' }, 1)?.code, 'LINE_MATH_MISMATCH');
  });

  test('a real mismatch is reported with every number named', () => {
    const finding = checkLineMath({ quantity: '12', unitPrice: '8.00', lineTotal: '86.00' }, 3);
    assert.ok(finding);
    assert.equal(finding!.code, 'LINE_MATH_MISMATCH');
    assert.equal(finding!.line, 3);
    // The reviewer must be able to settle it from the message alone.
    assert.match(finding!.message, /96\.00/);
    assert.match(finding!.message, /86\.00/);
    assert.match(finding!.message, /12/);
  });

  test('a carton quantity explains the mismatch instead of just complaining', () => {
    // 12 cartons of 24 at 8.00/piece = 2304, which may be what the printed total says.
    const finding = checkLineMath(
      { quantity: '12', unitPrice: '8.00', lineTotal: '2304.00', piecesPerCarton: '24' },
      1,
    );
    assert.ok(finding);
    assert.match(finding!.message, /بالكراتين/);
    assert.match(finding!.message, /2304\.00/);
  });

  test('missing values are a gap, not a contradiction — no finding', () => {
    assert.equal(checkLineMath({ quantity: '12', unitPrice: null, lineTotal: null }, 1), null);
    assert.equal(checkLineMath({ quantity: null, unitPrice: '8.00', lineTotal: '96.00' }, 1), null);
  });

  test('a zero or absurd quantity is flagged', () => {
    const zero = checkLineMath({ quantity: '0', unitPrice: '8.00', lineTotal: '0.00' }, 1);
    assert.equal(zero!.code, 'LINE_QUANTITY_IMPLAUSIBLE');
    const huge = checkLineMath({ quantity: '999999', unitPrice: '1.00', lineTotal: '999999.00' }, 1);
    assert.equal(huge!.code, 'LINE_QUANTITY_IMPLAUSIBLE');
    assert.match(huge!.message, /راجع الفاصلة العشرية/);
  });

  test('a carton price is used when that is what printed', () => {
    assert.equal(checkLineMath({ quantity: '5', cartonPrice: '96.00', lineTotal: '480.00' }, 1), null);
  });
});

describe('document-level reconciliation', () => {
  test('lines that sum to the printed total are clean', () => {
    const result = selfCheckExtraction({
      lines: lines(
        { quantity: '12', unitPrice: '8.00', lineTotal: '96.00' },
        { quantity: '5', unitPrice: '3.50', lineTotal: '17.50' },
      ),
      fields: { netTotal: '113.50' },
    });
    assert.equal(result.arithmeticHolds, true);
    assert.equal(result.findings.length, 0);
  });

  test('a missing line shows up as a total mismatch', () => {
    const result = selfCheckExtraction({
      lines: lines(
        { quantity: '12', unitPrice: '8.00', lineTotal: '96.00' },
        { quantity: '5', unitPrice: '3.50', lineTotal: '17.50' },
      ),
      // The paper says 130.00, so something between the lines was not read.
      fields: { netTotal: '130.00' },
    });
    assert.equal(result.arithmeticHolds, false);
    assert.ok(result.findings.some(finding => finding.code === 'LINES_SUM_MISMATCH'));
    assert.equal(result.totalDeltaCents, -1650);
  });

  test('a discount applied to the printed net is accepted, not accused', () => {
    const result = selfCheckExtraction({
      lines: lines({ quantity: '2', unitPrice: '50.00', lineTotal: '100.00' }),
      fields: { subtotal: '100.00', discountTotal: '10.00', netTotal: '90.00' },
    });
    assert.ok(!result.findings.some(finding => finding.code === 'LINES_SUM_MISMATCH'));
  });

  test('inconsistent subtotal/discount/net are caught', () => {
    const result = selfCheckExtraction({
      lines: lines({ quantity: '1', unitPrice: '100.00', lineTotal: '100.00' }),
      fields: { subtotal: '100.00', discountTotal: '10.00', netTotal: '95.00' },
    });
    assert.ok(result.findings.some(finding => finding.code === 'TOTALS_INCONSISTENT'));
  });

  test('a document read in the wrong currency is flagged once', () => {
    const result = selfCheckExtraction(
      { lines: lines({ quantity: '1', unitPrice: '10.00', lineTotal: '10.00' }), fields: { currency: 'SAR', netTotal: '10.00' } },
      { expectedCurrency: 'EGP' },
    );
    const currencyFinding = result.findings.find(finding => /SAR/.test(finding.message));
    assert.ok(currencyFinding, 'a wrong-currency read went unnoticed');
  });

  test('the same currency is not flagged', () => {
    const result = selfCheckExtraction(
      { lines: lines({ quantity: '1', unitPrice: '10.00', lineTotal: '10.00' }), fields: { currency: 'egp', netTotal: '10.00' } },
      { expectedCurrency: 'EGP' },
    );
    assert.equal(result.findings.length, 0);
  });

  test('no lines at all is a blocker, not a silent empty invoice', () => {
    const result = selfCheckExtraction({ lines: [], fields: {} });
    assert.equal(result.findings[0].code, 'NO_LINES');
    assert.equal(result.findings[0].severity, 'blocker');
    assert.equal(result.arithmeticHolds, false);
  });

  test('several bad lines are each reported by number', () => {
    const result = selfCheckExtraction({
      lines: lines(
        { quantity: '12', unitPrice: '8.00', lineTotal: '86.00' },
        { quantity: '5', unitPrice: '3.50', lineTotal: '17.50' },
        { quantity: '4', unitPrice: '5.00', lineTotal: '25.00' },
      ),
      fields: {},
    });
    assert.deepEqual(result.inconsistentLines, [1, 3]);
    assert.equal(result.arithmeticHolds, false);
  });

  test('a line with a quantity but no total is surfaced as a gap', () => {
    const result = selfCheckExtraction({
      lines: lines({ quantity: '7', unitPrice: null, lineTotal: null }),
      fields: {},
    });
    assert.ok(result.findings.some(finding => finding.code === 'LINE_TOTAL_MISSING'));
  });
});

describe('the checker never repairs data', () => {
  test('it mutates nothing', () => {
    const extraction = {
      lines: [{ quantity: '12', unitPrice: '8.00', lineTotal: '86.00' }],
      fields: { netTotal: '86.00' },
    };
    const before = JSON.stringify(extraction);
    selfCheckExtraction(extraction);
    assert.equal(JSON.stringify(extraction), before, 'the checker changed the extraction');
  });

  test('finding messages carry the values so a human can decide', () => {
    const result = selfCheckExtraction({
      lines: [{ quantity: '12', unitPrice: '8.00', lineTotal: '86.00' }],
      fields: {},
    });
    const finding = result.findings.find(item => item.code === 'LINE_MATH_MISMATCH')!;
    assert.equal(finding.details?.expectedCents, 9600);
    assert.equal(finding.details?.printedCents, 8600);
  });
});

describe('findings become review warnings', () => {
  test('a leading sentence tells the reviewer to check numbers', () => {
    const result = selfCheckExtraction({
      lines: [{ quantity: '12', unitPrice: '8.00', lineTotal: '86.00' }],
      fields: {},
    });
    const warnings = findingsToWarnings(result);
    assert.match(warnings[0], /تعذّر التحقق من حساب الفاتورة/);
    assert.ok(warnings.length >= 2);
  });

  test('a clean document produces no warnings at all', () => {
    const result = selfCheckExtraction({
      lines: [{ quantity: '2', unitPrice: '10.00', lineTotal: '20.00' }],
      fields: { netTotal: '20.00' },
    });
    assert.deepEqual(findingsToWarnings(result), []);
  });

  test('many findings are summarised, not dumped', () => {
    const many = Array.from({ length: 12 }, () => ({ quantity: '2', unitPrice: '5.00', lineTotal: '99.00' }));
    const warnings = findingsToWarnings(selfCheckExtraction({ lines: many, fields: {} }), 6);
    assert.ok(warnings.length <= 8, `too many warnings reached the screen: ${warnings.length}`);
    assert.ok(warnings.some(warning => /ملاحظات أخرى/.test(warning)));
  });
});
