/**
 * server/intake/ocrEngine.ts — the adapters, and the honest answer when there is none.
 *
 * The pure stages in `src/intake/` need an `OcrEngine`. That interface is the only
 * place a native binary or a network call is allowed, so the adapters live here,
 * next to the other server-only code.
 *
 * ## Two adapters, one contract
 *
 *  - **`local`** loads `tesseract.js` in-process (an optional dependency, like
 *    `sharp`). It needs language data, so it reports `ENGINE_UNAVAILABLE` with the
 *    missing pieces rather than returning empty text.
 *  - **`http`** speaks one small JSON contract to any service that implements it
 *    (`scripts/ocr-service.example.mjs` is a reference Tesseract service). This is
 *    how a deployment runs OCR without shipping a multi-megabyte model with the app.
 *
 * `INTAKE_OCR_ENGINE` selects the primary (`auto` prefers `local`, then `http`),
 * and `INTAKE_OCR_FALLBACK_URL` adds an independent second opinion.
 *
 * ## What the transport guarantees
 *
 * - timeouts are real (AbortController), so a hung engine cannot hang an upload;
 * - every response is schema-checked, and a malformed one is `PROVIDER_ERROR`, not a
 *   zero-confidence success;
 * - no adapter parses invoice fields: text and geometry only.
 */

import path from 'node:path';
import type { OcrEngine, OcrEngineCapabilities, OcrLine, OcrOutcome, OcrRequest } from '../../src/intake/ocr/types';

const DEFAULT_TIMEOUT_MS = 20_000;

/** The wire shape a configured HTTP service must return. */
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
 * Exported for tests: the schema check is what stops a malformed provider response
 * from becoming a silent zero.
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

/**
 * Turn a parsed payload into `OcrPageResult`s.
 *
 * An engine may return flat text only. Splitting it into one line per physical row
 * is not invention: it is the same text, split where the engine already put it, so
 * the deterministic parser can still run. Those lines carry no boxes, and
 * `wordsFromLines` marks their words synthetic, so nothing downstream mistakes this
 * for measured geometry.
 */
function toPages(parsed: OcrServiceResponse) {
  return parsed.pages.map(page => {
    const measured = page.lines ?? [];
    const lines: OcrLine[] = measured.length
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

        const pages = toPages(parsed);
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
 * The in-process Tesseract engine.
 *
 * `tesseract.js` is loaded through a variable specifier, exactly like `sharp`: it is
 * an optional dependency, and a build without it must still run — the cascade then
 * falls through to the HTTP engine, and if there is none either, the failure is
 * reported as `ENGINE_UNAVAILABLE` rather than as an unreadable document.
 *
 * ## Why minified and pixel boxes
 *
 * Tesseract returns boxes in the coordinates of the image it was given. The contract
 * wants 0..1, so the page dimensions come back from the worker and are used to
 * normalise. Doing this here (not in the parser) keeps `src/intake` free of the
 * notion that engines have different coordinate systems.
 */
export interface LocalTesseractConfig {
  name?: string;
  languages?: string[];
  /** Max milliseconds per page. A hung worker must not hang an upload. */
  timeoutMs?: number;
  /** Loader, injectable for tests. */
  loadModule?: () => Promise<any>;
}

export function createLocalTesseractEngine(config: LocalTesseractConfig = {}): OcrEngine & {
  /** Diagnostic state, for the intake status endpoint and the ops log. */
  detail: () => Promise<{ loaded: boolean; reason: string | null; languages: string[] }>;
} {
  const languages = config.languages?.length ? config.languages : ['ara', 'eng'];
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const capabilities: OcrEngineCapabilities = {
    languages: ['ar', 'en'],
    returnsWordBoxes: true,
    returnsPerWordConfidence: true,
    acceptsPdf: false,
    local: true,
  };

  const load = async (): Promise<{ module: any | null; reason: string | null }> => {
    try {
      if (config.loadModule) return { module: await config.loadModule(), reason: null };
      const moduleName = 'tesseract.js';
      const mod: any = await import(/* @vite-ignore */ moduleName);
      return { module: mod?.default ?? mod, reason: null };
    } catch (error: unknown) {
      const message = String((error as { message?: string })?.message ?? 'module_not_found');
      return {
        module: null,
        reason: /Cannot find module|MODULE_NOT_FOUND/i.test(message) ? 'tesseract_js_not_installed' : message.slice(0, 120),
      };
    }
  };

  let cached: { module: any | null; reason: string | null } | null = null;
  const resolve = async () => {
    if (!cached) cached = await load();
    return cached;
  };

  return {
    name: config.name || 'tesseract',
    version: '1',
    capabilities,
    detail: async () => {
      const { module, reason } = await resolve();
      return { loaded: Boolean(module), reason, languages };
    },
    isAvailable: async () => Boolean((await resolve()).module),
    async recognize(request: OcrRequest): Promise<OcrOutcome> {
      const started = Date.now();
      const { module, reason } = await resolve();
      if (!module) {
        // Not a document problem: the deployment is missing its engine.
        return {
          ok: false,
          engine: this.name,
          code: 'ENGINE_UNAVAILABLE',
          message: reason ?? 'engine_not_installed',
          retryable: false,
          durationMs: Date.now() - started,
        };
      }
      if (!/^image\/(jpeg|jpg|png|webp|bmp)$/i.test(request.mimeType)) {
        return { ok: false, engine: this.name, code: 'UNSUPPORTED_TYPE', message: request.mimeType, retryable: false, durationMs: Date.now() - started };
      }

      let worker: any;
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      try {
        const trainedDataPath = process.env.INTAKE_OCR_LANG_PATH || path.join(process.cwd(), 'node_modules/.cache/tesseract-data');
        worker = await module.createWorker(languages.join('+'), 1, {
          gzip: true,
          langPath: trainedDataPath,
          // Tesseract.js otherwise throws rejected job messages as uncaught errors.
          errorHandler: () => {},
        });
        const timeout = new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeoutMs);
        });
        const result: any = await Promise.race([
          worker.recognize(Buffer.from(request.bytes)),
          timeout,
        ]);
        const data = result?.data ?? {};
        const measured = toTesseractLines(data, Array.isArray(data.words) ? data.words : []);
        const text = measured.length ? measured.map(line => line.text).join('\n') : String(data.text ?? '').trim();
        const durationMs = Date.now() - started;
        if (!text.replace(/\s/g, '')) {
          return { ok: false, engine: this.name, code: 'NO_TEXT', message: 'no characters recovered', retryable: false, durationMs };
        }
        return {
          ok: true,
          engine: this.name,
          engineVersion: String(module.version ?? '1'),
          pages: [
            {
              pageIndex: 0,
              text,
              meanConfidence: cleanConfidence(typeof data.confidence === 'number' ? data.confidence : null),
              charCount: text.replace(/\s/g, '').length,
              lines: measured,
            },
          ],
          durationMs,
        };
      } catch (error: unknown) {
        const timedOut = (error as { name?: string })?.name === 'TimeoutError';
        return {
          ok: false,
          engine: this.name,
          code: timedOut ? 'TIMEOUT' : 'PROVIDER_ERROR',
          message: String((error as { message?: string })?.message ?? 'engine_error').slice(0, 120),
          retryable: true,
          durationMs: Date.now() - started,
        };
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        // Always release the worker, including malformed inputs and timeouts.
        Promise.resolve(worker?.terminate?.()).catch(() => {});
      }
    },
  };
}

