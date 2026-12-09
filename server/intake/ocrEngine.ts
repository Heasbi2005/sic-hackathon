/**
 * server/intake/ocrEngine.ts — the adapters, and the honest answer when there is none.
 *
 * The pure stages in `src/intake/` need an `OcrEngine`. That interface is the only
 * place a native binary or a network call is allowed, so the adapters live here,
 * next to the other server-only code.
 *
 * ## Why there is no bundled OCR engine
 *
 * Tesseract (native, needs `tesseract-ocr` + `ara.traineddata`), PaddleOCR (Python
 * runtime) and every hosted OCR are deployment decisions with real footprint:
 * native libraries, model files, licences and cold-start memory. Installing one
 * silently as a JS dependency would put tens of megabytes into the build for a
 * feature that may never run, and shipping one WITHOUT its language data produces
 * exactly the confident nonsense this feature exists to remove.
 *
 * So the engine is selected by configuration, and when nothing is configured the
 * pipeline says so precisely — `ENGINE_UNAVAILABLE` / `NOT_CONFIGURED` — instead of
 * pretending the photo was unreadable. `INTAKE_OCR_URL` points at any
 * implementation of the HTTP contract documented in `docs/intake/INVOICE_ENGINE.md`,
 * including the Tesseract service in `scripts/ocr-service.example.mjs`.
 *
 * ## What the transport guarantees
 *
 * - timeouts are real (AbortController), so a hung engine cannot hang an upload;
 * - the response is schema-checked, and a malformed one is `PROVIDER_ERROR`, not a
 *   zero-confidence success;
 * - nothing here parses invoice fields: text and geometry only.
 */

import type { OcrEngine, OcrEngineCapabilities, OcrOutcome, OcrRequest } from '../../src/intake/ocr/types';

const DEFAULT_TIMEOUT_MS = 20_000;

/** The wire shape the configured service must return. */
export interface OcrServiceResponse {
  pages: Array<{
    pageIndex: number;
    text: string;
    meanConfidence?: number | null;
    lines?: Array<{
      text: string;
      confidence?: number | null;
      box?: { x0: number; y0: number; x1: number; y1: number } | null;
      words?: Array<{
        text: string;
        confidence?: number | null;
        box?: { x0: number; y0: number; x1: number; y1: number } | null;
      }>;
    }>;
  }>;
}

/**
 * A confidence value, or null. Anything outside 0..100 is discarded rather than
 * clamped: an engine returning 140 has a bug, and clamping hides it.
 */
function cleanConfidence(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return Math.round(value * 10) / 10;
}

function cleanBox(value: unknown): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!value || typeof value !== 'object') return null;
  const box = value as Record<string, unknown>;
  const nums = [box.x0, box.y0, box.x1, box.y1].map(Number);
  if (nums.some(n => !Number.isFinite(n))) return null;
  return { x0: nums[0], y0: nums[1], x1: nums[2], y1: nums[3] };
}

/**
 * Validate an OCR service payload into the engine contract.
 * Exported for tests: the schema check is the thing that stops a malformed
 * provider response from becoming a silent zero.
 */
export function parseOcrServiceResponse(raw: unknown): OcrServiceResponse {
  if (!raw || typeof raw !== 'object') throw new Error('malformed_response');
  const pages = (raw as Record<string, unknown>).pages;
  if (!Array.isArray(pages)) throw new Error('missing_pages');
  return {
    pages: pages.map((page, index) => {
      const entry = (page ?? {}) as Record<string, unknown>;
      const lines = Array.isArray(entry.lines) ? entry.lines : [];
      return {
        pageIndex: Number.isFinite(Number(entry.pageIndex)) ? Number(entry.pageIndex) : index,
        text: typeof entry.text === 'string' ? entry.text : lines.map(line => String((line as any)?.text ?? '')).join('\n'),
        meanConfidence: cleanConfidence(entry.meanConfidence),
        lines: lines.map(line => {
          const item = (line ?? {}) as Record<string, unknown>;
          return {
            text: String(item.text ?? ''),
            confidence: cleanConfidence(item.confidence),
            box: cleanBox(item.box),
            words: Array.isArray(item.words)
              ? item.words.map(word => {
                  const w = (word ?? {}) as Record<string, unknown>;
                  return { text: String(w.text ?? ''), confidence: cleanConfidence(w.confidence), box: cleanBox(w.box) };
                })
              : undefined,
          };
        }),
      };
    }),
  };
}

export interface HttpOcrEngineConfig {
  name?: string;
  version?: string;
  url: string;
  apiKey?: string;
  timeoutMs?: number;
  /** Fetch is injectable so the adapter can be tested without a server. */
  fetchImpl?: typeof fetch;
}

/**
 * An engine that speaks the documented HTTP contract.
 *
 * The request is a single JSON POST: `{ mimeType, languages, variant, base64 }`.
 * Deliberately dumb, so a Tesseract wrapper, a PaddleOCR service or a vendor
 * gateway all look the same from here.
 */
