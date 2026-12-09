/**
 * The HTTP OCR adapter.
 *
 * The point of these tests is the difference between "the engine said the document
 * is empty" and "the engine did not answer". Collapsing those two into one failure
 * is the original defect, so each transport failure mode must produce its own code.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHttpOcrEngine,
  createLocalTesseractEngine,
  describeOcrEngines,
  parseOcrServiceResponse,
  resolveOcrEngines,
  toTesseractLines,
} from '../../server/intake/ocrEngine';

function response(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function engineWith(impl: typeof fetch, url = 'https://ocr.example/run') {
  return createHttpOcrEngine({ url, fetchImpl: impl, timeoutMs: 50 });
}

const request = {
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'image/jpeg',
  variant: 'original' as const,
  languages: ['ar', 'en'] as Array<'ar' | 'en'>,
  pageIndex: 0,
};

describe('a working engine', () => {
  test('returns geometry, not interpretation', async () => {
    const engine = engineWith(async () => response({
      pages: [{
        pageIndex: 0,
        text: 'شيبسي 2 9.50 19.00',
        meanConfidence: 88,
        lines: [{ text: 'شيبسي 2 9.50 19.00', confidence: 88, box: { x0: 1, y0: 2, x1: 3, y1: 4 }, words: [{ text: 'شيبسي', confidence: 91 }] }],
      }],
    }));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    // 'شيبسي' + '2' + '9.50' + '19.00' with the spaces removed.
    assert.equal(outcome.pages[0].charCount, 15);
    assert.equal(outcome.pages[0].lines?.[0].box?.x1, 3);
    assert.equal(outcome.pages[0].lines?.[0].words?.[0].confidence, 91);
  });

  test('a zero-confidence page is still a success', async () => {
    const engine = engineWith(async () => response({
      pages: [{ pageIndex: 0, text: 'فاتورة', meanConfidence: 0 }],
    }));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, true);
  });
});

describe('each way an engine can fail is named', () => {
  test('a timeout is retryable and says so', async () => {
    const engine = engineWith(async () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    });
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'TIMEOUT');
    assert.equal(outcome.retryable, true);
  });

  test('a 5xx is a provider error, retryable', async () => {
    const engine = engineWith(async () => response({ error: 'boom' }, 503));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'PROVIDER_ERROR');
    assert.equal(outcome.retryable, true);
  });

  test('a 4xx is not retried — the same request will fail the same way', async () => {
    const engine = engineWith(async () => response({ error: 'bad request' }, 400));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.retryable, false);
  });

  test('a 429 is rate limiting, retryable', async () => {
    const engine = engineWith(async () => response({}, 429));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'RATE_LIMITED');
    assert.equal(outcome.retryable, true);
  });

  test('a 200 with an unreadable body is a provider bug, not an empty document', async () => {
    const engine = engineWith(async () => response('not json at all'));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'PROVIDER_ERROR');
  });

  test('a genuine blank page is NO_TEXT, and is not retried', async () => {
    const engine = engineWith(async () => response({ pages: [{ pageIndex: 0, text: '   ' }] }));
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'NO_TEXT');
    assert.equal(outcome.retryable, false);
  });

  test('no URL means the engine reports unavailable, it does not throw', async () => {
    const engine = engineWith(async () => response({ pages: [] }), '');
    assert.equal(await engine.isAvailable(), false);
  });
});

describe('the payload validator', () => {
  test('rejects a payload with no pages', () => {
    assert.throws(() => parseOcrServiceResponse({ text: 'hi' }));
    assert.throws(() => parseOcrServiceResponse(null));
  });

  test('fills text from lines when the engine only returns geometry', () => {
    const parsed = parseOcrServiceResponse({ pages: [{ pageIndex: 0, lines: [{ text: 'أ' }, { text: 'ب' }] }] });
    assert.equal(parsed.pages[0].text, 'أ\nب');
  });

  test('drops an impossible confidence instead of clamping it', () => {
    const parsed = parseOcrServiceResponse({ pages: [{ pageIndex: 0, text: 'x', meanConfidence: 140 }] });
    assert.equal(parsed.pages[0].meanConfidence, null);
  });
});

describe('engine selection', () => {
  /**
   * `auto` now includes the in-process Tesseract engine, which is listed even when the
   * optional module is absent: the cascade asks each engine whether it is available,
   * and `ENGINE_UNAVAILABLE` is a diagnosis, not an absence of configuration.
   */
  test('auto lists the local engine first, then any configured URLs', () => {
    const engines = resolveOcrEngines({
      INTAKE_OCR_URL: 'https://a.example/ocr',
      INTAKE_OCR_FALLBACK_URL: 'https://b.example/ocr',
    } as unknown as NodeJS.ProcessEnv);
    assert.deepEqual(engines.map(engine => engine.name), ['tesseract', 'primary-ocr', 'fallback-ocr']);
    assert.equal(engines[0].capabilities.local, true);
  });

  test('http-only configuration lists exactly the configured services', () => {
    const engines = resolveOcrEngines({
      INTAKE_OCR_ENGINE: 'http',
      INTAKE_OCR_URL: 'https://a.example/ocr',
      INTAKE_OCR_FALLBACK_URL: 'https://b.example/ocr',
    } as unknown as NodeJS.ProcessEnv);
    assert.deepEqual(engines.map(engine => engine.name), ['primary-ocr', 'fallback-ocr']);
  });

  test('local-only configuration does not invent a remote service', () => {
    const engines = resolveOcrEngines({ INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv);
    assert.deepEqual(engines.map(engine => engine.name), ['tesseract']);
  });

  test('an unavailable local engine reports why, and never throws', async () => {
    const engines = resolveOcrEngines(
      { INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv,
      { loadModule: async () => { throw new Error('Cannot find module tesseract.js'); } },
    );
    assert.equal(engines.length, 1);
    assert.equal(await engines[0].isAvailable(), false);
    const outcome = await engines[0].recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'ENGINE_UNAVAILABLE');
    assert.equal(outcome.retryable, false);
    assert.match(outcome.message, /tesseract/);
  });

  test('the status report says whether the deployment can read a photo at all', async () => {
    const report = await describeOcrEngines(
      { INTAKE_OCR_ENGINE: 'local' } as NodeJS.ProcessEnv,
      { loadModule: async () => { throw new Error('MODULE_NOT_FOUND'); } },
    );
    assert.equal(report.anyAvailable, false);
    assert.equal(report.engines[0].name, 'tesseract');
    assert.equal(report.engines[0].kind, 'local');
    assert.equal(report.engines[0].reason, 'tesseract_js_not_installed');
  });
});

