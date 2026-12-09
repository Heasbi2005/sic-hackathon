/**
 * tests/intake/vision-provider.test.ts
 *
 * Invoice photos and PDFs are now readable when a vision key is configured. The
 * risk that creates is not "no data" — it is "confident wrong data": a model that
 * guesses a digit puts a wrong quantity into stock and nobody notices.
 *
 * So these tests pin the rules that keep a bad photo reviewable rather than
 * silently authoritative:
 *   - numbers stay strings exactly as printed (no float/precision rewriting);
 *   - an unsure line is flagged and warned about, never smoothed over;
 *   - low confidence is loud;
 *   - an unreadable image fails with a re-shoot instruction, not invented lines;
 *   - with no key, nothing pretends to work.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVisionResponse,
  stripCodeFence,
  resolveVisionProvider,
  INVOICE_VISION_PROMPT,
} from '../../src/intake/extract/visionProvider';

const good = {
  fields: {
    supplierName: 'شركة النور',
    invoiceNumber: 'INV-7781',
    date: '2026-12-01',
    currency: 'EGP',
    netTotal: '1,234.50',
  },
  lines: [
    { description: 'كيك شوكولاتة', barcode: '6221031', quantity: '12', quantityMode: 'cartons', piecesPerCarton: '24', unitPrice: '8.00', lineTotal: '96.00', uncertain: false, rawText: 'كيك شوكولاتة 12 8.00 96.00' },
    { description: 'شيبسي كبير', quantity: '5', unitPrice: '3.50', lineTotal: '17.50', uncertain: false, rawText: 'شيبسي 5 3.50 17.50' },
  ],
  confidence: 0.92,
  warnings: [],
};

describe('the invoice prompt keeps the model a reader, not a decision maker', () => {
  test('it forbids computing totals and inventing numbers', () => {
    assert.match(INVOICE_VISION_PROMPT, /لا تحسب الإجماليات/);
    assert.match(INVOICE_VISION_PROMPT, /لا تخترع/);
    assert.match(INVOICE_VISION_PROMPT, /uncertain/);
    // The output contract must match what parseVisionResponse reads.
    for (const key of ['supplierName', 'invoiceNumber', 'netTotal', 'lines', 'confidence', 'warnings']) {
      assert.ok(INVOICE_VISION_PROMPT.includes(key), `prompt does not ask for ${key}`);
    }
  });
});

describe('parsing a model response', () => {
  test('a clean response becomes the shared extraction shape', () => {
    const { result, error } = parseVisionResponse(JSON.stringify(good));
    assert.equal(error, undefined);
    assert.ok(result);
    assert.equal(result!.fields.supplierName, 'شركة النور');
    assert.equal(result!.fields.invoiceNumber, 'INV-7781');
    assert.equal(result!.fields.date, '2026-12-01');
    assert.equal(result!.lines.length, 2);
    assert.equal(result!.lines[0].description, 'كيك شوكولاتة');
    assert.equal(result!.confidence, 0.92);
    assert.equal(result!.provider, 'vision');
  });

  test('numbers stay exactly as printed', () => {
    const { result } = parseVisionResponse(JSON.stringify(good));
    // "1,234.50" must not become 1234.5 — the normalize stage owns interpretation.
    assert.equal(result!.fields.netTotal, '1,234.50');
    assert.equal(result!.lines[0].quantity, '12');
    assert.equal(result!.lines[0].unitPrice, '8.00');
    assert.equal(typeof result!.lines[0].lineTotal, 'string');
  });

  test('a JSON code fence is tolerated', () => {
    const fenced = '```json\n' + JSON.stringify(good) + '\n```';
    assert.equal(stripCodeFence(fenced), JSON.stringify(good));
    const { result } = parseVisionResponse(fenced);
    assert.ok(result);
    assert.equal(result!.lines.length, 2);
  });

  test('an unsure line is flagged AND warned about', () => {
    const uncertain = {
      ...good,
      lines: [
        good.lines[0],
        { ...good.lines[1], unitPrice: null, lineTotal: null, uncertain: true, rawText: 'شيبسي 5  ؟  ؟' },
      ],
    };
    const { result } = parseVisionResponse(JSON.stringify(uncertain));
    const warnings = result!.warnings.join(' ');
    assert.match(warnings, /السطر 2/, 'the specific unsure line is not named');
    assert.match(warnings, /غير مؤكدة/);
    // The unreadable fields stay missing rather than being guessed.
    assert.equal(result!.lines[1].unitPrice, null);
    assert.equal(result!.lines[1].lineTotal, null);
  });

  test('low confidence is stated in words, not left as a number', () => {
    const { result } = parseVisionResponse(JSON.stringify({ ...good, confidence: 0.31 }));
    assert.equal(result!.confidence, 0.31);
    assert.match(result!.warnings.join(' '), /ثقة قراءة الصورة منخفضة/);
    assert.match(result!.warnings.join(' '), /راجع كل سطر/);
  });

  test('high confidence does not nag', () => {
    const { result } = parseVisionResponse(JSON.stringify({ ...good, confidence: 0.95 }));
    assert.ok(!result!.warnings.some(warning => /منخفضة/.test(warning)));
  });

  test('model warnings are carried through, capped', () => {
    const many = { ...good, warnings: Array.from({ length: 40 }, (_, index) => `ملاحظة ${index}`) };
    const { result } = parseVisionResponse(JSON.stringify(many));
    assert.ok(result!.warnings.length <= 25, 'unbounded model output reached the screen');
    assert.ok(result!.warnings.some(warning => warning.includes('ملاحظة 0')));
  });

  test('a line with no description is dropped, not turned into an empty row', () => {
    const messy = { ...good, lines: [good.lines[0], { quantity: '5' }, null, { rawText: '  ' }] };
    const { result } = parseVisionResponse(JSON.stringify(messy));
    assert.equal(result!.lines.length, 1);
  });

  test('an empty read fails with a re-shoot instruction instead of zero lines of "success"', () => {
    const { result, error } = parseVisionResponse(JSON.stringify({ fields: {}, lines: [], confidence: 0.1 }));
    assert.equal(result, null, 'an empty read must not be reported as a parsed invoice');
    assert.match(String(error), /لم يُقرأ أي سطر|أوضح/);
  });

  test('invalid JSON and empty responses are errors, not crashes', () => {
    for (const raw of ['', 'not json', '[]', 'null', '{}']) {
      const outcome = parseVisionResponse(raw);
      // '{}' has no lines, so it is an unreadable invoice rather than a crash.
      assert.equal(outcome.result, null, `"${raw}" should not parse as an invoice`);
      assert.ok(outcome.error);
    }
  });

  test('a hostile description cannot break the row shape', () => {
    const hostile = {
      ...good,
      lines: [{ description: 'x'.repeat(5000), quantity: { evil: true }, unitPrice: ['1'], uncertain: 'yes' }],
    };
    const { result } = parseVisionResponse(JSON.stringify(hostile));
    assert.equal(result!.lines.length, 1);
    assert.ok(result!.lines[0].description.length <= 400, 'description was not truncated');
    // Non-string scalars are coerced or dropped, never passed through as objects.
    assert.notEqual(typeof result!.lines[0].unitPrice, 'object');
  });
});

describe('provider selection tells the truth', () => {
  test('no key means no provider, so the pipeline keeps saying NOT_CONFIGURED', () => {
    assert.equal(resolveVisionProvider({}), null);
    assert.equal(resolveVisionProvider({ provider: 'gemini', apiKey: '' }), null);
    assert.equal(resolveVisionProvider({ provider: 'gemini', apiKey: '   ' }), null);
  });

  test('a key produces an available provider named after its model', () => {
    const provider = resolveVisionProvider({ apiKey: 'test-key' });
    assert.ok(provider);
    assert.equal(provider!.available, true);
    assert.match(provider!.name, /gemini-vision:/);
  });

  test('an unconfigured provider refuses to read instead of pretending', async () => {
    const provider = resolveVisionProvider({ apiKey: 'k' })!;
    const outcome = await provider.extract({
      bytes: new Uint8Array([1]),
      mimeType: 'text/csv',
      fileName: 'a.csv',
      tenantId: 't1',
      languages: ['ar'],
    });
    assert.equal(outcome.ok, false);
    assert.equal((outcome as any).code, 'UNSUPPORTED_TYPE');
  });
});