export function createHttpOcrEngine(config: HttpOcrEngineConfig): OcrEngine {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const capabilities: OcrEngineCapabilities = {
    languages: ['ar', 'en'],
    returnsWordBoxes: true,
    returnsPerWordConfidence: true,
    acceptsPdf: false,
    local: false,
  };

  return {
    name: config.name || 'http-ocr',
    version: config.version || '1',
    capabilities,
    isAvailable: () => Boolean(config.url),
    async recognize(request: OcrRequest): Promise<OcrOutcome> {
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const doFetch = config.fetchImpl ?? fetch;
      try {
        const response = await doFetch(config.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
          },
          body: JSON.stringify({
            mimeType: request.mimeType,
            languages: request.languages,
            variant: request.variant,
            base64: Buffer.from(request.bytes).toString('base64'),
          }),
          signal: controller.signal,
        });
        const durationMs = Date.now() - started;

        if (response.status === 429) {
          return { ok: false, engine: this.name, code: 'RATE_LIMITED', message: 'rate limited', retryable: true, durationMs };
        }
        if (!response.ok) {
          return {
            ok: false,
            engine: this.name,
            code: response.status >= 500 ? 'PROVIDER_ERROR' : 'UNSUPPORTED_TYPE',
            message: `http_${response.status}`,
            retryable: response.status >= 500,
            durationMs,
          };
        }

        let parsed: OcrServiceResponse;
        try {
          parsed = parseOcrServiceResponse(await response.json());
        } catch {
          // A 200 with a body we cannot read is a provider bug. Reporting it as an
          // empty success would look like "the photo had no text".
          return { ok: false, engine: this.name, code: 'PROVIDER_ERROR', message: 'malformed_response', retryable: true, durationMs };
        }

        const pages = parsed.pages.map(page => {
          const measured = page.lines ?? [];
          /**
           * An engine may return flat text only. Turning it into one line per
           * physical row is not invention: it is the same text, split where the
           * engine already put it, so the deterministic parser can still run. The
           * resulting lines carry no boxes, and `wordsFromLines` marks their words
           * synthetic, so nothing downstream mistakes this for measured geometry.
           */
          const lines = measured.length
            ? measured.map(line => ({
                text: line.text,
                confidence: line.confidence ?? null,
                box: line.box ?? null,
                words: (line.words ?? []).map(word => ({
                  text: word.text,
                  confidence: word.confidence ?? null,
                  box: word.box ?? null,
                })),
              }))
            : page.text
                .split(/\r?\n/)
                .map(row => row.trim())
                .filter(Boolean)
                .map(row => ({ text: row, confidence: page.meanConfidence ?? null, box: null, words: [] }));

          return {
            pageIndex: page.pageIndex,
            text: page.text,
            meanConfidence: page.meanConfidence ?? null,
            charCount: page.text.replace(/\s/g, '').length,
            lines,
          };
        });
        const chars = pages.reduce((sum, page) => sum + page.charCount, 0);
        if (chars === 0) {
          return { ok: false, engine: this.name, code: 'NO_TEXT', message: 'no characters recovered', retryable: false, durationMs };
        }
        return { ok: true, engine: this.name, engineVersion: this.version, pages, durationMs };
      } catch (error: unknown) {
        const aborted = (error as { name?: string })?.name === 'AbortError';
        return {
          ok: false,
          engine: this.name,
          code: aborted ? 'TIMEOUT' : 'PROVIDER_ERROR',
          message: aborted ? 'timeout' : String((error as { message?: string })?.message ?? 'network_error').slice(0, 120),
          retryable: true,
          durationMs: Date.now() - started,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * The engines this deployment can use, in preference order (cheap → precise).
 *
 * `INTAKE_OCR_URL` is the primary; `INTAKE_OCR_FALLBACK_URL` is the independent
 * second opinion used only when the first read is weak. Both are optional and both
 * are absent by default, which is why the failure path reports
 * `ENGINE_UNAVAILABLE` rather than blaming the document.
 */
export function resolveOcrEngines(env: NodeJS.ProcessEnv = process.env): OcrEngine[] {
  const engines: OcrEngine[] = [];
  const primaryUrl = String(env.INTAKE_OCR_URL || '').trim();
  if (primaryUrl) {
    engines.push(
      createHttpOcrEngine({
        name: String(env.INTAKE_OCR_NAME || 'primary-ocr').trim(),
        version: String(env.INTAKE_OCR_VERSION || '1').trim(),
        url: primaryUrl,
        apiKey: String(env.INTAKE_OCR_API_KEY || '').trim() || undefined,
        timeoutMs: Number(env.INTAKE_OCR_TIMEOUT_MS || '') || undefined,
      }),
    );
  }
  const fallbackUrl = String(env.INTAKE_OCR_FALLBACK_URL || '').trim();
  if (fallbackUrl) {
    engines.push(
      createHttpOcrEngine({
        name: String(env.INTAKE_OCR_FALLBACK_NAME || 'fallback-ocr').trim(),
        version: String(env.INTAKE_OCR_FALLBACK_VERSION || '1').trim(),
        url: fallbackUrl,
        apiKey: String(env.INTAKE_OCR_FALLBACK_API_KEY || '').trim() || undefined,
        timeoutMs: Number(env.INTAKE_OCR_TIMEOUT_MS || '') || undefined,
      }),
    );
  }
  return engines;
}
