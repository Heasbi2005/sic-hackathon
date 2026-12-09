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

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractForUpload } from '../../server/intake/http';
import type { VisionProvider } from '../../src/intake/extract/visionProvider';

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
  test('with a provider, an image is read and needs review', async () => {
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
    assert.ok(outcome.issues.some(issue => /أوضح/.test(issue.message)));
  });

  test('a PDF is accepted when a provider is configured', async () => {
    const outcome = await extractForUpload(
      { fileName: 'invoice.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), tenantId: 't1' },
      { visionProvider: readingProvider },
    );
    assert.equal(outcome.status, 'needs_review');
  });
});

describe('without a key the deployment still tells the truth', () => {
  test('no provider means NOT_CONFIGURED, not a guess', async () => {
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
