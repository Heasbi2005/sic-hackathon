/**
 * tests/intake/vision-expectations.test.ts
 *
 * The engine reads a photo better when it is told what this shop's invoices look
 * like — but that same help is a hallucination risk: a model shown a product list
 * will start "reading" products that are not on the paper.
 *
 * So these tests pin both sides:
 *   - the invariants the pipeline enforces are stated to the model up front
 *     (quantity × price = line total, lines sum to the printed total);
 *   - the model is told to FLAG, never to correct;
 *   - the vocabulary is bounded and framed as "confirm letters you can see";
 *   - the whole thing degrades to nothing when there is no catalog.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildVisionExpectations, withExpectations } from '../../src/intake/extract/visionExpectations';
import type { Catalog } from '../../src/intake/types';

const catalog: Catalog = {
  products: [
    { id: 'p1', name: 'كيك شوكولاتة', barcode: '6221031', piecesPerCarton: 24, costPrice: 6.25 },
    { id: 'p2', name: 'شيبسي كبير', piecesPerCarton: 12, costPrice: 3.5 },
    { id: 'p3', name: 'مياه معدنية', piecesPerCarton: 12 },
    { id: 'p4', name: 'صنف قديم', isArchived: true, piecesPerCarton: 6 },
  ],
  suppliers: [{ id: 's1', name: 'شركة النور' }, { id: 's2', name: 'مؤسسة الأمل' }],
};

describe('the prompt states the invariants the pipeline enforces', () => {
  const { prompt } = buildVisionExpectations({ catalog });

  test('it demands the per-line multiplication check', () => {
    assert.match(prompt, /الكمية × سعر الوحدة/);
    assert.match(prompt, /إجمالي السطر/);
  });

  test('it demands document-level reconciliation', () => {
    assert.match(prompt, /مجموع إجماليات السطور/);
  });

  test('it forbids repairing a number to make the sum work', () => {
    // This is the rule that protects stock from a "helpful" model.
    assert.match(prompt, /لا تُعدّل أي رقم/);
    assert.match(prompt, /uncertain=true/);
    assert.match(prompt, /التخمين رقم ليتوازن الحساب أسوأ/);
  });

  test('it asks for the inconsistency to be described, not hidden', () => {
    assert.match(prompt, /warnings/);
    assert.match(prompt, /السطر/);
  });
});

describe('tenant knowledge helps without seeding hallucinations', () => {
  const { prompt, summary } = buildVisionExpectations({ catalog });

  test('real product names, packs and last costs are included', () => {
    assert.match(prompt, /كيك شوكولاتة/);
    assert.match(prompt, /عبوة 24/);
    assert.match(prompt, /آخر تكلفة 6\.25/);
    assert.match(prompt, /باركود 6221031/);
  });

  test('archived products are not offered as vocabulary', () => {
    assert.ok(!prompt.includes('صنف قديم'), 'an archived product leaked into the prompt');
  });

  test('common pack sizes are summarised, most frequent first', () => {
    // 12 appears twice, 24 and 6 once (6 is archived out).
    assert.equal(summary.packSizes[0].pack, 12);
    assert.equal(summary.packSizes[0].count, 2);
    assert.match(prompt, /١٢ قطعة\/كرتونة|12 قطعة\/كرتونة/);
  });

  test('the vocabulary is framed as disambiguation only, never as a source', () => {
    assert.match(prompt, /لاستكمال الحروف غير الواضحة فقط/);
    assert.match(prompt, /لا تكتب اسماً من القائمة لمجرد أنه محتمل/);
  });

  test('registered suppliers are named, and inventing one is forbidden', () => {
    assert.match(prompt, /شركة النور/);
    assert.match(prompt, /مؤسسة الأمل/);
    assert.match(prompt, /لا تستبدله باسم غير مطبوع/);
  });

  test('the vocabulary is capped so a large catalog cannot flood the prompt', () => {
    const big: Catalog = {
      products: Array.from({ length: 400 }, (_, index) => ({
        id: `p${index}`,
        name: `صنف رقم ${index}`,
        barcode: index % 2 === 0 ? `62210${index}` : undefined,
      })),
      suppliers: [],
    };
    const capped = buildVisionExpectations({ big: undefined } as any);
    const limited = buildVisionExpectations({ catalog: big, maxVocabulary: 20 });
    assert.equal(limited.summary.curatedProducts, 20);
    assert.equal(capped.summary.curatedProducts, 0);
    // Products with barcodes are preferred, since those are the matchable ones.
    assert.match(limited.prompt, /باركود 62210/);
  });
});

describe('degradation', () => {
  test('no catalog still yields the arithmetic rules — those are universal', () => {
    const { prompt, summary } = buildVisionExpectations();
    assert.equal(summary.productCount, 0);
    assert.match(prompt, /تحقّق ذاتي/);
    assert.match(prompt, /لا تُعدّل أي رقم/);
    assert.ok(!prompt.includes('أصناف يعرفها المتجر'));
  });

  test('carton-heavy suppliers get a nudge, and it is explicit', () => {
    const withNudge = buildVisionExpectations({ catalog, cartonsLikely: true });
    assert.match(withNudge.prompt, /يفوتر غالباً بالكراتين/);
  });

  test('currency is stated so a wrong-currency read is visible', () => {
    assert.match(buildVisionExpectations({ currency: 'SAR' }).prompt, /SAR/);
  });

  test('joining with the base prompt is stable and idempotent', () => {
    const base = 'BASE';
    const expectations = buildVisionExpectations({ catalog });
    const joined = withExpectations(base, expectations);
    assert.ok(joined.startsWith('BASE'));
    assert.match(joined, /تحقّق ذاتي/);
    // Two builds of the same input must be identical, or prompt caching breaks.
    assert.equal(withExpectations(base, buildVisionExpectations({ catalog })), joined);
  });

  test('an empty expectation block leaves the base prompt untouched', () => {
    assert.equal(withExpectations('BASE', { prompt: '', summary: {} as any }), 'BASE');
  });
});
