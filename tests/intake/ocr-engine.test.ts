/**
 * The HTTP OCR adapter.
 *
 * The point of these tests is the difference between "the engine said the document
 * is empty" and "the engine did not answer". Collapsing those two into one failure
 * is the original defect, so each transport failure mode must produce its own code.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHttpOcrEngine, parseOcrServiceResponse, resolveOcrEngines } from '../../server/intake/ocrEngine';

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
  test('no configuration means no engines — the caller must report that honestly', () => {
    assert.deepEqual(resolveOcrEngines({} as NodeJS.ProcessEnv), []);
  });

  test('primary then fallback, in that order', () => {
    const engines = resolveOcrEngines({
      INTAKE_OCR_URL: 'https://a.example/ocr',
      INTAKE_OCR_FALLBACK_URL: 'https://b.example/ocr',
    } as unknown as NodeJS.ProcessEnv);
    assert.deepEqual(engines.map(engine => engine.name), ['primary-ocr', 'fallback-ocr']);
  });
});