/**
 * Group Tesseract's flat word list into lines, and normalise boxes to 0..1.
 *
 * Tesseract's `data.lines` is available in newer versions but is not guaranteed;
 * grouping words by baseline is the portable path, and it is the same algorithm the
 * reference service uses. Words without a box keep their text and get no geometry —
 * never an invented position.
 */
export function toTesseractLines(data: any, words: any[]): OcrLine[] {
  const width = Number(data?.width) || 0;
  const height = Number(data?.height) || 0;
  const normalise = (box: any) => {
    if (!width || !height || !box) return null;
    const x0 = Number(box.x0);
    const y0 = Number(box.y0);
    const x1 = Number(box.x1);
    const y1 = Number(box.y1);
    if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
    return {
      x0: Math.max(0, Math.min(1, x0 / width)),
      y0: Math.max(0, Math.min(1, y0 / height)),
      x1: Math.max(0, Math.min(1, x1 / width)),
      y1: Math.max(0, Math.min(1, y1 / height)),
    };
  };

  const placed = (words ?? [])
    .filter(word => String(word?.text ?? '').trim())
    .map(word => ({
      text: String(word.text).trim(),
      confidence: cleanConfidence(word.confidence),
      box: normalise(word.bbox),
    }));
  if (!placed.length) return [];

  const grouped: Array<{ centre: number; words: typeof placed }> = [];
  const withBox = placed.filter(word => word.box);
  const withoutBox = placed.filter(word => !word.box);
  for (const word of withBox) {
    const centre = ((word.box as any).y0 + (word.box as any).y1) / 2;
    const tolerance = 0.012;
    const group = grouped.find(entry => Math.abs(entry.centre - centre) <= tolerance);
    if (group) {
      group.words.push(word);
      group.centre = (group.centre * (group.words.length - 1) + centre) / group.words.length;
    } else {
      grouped.push({ centre, words: [word] });
    }
  }

  const lines: OcrLine[] = grouped
    .sort((a, b) => a.centre - b.centre)
    .map(group => {
      const ordered = [...group.words].sort((a, b) => (a.box as any).x0 - (b.box as any).x0);
      const confidences = ordered.map(word => word.confidence).filter((value): value is number => value !== null);
      return {
        text: ordered.map(word => word.text).join(' '),
        confidence: confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : null,
        box: {
          x0: Math.min(...ordered.map(word => (word.box as any).x0)),
          y0: Math.min(...ordered.map(word => (word.box as any).y0)),
          x1: Math.max(...ordered.map(word => (word.box as any).x1)),
          y1: Math.max(...ordered.map(word => (word.box as any).y1)),
        },
        words: ordered,
      };
    });

  // Words the engine could not place still belong to the page's text; append them as
  // one unpositioned line rather than dropping them silently.
  if (withoutBox.length) {
    lines.push({
      text: withoutBox.map(word => word.text).join(' '),
      confidence: null,
      box: null,
      words: withoutBox,
    });
  }
  return lines;
}

