/**
 * Deterministic normalization: digits, money, dates, Arabic text.
 *
 * Every case here is a real shape an Egyptian supplier invoice prints. The
 * premise being pinned: an unparseable value becomes `null` (a blocker the
 * reviewer sees), never `0` and never a silent truncation.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanText,
  invoiceNumberKey,
  isIsoDate,
  nameKey,
  normalizeArabic,
  normalizeBarcode,
  normalizeDigits,
  normalizeWords,
  parseAmountCents,
  parseDocumentDate,
  parseQuantity,
} from '../../src/intake/normalize';

describe('normalizeDigits', () => {
  test('Arabic-Indic digits become Latin', () => {
    assert.equal(normalizeDigits('١٢٣٤٥٦٧٨٩٠'), '1234567890');
  });
  test('Persian digits become Latin', () => {
    assert.equal(normalizeDigits('۱۲۳۴۵'), '12345');
  });
  test('mixed text keeps its letters', () => {
    assert.equal(normalizeDigits('فاتورة ١٢٣'), 'فاتورة 123');
  });
});

describe('normalizeArabic / nameKey', () => {
  test('alef forms unify', () => {
    assert.equal(normalizeArabic('أحمد'), normalizeArabic('احمد'));
    assert.equal(normalizeArabic('إيديتا'), normalizeArabic('ايديتا'));
  });
  test('ta marbuta and ya unify', () => {
    assert.equal(normalizeArabic('شركة'), normalizeArabic('شركه'));
    assert.equal(normalizeArabic('مصطفى'), normalizeArabic('مصطفي'));
  });
  test('tashkeel and tatweel are stripped', () => {
    assert.equal(normalizeArabic('مَحْمُود'), normalizeArabic('محمود'));
    assert.equal(nameKey('شـــيبسي'), nameKey('شيبسي'));
  });
  test('the definite article is dropped for matching', () => {
    assert.equal(nameKey('الشركة النور'), nameKey('شركة نور'));
  });
  test('punctuation does not change the key', () => {
    assert.equal(nameKey('شيبسي، كبير (٥٠ جرام)'), nameKey('شيبسي كبير ٥٠ جرام'));
  });
  test('different names stay different', () => {
    assert.notEqual(nameKey('شيبسي'), nameKey('شيتوس'));
  });
  test('normalizeWords returns no empty tokens', () => {
    assert.deepEqual(normalizeWords('  --  '), []);
    assert.ok(normalizeWords('كولا 330 مل').every(word => word.length > 0));
  });
});

describe('parseAmountCents — money never silently truncates', () => {
  const cases: Array<[string, number | null]> = [
    ['120.50', 12050],
    ['120,50', 12050],
    ['1,234.56', 123456],
    ['1.234,56', 123456],
    ['1,234', 123400],
    ['1000', 100000],
    ['١٢٠٫٥٠', 12050],
    ['١٢٠', 12000],
    ['120.5 ج.م', 12050],
    ['120.50 EGP', 12050],
    ['LE 120.50', 12050],
    ['(120.50)', -12050],
    ['-120.50', -12050],
    ['0', 0],
    ['', null],
    ['—', null],
    ['abc', null],
    ['12.5.3', null],
    // A 3-digit tail cannot be piasters (money has 2 decimals), so a single
    // separator with exactly 3 digits after it is a thousands grouping:
    // "12.345" is twelve thousand three hundred forty-five, not 12.345 EGP.
    ['12.345', 1234500],
    ['1,234', 123400],
    ['12.340', 1234000],
  ];

  for (const [input, expected] of cases) {
    test(`${JSON.stringify(input)} -> ${expected}`, () => {
      assert.equal(parseAmountCents(input).cents, expected);
    });
  }

  test('a grouping that is not 3-digit groups is rejected', () => {
    assert.equal(parseAmountCents('1,23,456').cents, null);
    assert.equal(parseAmountCents('1.2.3').cents, null);
  });

  test('a trailing separator with no digits is rejected', () => {
    assert.equal(parseAmountCents('12.').cents, null);
  });

  test('the Arabic thousands separator groups', () => {
    assert.equal(parseAmountCents('\u0665\u0660\u0660\u066C\u0660\u0660\u0660').cents, 50000000);
  });

  test('a thousands separator with a decimal comma reads as one number', () => {
    assert.equal(parseAmountCents('2.500,75').cents, 250075);
  });

  test('the sign is reported separately', () => {
    assert.equal(parseAmountCents('-15').negative, true);
    assert.equal(parseAmountCents('15').negative, false);
  });
});

describe('parseQuantity — integrality is explicit', () => {
  test('whole numbers become integers', () => {
    assert.deepEqual(parseQuantity('5'), { value: 5, nonIntegral: false, negative: false });
    assert.deepEqual(parseQuantity('٥'), { value: 5, nonIntegral: false, negative: false });
  });
  test('a fraction is reported as non-integral, not rounded', () => {
    const parsed = parseQuantity('2.5');
    assert.equal(parsed.value, null);
    assert.equal(parsed.nonIntegral, true);
  });
  test('unparseable is null and not flagged as non-integral', () => {
    const parsed = parseQuantity('كيس');
    assert.equal(parsed.value, null);
    assert.equal(parsed.nonIntegral, false);
  });
  test('negatives are kept and flagged', () => {
    assert.deepEqual(parseQuantity('-3'), { value: -3, nonIntegral: false, negative: true });
  });
});

describe('parseDocumentDate', () => {
  test('ISO passes through', () => {
    assert.equal(parseDocumentDate('2026-12-01'), '2026-12-01');
  });
  test('day-first is the Egyptian default', () => {
    assert.equal(parseDocumentDate('01/12/2026'), '2026-12-01');
    assert.equal(parseDocumentDate('1-12-2026'), '2026-12-01');
    assert.equal(parseDocumentDate('٠١/١٢/٢٠٢٦'), '2026-12-01');
  });
  test('an impossible day-first date falls back to month-first', () => {
    // 25/12 can only be day-first; 12/25 can only be month-first
    assert.equal(parseDocumentDate('12/25/2026'), '2026-12-25');
  });
  test('Arabic month names', () => {
    assert.equal(parseDocumentDate('1 ديسمبر 2026'), '2026-12-01');
    assert.equal(parseDocumentDate('15 نوفمبر 2026'), '2026-11-15');
  });
  test('English month names', () => {
    assert.equal(parseDocumentDate('1 Dec 2026'), '2026-12-01');
  });
  test('nonsense is null, never today', () => {
    assert.equal(parseDocumentDate('31/02/2026'), null);
    assert.equal(parseDocumentDate('not a date'), null);
    assert.equal(parseDocumentDate(''), null);
  });
  test('two-digit years are 20xx', () => {
    assert.equal(parseDocumentDate('01/12/26'), '2026-12-01');
  });
});

describe('isIsoDate', () => {
  test('valid', () => assert.equal(isIsoDate('2026-02-28'), true));
  test('invalid', () => assert.equal(isIsoDate('2026-02-30'), false));
  test('right shape, wrong type', () => assert.equal(isIsoDate(20260228 as unknown), false));
});

describe('barcode + invoice number keys', () => {
  test('a 13-digit EAN survives', () => {
    assert.equal(normalizeBarcode('6221031001234'), '6221031001234');
  });
  test('spaces and dashes are removed', () => {
    assert.equal(normalizeBarcode('622-1031 001234'), '6221031001234');
  });
  test('letters are not a barcode', () => {
    assert.equal(normalizeBarcode('ABC123'), null);
  });
  test('too short is not a barcode', () => {
    assert.equal(normalizeBarcode('123'), null);
  });
  test('invoice numbers compare case- and zero-insensitively', () => {
    assert.equal(invoiceNumberKey('inv-0007781'), invoiceNumberKey('INV 7781'));
    assert.equal(invoiceNumberKey('  7781 '), '7781');
  });
  test('different invoice numbers differ', () => {
    assert.notEqual(invoiceNumberKey('7781'), invoiceNumberKey('7782'));
  });
});

describe('cleanText', () => {
  test('collapses whitespace and bidi marks', () => {
    assert.equal(cleanText('  شركة\u200f   النور \n'), 'شركة النور');
  });
  test('empty becomes null', () => {
    assert.equal(cleanText('   '), null);
    assert.equal(cleanText(null), null);
  });
  test('is capped', () => {
    assert.equal(cleanText('x'.repeat(500), 10)?.length, 10);
  });
});