describe('the local engine, once it loads', () => {
  test('flat words are grouped into lines and boxes are normalised to 0..1', async () => {
    const fakeModule = {
      version: '5.0.0',
      createWorker: async () => ({
        recognize: async () => ({
          data: {
            width: 1000,
            height: 2000,
            confidence: 88,
            text: 'ignored because words are present',
            words: [
              { text: 'شيبسي', confidence: 90, bbox: { x0: 100, y0: 200, x1: 300, y1: 240 } },
              { text: '2', confidence: 95, bbox: { x0: 700, y0: 200, x1: 730, y1: 240 } },
              { text: '19.00', confidence: 92, bbox: { x0: 800, y0: 202, x1: 940, y1: 242 } },
              { text: 'الإجمالي', confidence: 80, bbox: { x0: 100, y0: 900, x1: 320, y1: 940 } },
            ],
          },
        }),
        terminate: async () => {},
      }),
    };
    const engine = createLocalTesseractEngine({ loadModule: async () => fakeModule });
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const page = outcome.pages[0];
    assert.equal(page.lines.length, 2, 'words were not grouped by baseline');
    assert.equal(page.lines[0].text, 'شيبسي 2 19.00');
    // Normalised, not pixels: a box outside 0..1 is a unit error the parser cannot see.
    const box = page.lines[0].box!;
    assert.ok(box.x0 >= 0 && box.x1 <= 1 && box.y0 >= 0 && box.y1 <= 1, JSON.stringify(box));
    assert.ok(Math.abs(box.x0 - 0.1) < 1e-6 && Math.abs(box.x1 - 0.94) < 1e-6, JSON.stringify(box));
    assert.equal(page.lines[0].words.length, 3);
  });

  test('a word the engine could not place keeps its text and gains no geometry', () => {
    const lines = toTesseractLines(
      { width: 1000, height: 1000 },
      [
        { text: 'شيبسي', confidence: 90, bbox: { x0: 10, y0: 10, x1: 60, y1: 40 } },
        { text: 'بلا_موضع', confidence: 60, bbox: null },
      ],
    );
    assert.equal(lines.length, 2);
    const floating = lines.find(line => line.text === 'بلا_موضع')!;
    assert.equal(floating.box, null);
  });

  test('an engine that returns no characters is NO_TEXT, not a successful empty page', async () => {
    const engine = createLocalTesseractEngine({
      loadModule: async () => ({ createWorker: async () => ({ recognize: async () => ({ data: { text: '   ', words: [] } }), terminate: async () => {} }) }),
    });
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'NO_TEXT');
  });
});