/** The engine descriptions this deployment could use, for status reporting. */
export interface EngineStatus {
  name: string;
  kind: 'local' | 'http';
  available: boolean;
  /** Why it is unavailable, in a form support can act on. */
  reason: string | null;
  languages: string[];
}

/**
 * The engines this deployment can use, in preference order (cheap → precise).
 *
 * Selection:
 *   - `INTAKE_OCR_ENGINE=local|http|auto` — `auto` (default) prefers in-process
 *     Tesseract, then a configured URL;
 *   - `INTAKE_OCR_URL` — an HTTP engine, primary or fallback;
 *   - `INTAKE_OCR_FALLBACK_URL` — an independent second opinion, tried only when the
 *     first read is weak.
 *
 * Absent configuration means an empty list, and the caller must report that honestly
 * rather than blaming the document.
 */
export function resolveOcrEngines(env: NodeJS.ProcessEnv = process.env, options: { loadModule?: () => Promise<any> } = {}): OcrEngine[] {
  const requested = String(env.INTAKE_OCR_ENGINE || 'auto').trim().toLowerCase();
  const timeoutMs = Number(env.INTAKE_OCR_TIMEOUT_MS || '') || undefined;
  const languages = String(env.INTAKE_OCR_LANG || 'ara+eng')
    .split('+')
    .map(entry => entry.trim())
    .filter(Boolean);

  const engines: OcrEngine[] = [];
  const primaryUrl = String(env.INTAKE_OCR_URL || '').trim();
  const fallbackUrl = String(env.INTAKE_OCR_FALLBACK_URL || '').trim();

  const local = () =>
    createLocalTesseractEngine({
      name: String(env.INTAKE_OCR_NAME || 'tesseract').trim() || 'tesseract',
      languages,
      timeoutMs,
      ...(options.loadModule ? { loadModule: options.loadModule } : {}),
    });
  const http = (url: string, name: string) =>
    createHttpOcrEngine({
      name,
      version: String(env.INTAKE_OCR_VERSION || '1').trim(),
      url,
      apiKey: String(env.INTAKE_OCR_API_KEY || '').trim() || undefined,
      timeoutMs,
    });

  if (requested === 'local') {
    engines.push(local());
    if (fallbackUrl) engines.push(http(fallbackUrl, String(env.INTAKE_OCR_FALLBACK_NAME || 'fallback-ocr')));
  } else if (requested === 'http') {
    if (primaryUrl) engines.push(http(primaryUrl, String(env.INTAKE_OCR_NAME || 'primary-ocr')));
    if (fallbackUrl) engines.push(http(fallbackUrl, String(env.INTAKE_OCR_FALLBACK_NAME || 'fallback-ocr')));
  } else {
    // auto: in-process first (no network, no per-call cost), then configured URLs.
    engines.push(local());
    if (primaryUrl) engines.push(http(primaryUrl, String(env.INTAKE_OCR_NAME || 'primary-ocr')));
    if (fallbackUrl) engines.push(http(fallbackUrl, String(env.INTAKE_OCR_FALLBACK_NAME || 'fallback-ocr')));
  }
  return engines;
}

/**
 * What the deployment can actually do right now, for the intake status endpoint.
 *
 * This exists because "the feature is configured but silent" was one of the original
 * complaints: an operator should be able to ask the server whether it can read a
 * photo, without uploading one.
 */
export async function describeOcrEngines(
  env: NodeJS.ProcessEnv = process.env,
  options: { loadModule?: () => Promise<any> } = {},
): Promise<{ engines: EngineStatus[]; anyAvailable: boolean }> {
  const engines = resolveOcrEngines(env, options);
  const statuses: EngineStatus[] = [];
  for (const engine of engines) {
    let available = false;
    let reason: string | null = null;
    try {
      available = await engine.isAvailable();
      if (!available) {
        const detail = (engine as unknown as { detail?: () => Promise<{ reason: string | null }> }).detail;
        reason = detail ? (await detail()).reason : 'unavailable';
      }
    } catch (error: unknown) {
      reason = String((error as { message?: string })?.message ?? 'probe_failed').slice(0, 120);
    }
    statuses.push({
      name: engine.name,
      kind: engine.capabilities.local ? 'local' : 'http',
      available,
      reason,
      languages: engine.capabilities.languages,
    });
  }
  return { engines: statuses, anyAvailable: statuses.some(status => status.available) };
}
