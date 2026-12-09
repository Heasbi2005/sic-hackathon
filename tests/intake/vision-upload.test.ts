/**
 * tests/intake/vision-upload.test.ts
 *
 * The wiring, not the model: does uploading an image actually reach a vision
 * provider, and does a missing key still fail honestly?
 *
 * The provider is injected, so this runs offline — and it proves both branches:
 * with a provider the image is read, without one the document fails with
 * NOT_CONFIGURED instead of pretending.
 */

import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { extractForUpload } from '../../server/intake/http';
import type { VisionProvider } from '../../src/intake/extract/visionProvider';

/**
 * These tests describe the cascade *without* a pixel reader, so the in-process engine
 * is off.
 *
 * Once Tesseract and its language data became real dependencies, a fake 64-byte PNG
 * here started reaching a real worker; the fallback then produced an extraction and
 * "the image could not be read" stopped being true. Whether that happens must not
 * depend on which optional packages are installed, so the engine set is pinned.
 */
const savedEnv = { ...process.env };
afterEach(() => {
  process.env = { ...savedEnv };
});

/**
 * Pin the engine set for one test.
 *
 * `afterEach` restores the environment, so setting this once at describe-time only
 * covers the first test in the block — the rest silently regained the locally
 * installed engine and started really OCR-ing a 64-byte fake PNG.
 */
function useNoOcrEngine(): void {
  process.env.INTAKE_OCR_ENGINE = 'http';
  delete process.env.INTAKE_OCR_URL;
  delete process.env.INTAKE_OCR_FALLBACK_URL;
}

/** Minimal valid PNG header so dimension sniffing has something real. */
function pngBytes(width = 1600, height = 1200): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const readingProvider: VisionProvider = {
  name: 'test-vision',
  available: true,
  async extract() {
    return {
      ok: true,
      result: {
        provider: 'test-vision',
        confidence: 0.88,
        pages: [{ page: 1 }],
        fields: { supplierName: 'شركة النور', invoiceNumber: 'INV-1', date: '2026-12-01' },
        lines: [
          { description: 'كيك شوكولاتة', quantity: '12', unitPrice: '8.00', lineTotal: '96.00', page: 1 },
        ],
        warnings: [],
      },
    };
  },
};

describe('uploading a photo reaches the vision provider', () => {
  // No OCR engine: this block is about the vision branch, and a real local engine
  // would answer where the test expects the vision provider to.

  test('with a provider, an image is read and needs review', async () => {
    useNoOcrEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: readingProvider },
    );

    assert.equal(outcome.status, 'needs_review', 'a readable photo must land in review');
    assert.ok(outcome.extraction, 'no extraction was produced');
    assert.equal(outcome.extraction!.lines.length, 1);
    assert.equal(outcome.extraction!.provider, 'test-vision');
    assert.equal(outcome.extraction!.lines[0].unitPrice, '8.00');
  });

  test('the image was prepared before being sent, and that fact is on the record', async () => {
    useNoOcrEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.png', mimeType: 'image/png', bytes: pngBytes(1600, 1200), tenantId: 't1' },
      { visionProvider: readingProvider },
    );
    const warnings = (outcome.extraction!.warnings || []).join(' ');
    // Either it was enhanced (and says what was done) or the passthrough was
    // disclosed — silently sending unprocessed bytes is the failure mode.
    assert.ok(
      /تحسين|صُغّرت|التباين|تدرّج رمادي|لم يتم تحسين/.test(warnings),
      `nothing recorded about image preparation: "${warnings}"`,
    );
    // Source dimensions are recorded for the reviewer.
    assert.equal((outcome.extraction!.fields as any).sourcePixels, '1600x1200');
  });

  test('a provider that cannot read the image fails with a re-shoot message', async () => {
    useNoOcrEngine();
    const blind: VisionProvider = {
      name: 'blind',
      available: true,
      async extract() {
        return { ok: false, code: 'UNREADABLE', message: 'لم يُقرأ أي سطر. جرّب صورة أوضح.' };
      },
    };
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );
    assert.equal(outcome.status, 'failed');
    assert.equal(outcome.extraction, null);
    const blocker = outcome.issues.find(issue => issue.severity === 'blocker')!;
    // The headline is a DIAGNOSIS in the user's words, not the provider's raw code
    // or its own sentence: it says the photo was looked at and nothing was legible,
    // and tells the user to re-shoot closer and flatter.
    assert.match(blocker.message, /مفيش أي حروف|مقروءة|غير واضحة/);
    assert.match(String((blocker.details as any)?.actionAr), /صوّر|أقرب|الإضاءة|أوضح/);
    assert.doesNotMatch(blocker.message, /UNREADABLE/);
    assert.equal((blocker.details as any)?.failureCode, 'NO_TEXT_DETECTED');
  });

  test('a PDF is accepted when a provider is configured', async () => {
    useNoOcrEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), tenantId: 't1' },
      { visionProvider: readingProvider },
    );
    assert.equal(outcome.status, 'needs_review');
  });
});

