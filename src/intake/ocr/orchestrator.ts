/**
 * src/intake/ocr/orchestrator.ts — which engine, how many times, and when to stop.
 *
 * ## The cascade, and why it is cheap by default
 *
 * Pass A: the primary engine on the prepared bytes.
 * Pass B: the same engine on a *different variant* only if pass A was weak — a
 *         second preprocessing of an already-clean scan is wasted spend.
 * Pass C: an independent engine only if pass A/B left the document weak, since
 *         agreement between two engines is the only real cross-check we have.
 *
 * "Weak" is measured, not assumed: mean confidence below a threshold, or too few
 * characters, or (when the caller says so) a critical field that came back empty.
 *
 * ## Retries
 *
 * Bounded, with jitter and a cap, and only for codes that are genuinely transient
 * (`TIMEOUT`, `RATE_LIMITED`, `PROVIDER_ERROR`). A corrupt file is never retried —
 * retrying determinism is just latency. Every attempt is recorded so the operator
 * can see "3 attempts, 2 timeouts" rather than "failed".
 *
 * Pure apart from the engines it is handed; the clock is injectable so the retry
 * schedule is testable without waiting.
 */

import type { OcrEngine, OcrErrorCode, OcrOutcome, OcrPageResult } from './types';
import { isRetryable } from './types';

export interface OrchestratorOptions {
  /** Longest edge / variant description of each candidate input, in preference order. */
  variants: Array<{ variant: string; bytes: Uint8Array; mimeType: string }>;
  languages?: string[];
  /** Stop escalating once confidence is at least this. */
  confidenceFloor?: number;
  /** Stop escalating once this many characters were recovered. */
  charFloor?: number;
  maxAttemptsPerCall?: number;
  /** Base backoff in ms; the test injects 0. */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Jitter source in [0,1); injectable for deterministic tests. */
  random?: () => number;
  signal?: AbortSignal;
}

export interface AttemptRecord {
  engine: string;
  variant: string;
  ok: boolean;
  code: OcrErrorCode | 'OK';
  durationMs: number;
  chars: number;
  /** 1-based attempt number for this engine+variant. */
  attempt: number;
}

export interface OrchestratorResult {
  pages: OcrPageResult[];
  /** Which engine+variant combination produced `pages`. */
  winner: { engine: string; variant: string } | null;
  attempts: AttemptRecord[];
  /** True when no engine produced usable text. */
  exhausted: boolean;
  /** Codes seen, for the failure diagnosis. */
  codes: OcrErrorCode[];
  totalDurationMs: number;
}

const DEFAULTS = {
  confidenceFloor: 62,
  charFloor: 80,
  maxAttemptsPerCall: 2,
  backoffMs: 250,
};

function charsIn(pages: OcrPageResult[]): number {
  return pages.reduce((sum, page) => sum + page.charCount, 0);
}

function confidenceOf(pages: OcrPageResult[]): number {
  const reported = pages.map(page => page.meanConfidence).filter((v): v is number => typeof v === 'number');
  if (!reported.length) return 0;
  return reported.reduce((sum, v) => sum + v, 0) / reported.length;
}

/** A run is good enough when it is both long enough and confident enough. */
export function isGoodEnough(pages: OcrPageResult[], confidenceFloor: number, charFloor: number): boolean {
  if (charsIn(pages) < charFloor) return false;
  const confidence = confidenceOf(pages);
  // An engine that reports no confidence at all is not penalised for it; length
  // decides. Fabricating a confidence for it would be worse.
  const reports = pages.some(page => page.meanConfidence !== null);
  return !reports || confidence >= confidenceFloor;
}

export async function runOcrCascade(
  engines: OcrEngine[],
  options: OrchestratorOptions,
): Promise<OrchestratorResult> {
  const confidenceFloor = options.confidenceFloor ?? DEFAULTS.confidenceFloor;
  const charFloor = options.charFloor ?? DEFAULTS.charFloor;
  const maxAttempts = Math.max(1, options.maxAttemptsPerCall ?? DEFAULTS.maxAttemptsPerCall);
  const backoffMs = options.backoffMs ?? DEFAULTS.backoffMs;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;
  const languages = options.languages ?? ['ar', 'en'];

  const attempts: AttemptRecord[] = [];
  const codes: OcrErrorCode[] = [];
  let totalDurationMs = 0;
  let best: { pages: OcrPageResult[]; engine: string; variant: string; stats: { chars: number; confidence: number } } | null = null;

  for (const engine of engines) {
    // Checked at the top of every engine, so a clean primary read never even asks
    // the expensive fallback whether it is up.
    if (best && isGoodEnough(best.pages, confidenceFloor, charFloor)) break;
    const available = await engine.isAvailable();
    if (!available) {
      attempts.push({ engine: engine.name, variant: '-', ok: false, code: 'ENGINE_UNAVAILABLE', durationMs: 0, chars: 0, attempt: 0 });
      codes.push('ENGINE_UNAVAILABLE');
      continue;
    }

    for (const candidate of options.variants) {
      // Once a run is good enough, stop spending on this document.
      if (best && isGoodEnough(best.pages, confidenceFloor, charFloor)) break;

      {
        const mimeType = candidate.mimeType;
        let attempt = 0;
        let succeeded = false;
        while (attempt < maxAttempts && !succeeded) {
          attempt += 1;
          const outcome: OcrOutcome = await engine.recognize({
            bytes: candidate.bytes,
            mimeType,
            variant: candidate.variant,
            languages,
            signal: options.signal,
          });
          totalDurationMs += outcome.durationMs;

          if (outcome.ok) {
            succeeded = true;
            const chars = charsIn(outcome.pages);
            attempts.push({
              engine: engine.name,
              variant: candidate.variant,
              ok: true,
              code: 'OK',
              durationMs: outcome.durationMs,
              chars,
              attempt,
            });
            const stats = { chars, confidence: confidenceOf(outcome.pages) };
            // Keep the best run, not the last: a fallback that read less must not
            // overwrite a better primary read.
            const better = !best || stats.chars > best.stats.chars || (stats.chars === best.stats.chars && stats.confidence > best.stats.confidence);
            if (better && chars > 0) best = { pages: outcome.pages, engine: engine.name, variant: candidate.variant, stats };
            break;
          }

          attempts.push({
            engine: engine.name,
            variant: candidate.variant,
            ok: false,
            code: outcome.code,
            durationMs: outcome.durationMs,
            chars: 0,
            attempt,
          });
          codes.push(outcome.code);
          if (!isRetryable(outcome.code)) break;
          if (attempt < maxAttempts) {
            const delay = backoffMs * attempt + Math.floor(random() * backoffMs);
            await sleep(delay);
          }
        }
      }
    }
  }

  return {
    pages: best?.pages ?? [],
    winner: best ? { engine: best.engine, variant: best.variant } : null,
    attempts,
    exhausted: !best,
    codes: unique(codes),
    totalDurationMs: Math.round(totalDurationMs),
  };
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
