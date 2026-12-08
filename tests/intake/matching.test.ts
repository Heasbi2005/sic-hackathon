/**
 * Matching: precision beats recall, and ambiguity is never auto-resolved.
 *
 * The premise being pinned is the one the brief cares about (§23): two
 * genuinely indistinguishable lines must be FLAGGED, not silently assigned to
 * whichever product happens to sort first.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { matchProduct, matchSupplier, tokenScore } from '../../src/intake/matching';
import { PRODUCTS, SUPPLIERS } from './fixtures';

describe('matchProduct — evidence order', () => {
  test('an exact barcode wins outright', () => {
    const match = matchProduct({ barcode: '6221031001241', description: 'anything at all' }, PRODUCTS);
    assert.equal(match.id, 'PRD-02');
    assert.equal(match.method, 'barcode');
    assert.equal(match.score, 100);
  });

  test('a barcode with spaces/dashes still matches', () => {
    const match = matchProduct({ barcode: '622-1031 001234' }, PRODUCTS);
    assert.equal(match.id, 'PRD-01');
  });

  test('an exact SKU wins over a weak name', () => {
    const match = matchProduct({ code: 'SKU-1003', description: 'كولا' }, PRODUCTS);
    assert.equal(match.id, 'PRD-03');
    assert.equal(match.method, 'code');
  });

  test('an exact normalized name matches (alef/ta-marbuta variants)', () => {
    const match = matchProduct({ description: 'شيتوس جبنه ٤٠ جرام' }, PRODUCTS);
    assert.equal(match.id, 'PRD-02');
    assert.equal(match.method, 'name');
  });

  test('two identical catalog names are ambiguous, not silently picked', () => {
    const match = matchProduct({ description: 'شيبسي كبير ٥٠ جرام' }, PRODUCTS);
    assert.equal(match.id, null);
    assert.equal(match.alternatives.length, 2);
    // Deterministic ordering: PRD-01 before PRD-04 by code-unit compare.
    assert.deepEqual(match.alternatives.map(a => a.id), ['PRD-01', 'PRD-04']);
  });

  test('an archived product is never matched', () => {
    const match = matchProduct({ description: 'تودو كيك بالشوكولاتة' }, PRODUCTS);
    assert.notEqual(match.id, 'PRD-06');
  });

  test('unrelated description is unmatched, not forced', () => {
    const match = matchProduct({ description: 'بضاعة متنوعة' }, PRODUCTS);
    assert.equal(match.id, null);
    assert.equal(match.alternatives.length, 0);
  });

  test('an empty description is unmatched', () => {
    assert.equal(matchProduct({ description: '   ' }, PRODUCTS).id, null);
  });

  test('a brand plus a close name still matches the right product', () => {
    const match = matchProduct({ description: 'شيتوس جبنة شيبسي' }, PRODUCTS);
    assert.equal(match.id, 'PRD-02');
  });

  test('matching is order-independent', () => {
    const reversed = [...PRODUCTS].reverse();
    const a = matchProduct({ description: 'بيبسي كولا ٣٣٠ مل' }, PRODUCTS);
    const b = matchProduct({ description: 'بيبسي كولا ٣٣٠ مل' }, reversed);
    assert.equal(a.id, b.id);
  });

  test('the same input always gives the same result', () => {
    const first = matchProduct({ description: 'شيبسي كبير ٥٠ جرام' }, PRODUCTS);
    const second = matchProduct({ description: 'شيبسي كبير ٥٠ جرام' }, PRODUCTS);
    assert.deepEqual(first, second);
  });
});

describe('tokenScore', () => {
  test('identical token sets score highest', () => {
    assert.equal(tokenScore(['شيبسي', 'كبير'], ['شيبسي', 'كبير']), 100);
  });
  test('no overlap is zero', () => {
    assert.equal(tokenScore(['شيبسي'], ['شيتوس']), 0);
  });
  test('partial overlap is between', () => {
    const score = tokenScore(['شيبسي', 'كبير', 'جدا'], ['شيبسي', 'كبير']);
    assert.ok(score > 50 && score < 100, `unexpected score ${score}`);
  });
  test('empty input is zero, never NaN', () => {
    assert.equal(tokenScore([], ['a']), 0);
    assert.equal(Number.isFinite(tokenScore([], [])), true);
  });
});

describe('matchSupplier', () => {
  test('an exact name matches', () => {
    const match = matchSupplier('شركة النور للتوزيع', SUPPLIERS);
    assert.equal(match.id, 'SUP-01');
    assert.equal(match.score, 100);
  });

  test('a missing definite article still matches', () => {
    const match = matchSupplier('النور للتوزيع', SUPPLIERS);
    assert.equal(match.id, 'SUP-01');
  });

  test('an unrelated name is unmatched', () => {
    assert.equal(matchSupplier('مصنع الفجر للبلاستيك', SUPPLIERS).id, null);
  });

  test('a missing name is unmatched', () => {
    assert.equal(matchSupplier(null, SUPPLIERS).id, null);
    assert.equal(matchSupplier('', SUPPLIERS).id, null);
  });

  test('two suppliers sharing a name are ambiguous', () => {
    const duplicates = [...SUPPLIERS, { id: 'SUP-09', name: 'شركة النور للتوزيع' }];
    const match = matchSupplier('شركة النور للتوزيع', duplicates);
    assert.equal(match.id, null);
    assert.equal(match.alternatives.length, 2);
  });
});
