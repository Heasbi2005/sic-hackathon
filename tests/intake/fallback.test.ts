/**
 * The layered reader, exercised through the real upload entry point.
 *
 * The original defect was that ONE reader's bad day became the shop owner's
 * `SOURCE_UNREADABLE`. These tests pin the fix: when the model cannot read the
 * document, a configured OCR engine gets a turn, and its text goes through the
 * deterministic rules into the SAME extraction contract.
 */
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { extractForUpload } from '../../server/intake/http';
import type { VisionProvider } from '../../src/intake/extract/visionProvider';

function pngBytes(width = 1600, height = 1200): Uint8Array {
  const buffer = Buffer.alloc(33);
  buffer.writeUInt8(0x89, 0);
  buffer.write('PNG', 1);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return new Uint8Array(buffer);
}

const blind: VisionProvider = {
  name: 'blind',
  available: true,
  async extract() {
    return { ok: false, code: 'PROVIDER_DOWN', message: 'provider exploded' };
  },
};

/** What a Tesseract service would return for the narrow receipt. */
const OCR_RESPONSE = {
  pages: [{
    pageIndex: 0,
    text: [
      'سوبر ماركت النور',
      'فاتورة رقم 1024',
      'التاريخ 2026-12-07',
      'الصنف الكمية السعر الإجمالي',
      'شيبسي عائلي 2 9.50 19.00',
      'عصير جهينة 3 4.00 12.00',
      'نسكافيه 1 12.00 12.00',
      'الإجمالي 43.00',
    ].join('\n'),
    meanConfidence: 84,
  }],
};

const savedEnv = { ...process.env };
const savedFetch = globalThis.fetch;

/**
 * These tests are about the *layered* reader, so the in-process engine is disabled.
 *
 * Once Tesseract and its language data became real dependencies it started actually
 * loading here, which meant a fake 33-byte PNG went into a real worker and every
 * "the engine is unavailable" test exercised a natively-installed engine instead. That
 * is not hermetic: the assertions then depend on which optional packages the machine
 * happens to have. `INTAKE_OCR_ENGINE=http` makes the cascade use only the mocked
 * service below, which is what these tests were always describing.
 */
afterEach(() => {
  process.env = { ...savedEnv };
  globalThis.fetch = savedFetch;
});

/** Use only the mocked HTTP engine, never a locally installed Tesseract. */
function useHttpOnly(): void {
  process.env.INTAKE_OCR_ENGINE = 'http';
}

function useEngine(response: unknown = OCR_RESPONSE, status = 200): void {
  useHttpOnly();
  process.env.INTAKE_OCR_URL = 'https://ocr.test/run';
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(response), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;
}

describe('the model fails but an OCR engine is configured', () => {
  test('the receipt is still extracted, and the fallback is disclosed', async () => {
    useEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );

    assert.equal(outcome.status, 'needs_review', 'a readable receipt was thrown away');
    assert.ok(outcome.extraction, 'no extraction was produced');
    const lines = outcome.extraction!.lines;
    assert.ok(lines.length >= 3, `expected the item lines, got ${JSON.stringify(lines)}`);
    assert.equal(outcome.extraction!.fields.invoiceNumber, '1024');
    assert.ok(
      (outcome.extraction!.warnings || []).some(warning => /محرك قراءة بديل/.test(warning)),
      'the fallback reader was not disclosed to the reviewer',
    );
    assert.equal(outcome.issues.filter(issue => issue.severity === 'blocker').length, 0);
  });

  test('the fallback never claims model confidence', async () => {
    useEngine();
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );
    assert.notEqual(outcome.extraction!.provider, 'gemini');
  });
});

describe('the engine is down too', () => {
  test('the user is told the SERVICE is the problem, not their photo', async () => {
    useEngine({}, 503);
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );
    assert.equal(outcome.status, 'failed');
    const blocker = outcome.issues.find(issue => issue.severity === 'blocker')!;
    assert.match(blocker.message, /الخدمة|خدمة قراءة المستندات/);
    assert.doesNotMatch(blocker.message, /PROVIDER_ERROR|SOURCE_UNREADABLE/);
    assert.equal((blocker.details as any)?.failureCode, 'PROVIDER_UNAVAILABLE');
  });

  test('an engine that returns nothing blames the image, and offers a re-shoot', async () => {
    useEngine({ pages: [{ pageIndex: 0, text: '' }] });
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );
    assert.equal(outcome.status, 'failed');
    const blocker = outcome.issues.find(issue => issue.severity === 'blocker')!;
    assert.equal((blocker.details as any)?.failureCode, 'NO_TEXT_DETECTED');
    assert.match(String((blocker.details as any)?.actionAr), /صوّر|الإضاءة|أقرب/);
  });
});

describe('nothing is configured at all', () => {
  test('the reviewer is told what is missing and how to keep working', async () => {
    // No HTTP engine, and no locally installed one either: the honest answer is that
    // this deployment cannot read pixels at all.
    useHttpOnly();
    delete process.env.INTAKE_OCR_URL;
    const outcome = await extractForUpload(
      { fileName: 'invoice.jpg', mimeType: 'image/jpeg', bytes: pngBytes(), tenantId: 't1' },
      { visionProvider: blind },
    );
    assert.equal(outcome.status, 'failed');
    const copy = outcome.issues.map(issue => issue.message).join(' ');
    assert.match(copy, /مش مُعدّة|غير مُعدّ/);
    assert.match(copy, /يدوياً|Excel|لصق نص/);
  });
});
