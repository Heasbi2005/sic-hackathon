/**
 * The cascade and the retry policy, driven by stub engines.
 *
 * What is pinned: cheap-first, stop when good enough, never retry a deterministic
 * failure, never let a worse fallback overwrite a better primary, and never claim
 * success when nothing was read.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { isGoodEnough, runOcrCascade } from '../../src/intake/ocr/orchestrator';
import type { OcrEngine, OcrErrorCode, OcrOutcome, OcrPageResult } from '../../src/intake/ocr/types';

function page(text: string, confidence: number | null = 70): OcrPageResult {
  return {
    pageIndex: 0,
    text,
    lines: [],
    meanConfidence: confidence,
    charCount: text.replace(/\s/g, '').length,
  };
}

type StubScript = Array<{ ok: true; text: string; confidence?: number } | { ok: false; code: OcrErrorCode }>;

function engine(name: string, script: StubScript, available = true): OcrEngine & { calls: number } {
  let index = 0;
  const stub = {
    calls: 0,
    name,
    version: '1.0.0',
    capabilities: { languages: ['ar', 'en'], returnsWordBoxes: true, returnsPerWordConfidence: true, acceptsPdf: false, local: true },
    isAvailable: () => available,
    async recognize(): Promise<OcrOutcome> {
      stub.calls += 1;
      const step = script[Math.min(index, script.length - 1)];
      index += 1;
      if (step.ok) {
        return { ok: true, engine: name, engineVersion: '1.0.0', pages: [page(step.text, step.confidence ?? 70)], durationMs: 5 };
      }
      return { ok: false, engine: name, code: step.code, message: step.code, retryable: true, durationMs: 5 };
    },
  };
  return stub as unknown as OcrEngine & { calls: number };
}

const variants = [{ variant: 'original', bytes: new Uint8Array([1]), mimeType: 'image/jpeg' }];
const noSleep = { backoffMs: 0, sleep: async () => {}, random: () => 0 };

describe('stop when the read is good enough', () => {
  test('a strong first pass stops the cascade immediately', async () => {
    // 34 characters is under the default 80-char floor, so an explicit, realistic
    // floor is passed: a short but crisp receipt is a good read.
    const primary = engine('tesseract', [{ ok: true, text: 'فاتورة شيبسي 2 9.50 19.00 الإجمالي 19.00', confidence: 88 }]);
    const fallback = engine('gemini', [{ ok: true, text: 'whatever', confidence: 90 }]);
    const result = await runOcrCascade([primary, fallback], { variants, ...noSleep, charFloor: 20 });

    assert.equal(result.winner?.engine, 'tesseract');
    assert.equal(fallback.calls, 0, 'the expensive engine was called for a clean read');
    assert.equal(result.exhausted, false);
  });

  test('a weak first pass escalates to the fallback', async () => {
    const primary = engine('tesseract', [{ ok: true, text: 'xx', confidence: 20 }]);
    const fallback = engine('gemini', [{ ok: true, text: 'فاتورة كاملة فيها أصناف وأرقام كتير والإجمالي 43.00 وده نص طويل', confidence: 91 }]);
    const result = await runOcrCascade([primary, fallback], { variants, ...noSleep, charFloor: 20 });

    assert.equal(result.winner?.engine, 'gemini');
    assert.equal(primary.calls, 1);
    assert.equal(fallback.calls, 1);
  });

  test('the better primary read is not overwritten by a worse fallback', async () => {
    const primary = engine('tesseract', [{ ok: true, text: 'أصناف كتيرة جدا وإجمالي واضح 43.00 ونص طويل للمقارنة والقياس', confidence: 40 }]);
    const fallback = engine('gemini', [{ ok: true, text: 'xx', confidence: 99 }]);
    const result = await runOcrCascade([primary, fallback], { variants, ...noSleep });
    assert.equal(result.winner?.engine, 'tesseract', 'a shorter fallback read replaced a longer primary read');
  });
});

describe('retries', () => {
  test('a timeout is retried, then succeeds', async () => {
    const primary = engine('tesseract', [
      { ok: false, code: 'TIMEOUT' },
      { ok: true, text: 'فاتورة كاملة فيها أصناف وأرقام كتير والإجمالي 43.00 وده نص طويل للمقارنة', confidence: 80 },
    ]);
    const result = await runOcrCascade([primary], { variants, ...noSleep, maxAttemptsPerCall: 2 });
    assert.equal(result.exhausted, false);
    assert.equal(primary.calls, 2);
    assert.equal(result.attempts.filter(a => a.ok).length, 1);
  });

  test('a corrupt input is not retried — retrying determinism is just latency', async () => {
    const primary = engine('tesseract', [{ ok: false, code: 'CORRUPT_INPUT' }]);
    const result = await runOcrCascade([primary], { variants, ...noSleep, maxAttemptsPerCall: 5 });
    assert.equal(primary.calls, 1);
    assert.equal(result.exhausted, true);
    assert.deepEqual(result.codes, ['CORRUPT_INPUT']);
  });

  test('an unavailable engine is recorded, not thrown', async () => {
    const missing = engine('tesseract', [{ ok: false, code: 'ENGINE_UNAVAILABLE' }], false);
    const result = await runOcrCascade([missing], { variants, ...noSleep });
    assert.equal(result.exhausted, true);
    assert.ok(result.attempts.some(a => a.code === 'ENGINE_UNAVAILABLE'));
  });

  test('a run that produced no text is not a winner', async () => {
    const empty = engine('tesseract', [{ ok: true, text: '', confidence: 90 }]);
    const result = await runOcrCascade([empty], { variants, ...noSleep });
    assert.equal(result.winner, null);
    assert.equal(result.exhausted, true);
  });

  test('every attempt is recorded for the operator', async () => {
    const primary = engine('tesseract', [{ ok: false, code: 'TIMEOUT' }, { ok: false, code: 'TIMEOUT' }]);
    const result = await runOcrCascade([primary], { variants, ...noSleep, maxAttemptsPerCall: 2 });
    assert.deepEqual(result.attempts.map(a => a.attempt), [1, 2]);
    assert.ok(result.totalDurationMs >= 0);
  });
});

describe('the quality gate itself', () => {
  test('short text is not good enough however confident', () => {
    assert.equal(isGoodEnough([page('xx', 99)], 62, 80), false);
  });

  test('long text with no reported confidence passes on length alone', () => {
    const long = 'أ'.repeat(100);
    assert.equal(isGoodEnough([page(long, null)], 62, 80), true);
  });

  test('long text at low confidence does not pass', () => {
    assert.equal(isGoodEnough([page('أ'.repeat(100), 30)], 62, 80), false);
  });
});