describe('without a key the deployment still tells the truth', () => {

  test('no provider means NOT_CONFIGURED, not a guess', async () => {
    useNoOcrEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: null },
    );
    assert.equal(outcome.status, 'failed');
    assert.equal(outcome.extraction, null);
    const blocker = outcome.issues.find(issue => issue.code === 'NOT_CONFIGURED');
    assert.ok(blocker, 'the blocker code changed');
    // The message now says what would turn it on, rather than leaving the operator
    // wondering whether the feature is broken or unborn.
    assert.match(blocker!.message, /GEMINI_API_KEY/);
    assert.match(blocker!.message, /Excel/);
  });

  test('non-image paths are untouched by the vision change', async () => {
    useNoOcrEngine();
    // A real workbook, built with the same XLSX library the extractor uses —
    // a two-line CSV is not a table it can find columns in.
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([
      ['الصنف', 'الكمية', 'السعر', 'الإجمالي'],
      ['كيك شوكولاتة', 12, 8, 96],
      ['شيبسي كبير', 5, 3.5, 17.5],
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Invoice');
    const xlsxBytes = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);

    const csv = await extractForUpload({
      fileName: 'invoice.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsxBytes,
      tenantId: 't1',
    });
    assert.equal(csv.status, 'needs_review');
    assert.ok(csv.extraction);
    assert.ok(csv.extraction!.lines.length >= 1, 'the spreadsheet path stopped extracting lines');

    const pasted = await extractForUpload({
      fileName: 'x.txt',
      mimeType: 'text/plain',
      bytes: new Uint8Array([0]),
      text: 'المورد: شركة النور\nالصنف الكمية السعر\nكيك 12 8.00 96.00',
      tenantId: 't1',
    });
    assert.equal(pasted.status, 'needs_review');
    assert.ok(pasted.extraction!.lines.length >= 1);
  });
});

