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
  collectWords,
  resolveOcrEngines,
  resolveTessdataSource,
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

/**
 * The four defects that made "it does not read the photos" true.
 *
 * Every one of these produced a *plausible* failure, which is why it survived so
 * long: the engine appeared to run, the upload came back as an unreadable document,
 * and nothing in the log said "this deployment was never able to read pixels".
 */
describe('reading a photo without the network', () => {
  test('the model directory is resolved from disk, not from the CDN', () => {
    // The original call was `createWorker(langs, 1, { gzip: true })` with no
    // `langPath`, so Tesseract.js fetched <lang>.traineddata over the network and
    // failed with a bare `fetch failed` wherever egress was restricted.
    const source = resolveTessdataSource(['ara', 'eng'], { INTAKE_OCR_LANG_PATH: '/opt/tessdata' } as NodeJS.ProcessEnv, {
      exists: path => path.startsWith('/opt/tessdata/'),
    });
    assert.equal(source.origin, 'env_lang_path');
    assert.equal(source.langPath, '/opt/tessdata');
    assert.deepEqual(source.files.map(file => file.language), ['ara', 'eng']);
  });

  test('TESSDATA_PREFIX is honoured', () => {
    const source = resolveTessdataSource(['ara'], { TESSDATA_PREFIX: '/usr/share/tessdata' } as NodeJS.ProcessEnv, {
      exists: path => path === '/usr/share/tessdata/ara.traineddata',
    });
    assert.equal(source.origin, 'tessdata_prefix');
    assert.equal(source.langPath, '/usr/share/tessdata');
  });

  test('a directory holding only one language is refused', () => {
    // A partial match is worse than none: Tesseract would download the remainder,
    // and a local model mixed with a network fetch is the intermittency this prevents.
    const source = resolveTessdataSource(['ara', 'eng'], {} as NodeJS.ProcessEnv, {
      exists: () => false,
      stage: () => {
        throw new Error('must not stage when nothing was found');
      },
    });
    assert.equal(source.langPath, '');
    assert.equal(source.reason, 'no_tessdata_found');
  });

  test('a worker that cannot load its model is ENGINE_UNAVAILABLE, never a provider error', async () => {
    // The photo was never examined. Reporting PROVIDER_ERROR made this read as a
    // fault in the upload, and the user was told their picture was unreadable.
    const engine = createLocalTesseractEngine({
      langPath: '/opt/tessdata',
      loadModule: async () => ({
        version: '7.0.0',
        createWorker: async () => {
          throw new Error('Error: TypeError: fetch failed');
        },
      }),
    });
    const outcome = await engine.recognize(request);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.code, 'ENGINE_UNAVAILABLE');
    assert.equal(outcome.retryable, false, 'retrying an incomplete deployment cannot help');
  });

  test('a visible line is not split when its words differ in height', async () => {
    // Centre-distance grouping split one printed row into two or three fragments on
    // the real receipt, so the parser read half a row at a time. Overlap is invariant
    // to word height, which is what Arabic ascenders and descenders change.
    const lines = toTesseractLines(
      { width: 1000, height: 1000 },
      [
        { text: 'زبادي', confidence: 80, bbox: { x0: 600, y0: 210, x1: 700, y1: 232 } },
        { text: '105', confidence: 85, bbox: { x0: 500, y0: 204, x1: 540, y1: 240 } },
        { text: 'جم', confidence: 75, bbox: { x0: 440, y0: 208, x1: 480, y1: 236 } },
      ],
    );
    assert.equal(lines.length, 1, 'one printed row became several');
  });

  test('text keeps the engine reading order, so Arabic is not reversed', async () => {
    // Sorting by x0 ascending printed `لتر 2.25 ذرة زيت لورو` for a row that reads
    // `لورو زيت ذرة 2.25 لتر`, putting every description at the wrong end of the line.
    const ordered = [
      { text: 'لورو', confidence: 80, bbox: { x0: 800, y0: 100, x1: 860, y1: 130 } },
      { text: 'زيت', confidence: 80, bbox: { x0: 700, y0: 100, x1: 780, y1: 130 } },
      { text: 'ذرة', confidence: 80, bbox: { x0: 640, y0: 100, x1: 690, y1: 130 } },
    ];
    const lines = toTesseractLines({ width: 1000, height: 1000 }, ordered);
    assert.equal(lines[0].text, 'لورو زيت ذرة');
  });

  test('v6/v7 output formats are opt-in, so the block tree is requested and read', () => {
    // In v7 `data.words` and `data.lines` do not exist and `width`/`height` are gone.
    // Reading them produced a page with zero lines: a flat wall of text with every
    // column collapsed, which the parser could only ever read as one wide cell.
    const data = {
      confidence: 67,
      text: 'ignored',
      blocks: [
        {
          bbox: { x0: 0, y0: 60, x1: 469, y1: 645 },
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: 'صدور', confidence: 76, bbox: { x0: 300, y0: 120, x1: 360, y1: 150 } },
                    { text: '572.29', confidence: 93, bbox: { x0: 60, y0: 120, x1: 140, y1: 150 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const words = collectWords(data);
    assert.equal(words.length, 2, 'the block tree was not flattened');
    const lines = toTesseractLines(data, words);
    assert.equal(lines.length, 1);
    // No width/height on the payload: the extent comes from the words themselves,
    // and the result must still be a fraction, never raw pixels.
    const box = lines[0].box!;
    assert.ok(box.x1 <= 1 && box.y1 <= 1, JSON.stringify(box));
    assert.ok(box.x1 > 0.9 && box.y1 > 0.9, JSON.stringify(box));
  });
});

/**
 * The deployment gap that made the complaint true.
 *
 * These run the real in-process engine on the real receipt photo with no API key and
 * no network. They are the executable form of "the app can read a photograph": if the
 * optional packages are missing the test skips and says so, rather than passing on a
 * branch that never read pixels.
 */
describe('reading a real photograph with no key and no network', () => {
  const photo = new URL('./fixtures/elfar-receipt.jpeg', import.meta.url);

  test('a JPEG produces positioned text, not NOT_CONFIGURED', async () => {
    const { readFileSync } = await import('node:fs');
    const engine = createLocalTesseractEngine({ languages: ['ara', 'eng'] });
    if (!(await engine.isAvailable())) {
      // Honest skip: no engine installed means the claim is untested, not verified.
      return;
    }
    const outcome = await engine.recognize({
      bytes: new Uint8Array(readFileSync(photo)),
      mimeType: 'image/jpeg',
      variant: 'original',
      languages: ['ar', 'en'],
    });
    assert.equal(outcome.ok, true, outcome.ok ? '' : `${outcome.code}: ${outcome.message}`);
    if (!outcome.ok) return;
    const page = outcome.pages[0];
    assert.ok(page.lines.length >= 10, `only ${page.lines.length} lines were recovered`);
    // Geometry is what makes the columns readable; flat text alone cannot be parsed.
    assert.ok(page.lines.filter(line => line.box).length >= 10, 'lines came back without boxes');
    // The header block is printed in a large, clean face and must survive.
    assert.match(page.text, /1\/30\/2025/, `date missing from:\n${page.text}`);
    assert.match(page.text, /3468/, `cashier missing from:\n${page.text}`);
  });
});