describe('the engine is told what to expect, and its arithmetic is verified', () => {
  /** A provider that records the prompt it was handed. */
  function recordingProvider(returned: any) {
    const seen: { expectations?: any } = {};
    const provider: VisionProvider = {
      name: 'recording',
      available: true,
      async extract(request) {
        seen.expectations = request.expectations;
        return { ok: true, result: returned };
      },
    };
    return { provider, seen };
  }

  const catalog = {
    products: [
      { id: 'p1', name: 'كيك شوكولاتة', barcode: '6221031', piecesPerCarton: 24, costPrice: 6.25 },
      { id: 'p2', name: 'شيبسي كبير', piecesPerCarton: 12 },
    ],
    suppliers: [{ id: 's1', name: 'شركة النور' }],
  };

  test('the tenant catalog reaches the prompt before the image is read', async () => {
    useNoOcrEngine();
    const { provider, seen } = recordingProvider({
      provider: 'recording',
      confidence: 0.9,
      pages: [{ page: 1 }],
      fields: {},
      lines: [{ description: 'كيك', quantity: '2', unitPrice: '10.00', lineTotal: '20.00', page: 1 }],
      warnings: [],
    });

    await extractForUpload(
      { fileName: 'a.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1', catalog } as any,
      { visionProvider: provider },
    );

    assert.ok(seen.expectations, 'no expectations were sent to the provider');
    const prompt = String(seen.expectations!.prompt);
    assert.match(prompt, /كيك شوكولاتة/, 'the real product vocabulary was not used');
    assert.match(prompt, /شركة النور/, 'the supplier list was not used');
    assert.match(prompt, /تحقّق ذاتي/, 'the self-check instructions were not sent');
    // The arithmetic rule the pipeline enforces must be stated up front.
    assert.match(prompt, /لا تُعدّل أي رقم/);
  });

  test('a wrong multiplication is caught and surfaced, without changing the line', async () => {
    useNoOcrEngine();
    const { provider } = recordingProvider({
      provider: 'recording',
      confidence: 0.9,
      pages: [{ page: 1 }],
      fields: { netTotal: '86.00' },
      // 12 × 8.00 is 96.00, but the model reported 86.00 — a misread digit.
      lines: [{ description: 'كيك', quantity: '12', unitPrice: '8.00', lineTotal: '86.00', page: 1 }],
      warnings: [],
    });

    const outcome = await extractForUpload(
      { fileName: 'a.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1', catalog } as any,
      { visionProvider: provider },
    );

    assert.equal(outcome.status, 'needs_review');
    const check = (outcome.extraction as any).selfCheck;
    assert.ok(check, 'no self-check was recorded on the document');
    assert.equal(check.arithmeticHolds, false);
    assert.deepEqual(check.inconsistentLines, [1]);

    // The model's numbers survive untouched — the reviewer decides.
    assert.equal(outcome.extraction!.lines[0].lineTotal, '86.00');
    assert.equal(outcome.extraction!.lines[0].quantity, '12');

    const warnings = (outcome.extraction!.warnings || []).join(' ');
    assert.match(warnings, /تعذّر التحقق من حساب الفاتورة/);
    assert.match(warnings, /96\.00/);
  });

  test('a consistent document records that the arithmetic holds', async () => {
    useNoOcrEngine();
    const { provider } = recordingProvider({
      provider: 'recording',
      confidence: 0.95,
      pages: [{ page: 1 }],
      fields: { netTotal: '20.00' },
      lines: [{ description: 'كيك', quantity: '2', unitPrice: '10.00', lineTotal: '20.00', page: 1 }],
      warnings: [],
    });

    const outcome = await extractForUpload(
      { fileName: 'a.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1', catalog } as any,
      { visionProvider: provider },
    );
    const check = (outcome.extraction as any).selfCheck;
    assert.equal(check.arithmeticHolds, true);
    assert.deepEqual(check.inconsistentLines, []);
    assert.ok(!(outcome.extraction!.warnings || []).some(w => /تعذّر التحقق/.test(w)));
  });

  test('a document whose lines do not add up to the printed total is flagged', async () => {
    useNoOcrEngine();
    const { provider } = recordingProvider({
      provider: 'recording',
      confidence: 0.9,
      pages: [{ page: 1 }],
      fields: { netTotal: '500.00' },
      lines: [{ description: 'كيك', quantity: '2', unitPrice: '10.00', lineTotal: '20.00', page: 1 }],
      warnings: [],
    });

    const outcome = await extractForUpload(
      { fileName: 'a.png', mimeType: 'image/png', bytes: pngBytes(), tenantId: 't1', catalog } as any,
      { visionProvider: provider },
    );
    const check = (outcome.extraction as any).selfCheck;
    assert.equal(check.arithmeticHolds, false);
    assert.equal(check.totalDeltaCents, -48000, 'a missing line was not detected from the total');
  });
});
