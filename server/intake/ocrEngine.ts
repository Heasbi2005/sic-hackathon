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

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { measuredTextHeightPx } from '../../src/intake/enhance/quality';
import { upscale, upscaleFactorFor } from '../../src/intake/enhance/operations';
import type { OcrEngine, OcrEngineCapabilities, OcrLine, OcrOutcome, OcrPageResult, OcrRequest } from '../../src/intake/ocr/types';

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Below this glyph height the model starts dropping punctuation, and a dropped decimal
 * point is a factor-of-100 error rather than a cosmetic one. Tesseract's models are
 * trained around 30–40 px; measured on a real chat-app receipt, ~13 px text lost 3 of
 * 8 decimal points, and 3x with re-sharpening recovered 2 of those 3.
 */
const MIN_OCR_TEXT_HEIGHT_PX = 28;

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
/**
 * Where the language models for this process were found, and how.
 *
 * Two shapes are possible on disk, and both must work:
 *   - **one directory** holding every `<lang>.traineddata[.gz]` (an operator's
 *     tessdata, or `TESSDATA_PREFIX`);
 *   - **one npm package per language** (`@tesseract.js-data/ara`, `.../eng`), each
 *     shipping its model inside the tarball. Those live in separate directories, so
 *     they are staged once into a single cache directory.
 */
export interface TessdataSource {
  /** Directory handed to `createWorker` as `langPath`; empty when nothing was found. */
  langPath: string;
  /** The model file chosen for each configured language. */
  files: Array<{ language: string; path: string }>;
  /** Which rule matched, so an operator can tell vendored from ambient config. */
  origin: 'env_lang_path' | 'tessdata_prefix' | 'vendored_package' | 'none';
  /** Why nothing was found, when `origin` is `none`. */
  reason: string | null;
}

const MODEL_SUFFIXES = ['.traineddata.gz', '.traineddata'] as const;

/** Every language present in `dir`, or null when even one is missing. */
function completeDir(dir: string, names: string[], exists: (path: string) => boolean) {
  const base = dir.replace(/[\\/]+$/, '');
  const files: Array<{ language: string; path: string }> = [];
  for (const language of names) {
    const found = MODEL_SUFFIXES.map(suffix => `${base}/${language}${suffix}`).find(path => exists(path));
    if (!found) return null;
    files.push({ language, path: found });
  }
  return files;
}

/** Locate an installed package's directory without importing it; null when absent. */
function resolvePackageRoot(scope: string, name: string): string | null {
  try {
    const require = createRequire(import.meta.url);
    return dirname(require.resolve(`${scope}/${name}/package.json`));
  } catch {
    return null;
  }
}

/**
 * Find language data on disk, so that reading a photograph never requires reaching
 * a CDN.
 *
 * **This was the actual defect behind "it does not read the photos."**
 * `createWorker` was called with no `langPath`, so Tesseract.js always fetched
 * `<lang>.traineddata` over the network. On a deployment with restricted egress the
 * worker fails with a bare `fetch failed`, and that was being reported as
 * `PROVIDER_ERROR` — which the user reads as "your photo is bad." It never was.
 *
 * Resolution order, most explicit first:
 *   1. `INTAKE_OCR_LANG_PATH` — an operated directory;
 *   2. `TESSDATA_PREFIX` — the conventional Tesseract variable;
 *   3. the vendored `@tesseract.js-data/<lang>` packages, staged into a cache dir.
 *
 * A directory counts only when *every* configured language is present. A partial
 * match is worse than none: Tesseract would download the remainder, and mixing a
 * local model with a network fetch is exactly the intermittency this prevents.
 */
export function resolveTessdataSource(
  languages: string[],
  env: NodeJS.ProcessEnv = process.env,
  options: { exists?: (path: string) => boolean; stage?: (files: Array<{ language: string; path: string }>) => string } = {},
): TessdataSource {
  const names = languages.length ? languages : ['ara', 'eng'];
  const exists = options.exists ?? defaultExists;

  for (const origin of ['env_lang_path', 'tessdata_prefix'] as const) {
    const dir = String(env[origin === 'env_lang_path' ? 'INTAKE_OCR_LANG_PATH' : 'TESSDATA_PREFIX'] || '').trim();
    if (!dir) continue;
    const files = completeDir(dir, names, exists);
    if (files) return { langPath: dir, files, origin, reason: null };
  }

  // Vendored packages: gather one directory per language, then stage them together.
  const perLanguage: Array<{ language: string; path: string }> = [];
  for (const language of names) {
    const root = resolvePackageRoot('@tesseract.js-data', language);
    const found = root
      ? ['4.0.0_best_int', '4.0.0', '.']
          .map(sub => MODEL_SUFFIXES.map(suffix => `${root}/${sub}/${language}${suffix}`))
          .flat()
          .find(path => exists(path))
      : undefined;
    if (!found) break;
    perLanguage.push({ language, path: found });
  }

  if (perLanguage.length === names.length) {
    const shared = completeDir(dirname(perLanguage[0].path), names, exists);
    if (shared) return { langPath: dirname(perLanguage[0].path), files: shared, origin: 'vendored_package', reason: null };
    try {
      const staged = (options.stage ?? stageModels)(perLanguage);
      if (staged) return { langPath: staged, files: perLanguage, origin: 'vendored_package', reason: null };
    } catch (error: unknown) {
      return {
        langPath: '',
        files: perLanguage,
        origin: 'none',
        reason: `stage_failed: ${String((error as { message?: string })?.message ?? error).slice(0, 80)}`,
      };
    }
  }

  return {
    langPath: '',
    files: perLanguage,
    origin: 'none',
    reason: 'no_tessdata_found',
  };
}

/**
 * Copy per-language models into one directory Tesseract can read.
 *
 * The vendored packages are separate directories, but `langPath` is a single
 * directory. Copying is deliberate: hard links and symlinks both break on some
 * volume/container combinations, and this runs once per process.
 */
function stageModels(files: Array<{ language: string; path: string }>): string {
  const target = join(tmpdir(), 'sic-intake-tessdata');
  mkdirSync(target, { recursive: true });
  for (const file of files) {
    const name = file.path.split(/[\\/]/).pop() as string;
    const destination = join(target, name);
    if (!existsSync(destination)) copyFileSync(file.path, destination);
  }
  return target;
}

function defaultExists(path: string): boolean {
  try {
    return existsSync(path);
  } catch {
    return false;
  }
}

/** Decode an image's pixel dimensions, or null. Used to scale normalised boxes back. */
async function pageHeightPx(bytes: Uint8Array): Promise<number | null> {
  try {
    const meta = await sharp(Buffer.from(bytes)).metadata();
    return meta.height ?? null;
  } catch {
    return null;
  }
}

/**
 * Enlarge the image and read it again, for text too small for the engine's model.
 *
 * Deliberately returns the *new* page rather than merging reads: two readings of the
 * same receipt cannot be reconciled digit by digit without inventing a rule for which
 * one wins, and a fabricated reconciliation is worse than a single honest low-quality
 * read that the reviewer can see and correct.
 */
async function readUpscaled(
  module: any,
  bytes: Uint8Array,
  factor: number,
  languages: string[],
  timeoutMs: number,
  langPath: string,
): Promise<OcrPageResult | null> {
  try {
    const meta = await sharp(Buffer.from(bytes)).metadata();
    if (!meta.width || !meta.height) return null;
    // A 3x enlargement of a large photo is slow and memory-hungry; cap the output.
    const capped = Math.min(factor, Math.max(1, Math.floor(2600 / Math.max(meta.width, meta.height))));
    if (capped <= 1) return null;

    const { data, info } = await sharp(Buffer.from(bytes))
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const enlarged = upscale({ width: info.width, height: info.height, data: new Uint8Array(data) }, { factor: capped });
    const encoded = await sharp(Buffer.from(enlarged.data), {
      raw: { width: enlarged.width, height: enlarged.height, channels: 1 },
    }).png().toBuffer();

    const workerErrors: unknown[] = [];
    const worker = await module.createWorker(languages.join('+'), 1, {
      gzip: true,
      langPath,
      errorHandler: (error: unknown) => workerErrors.push(error),
    });
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeoutMs),
    );
    const result: any = await Promise.race([
      worker.recognize(encoded, {}, { text: true, blocks: true }),
      timeout,
    ]);
    await stopWorker(worker);
    if (workerErrors.length) throw workerErrors[0];

    const data2 = result?.data ?? {};
    const lines = toTesseractLines(data2, collectWords(data2));
    const text = lines.length ? lines.map(line => line.text).join('\n') : String(data2.text ?? '').trim();
    if (!text.replace(/\s/g, '')) return null;
    return {
      pageIndex: 0,
      text,
      meanConfidence: cleanConfidence(typeof data2.confidence === 'number' ? data2.confidence : null),
      charCount: text.replace(/\s/g, '').length,
      lines,
    };
  } catch {
    // A failed second attempt must not turn a real (if imperfect) first read into a
    // total failure; the caller keeps the original.
    return null;
  }
}

/**
 * Stop a worker without letting a broken one hold the process open.
 *
 * `terminate()` resolves promptly after a successful read, but after a *rejected* job
 * it can take twenty seconds or never resolve at all — measured on a truncated JPEG.
 * Ignoring the promise and moving on is worse: the worker's `MessagePort` keeps the
 * event loop alive, so the process hangs instead of failing. So termination is given a
 * short budget, and if it does not take, the underlying port is closed directly.
 */
async function stopWorker(worker: any, budgetMs = 3000): Promise<void> {
  if (!worker) return;
  let timer: NodeJS.Timeout | null = null;
  const timedOut = await Promise.race([
    Promise.resolve(worker.terminate?.()).then(() => false).catch(() => false),
    new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(true), budgetMs);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (!timedOut) return;
  try {
    // The message port is the handle that keeps Node alive; closing it releases the
    // process even when the worker thread itself will not shut down.
    (worker.worker?.close ?? worker.close)?.call(worker.worker ?? worker);
  } catch {
    /* nothing further can be done, and the caller already has its outcome */
  }
}

export interface LocalTesseractConfig {
  name?: string;
  languages?: string[];
  /** Max milliseconds per page. A hung worker must not hang an upload. */
  timeoutMs?: number;
  /** Loader, injectable for tests. */
  loadModule?: () => Promise<any>;
  /**
   * Resolved language-model directory. Omitted means "resolve from the environment
   * at first use", which is what a deployment does.
   */
  langPath?: string;
  /** Where the worker may unpack models. Defaults to `langPath`. */
  cachePath?: string;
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

      // Resolve language data before starting the worker. Passing no `langPath` is
      // what made Tesseract.js reach for the CDN and fail with a bare `fetch failed`
      // when egress was restricted; that failure then read as "unreadable photo".
      const langPath = config.langPath || resolveTessdataSource(languages).langPath;
      if (!langPath) {
        return {
          ok: false,
          engine: this.name,
          code: 'ENGINE_UNAVAILABLE',
          message: 'tessdata_not_found',
          retryable: false,
          durationMs: Date.now() - started,
        };
      }

      const workerErrors: unknown[] = [];
      /**
       * `worker` is declared outside the `try` so the `finally` can always stop it.
       *
       * A rejected job leaves the worker alive — its `MessagePort` keeps the Node event
       * loop open, so a process that reads one unreadable image never exits. That was
       * invisible until the engine actually ran: the failure looked like a hung upload,
       * and in a test runner it looked like a suite that never finishes. Terminating in
       * `finally` makes a failed read terminate the same way a successful one does.
       */
      let worker: any = null;
      try {
        worker = await module.createWorker(languages.join('+'), 1, {
          gzip: true,
          langPath,
          ...(config.cachePath ? { cachePath: config.cachePath } : {}),
          /**
           * Without this handler Tesseract.js **throws inside the worker message port**
           * when a job rejects, and that throw escapes the event loop: no `try/catch`
           * around `recognize` can see it, and the process dies. On a server that means
           * one corrupt upload takes the whole request process down, which is a far
           * worse failure than a rejected photo. Collected here and raised by the
           * awaiting code instead, so the caller gets a normal `OcrOutcome`.
           */
          errorHandler: (error: unknown) => workerErrors.push(error),
        });
        const timeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), timeoutMs),
        );
        /**
         * `recognize(bytes, opts, output)` — the third argument is not optional in
         * Tesseract.js v6+. Without it every output except `text` is `null`:
         * no words, no boxes, no geometry. The adapter used to assume `data.words`
         * existed, so in v7 it returned a page with **zero lines** and the parser
         * saw a flat wall of text with every column collapsed. Asking for `blocks`
         * is what makes a column-positioned reading possible at all.
         */
        const result: any = await Promise.race([
          worker.recognize(Buffer.from(request.bytes), {}, { text: true, blocks: true }),
          timeout,
        ]);
        if (workerErrors.length) throw workerErrors[0];
        const data = result?.data ?? {};
        // Prefer the block tree (v6/v7); fall back to a flat `words` list (v5), then
        // to text-only. Never invent geometry that the engine did not report.
        const measured = toTesseractLines(data, collectWords(data));
        const text = measured.length ? measured.map(line => line.text).join('\n') : String(data.text ?? '').trim();
        const durationMs = Date.now() - started;
        if (!text.replace(/\s/g, '')) {
          return { ok: false, engine: this.name, code: 'NO_TEXT', message: 'no characters recovered', retryable: false, durationMs };
        }
        /**
         * If the read found text but the glyphs are too small for the engine's model,
         * read it again enlarged. This is the one correction that can recover a lost
         * decimal point, and it can only be decided *after* a read, because it needs a
         * measured height — an estimate taken before reading said 43 px for ~10 px
         * glyphs on the real receipt, which would have disabled the fix entirely.
         */
        const imageHeight = await pageHeightPx(request.bytes);
        const measuredHeight = measuredTextHeightPx(measured, imageHeight);
        const factor = upscaleFactorFor(measuredHeight, MIN_OCR_TEXT_HEIGHT_PX);
        if (factor > 1) {
          const enlarged = await readUpscaled(module, request.bytes, factor, languages, timeoutMs, langPath);
          // Keep whichever read recovered more characters. Never merge the two: a
          // digit-by-digit reconciliation would be an invented rule for which reading
          // wins, and the reviewer can only audit one set of boxes.
          if (enlarged && enlarged.charCount > text.replace(/\s/g, '').length) {
            return {
              ok: true,
              engine: this.name,
              engineVersion: String(module.version ?? '1'),
              pages: [enlarged],
              durationMs: Date.now() - started,
            };
          }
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
        const message = String((error as { message?: string })?.message ?? 'engine_error');
        /**
         * A worker that cannot obtain its own model never looked at the image. The
         * original code returned `PROVIDER_ERROR` for this, which the intake layer
         * surfaced as a fault in the upload — the misattribution that made "it does
         * not read the photos" so hard to diagnose. `ENGINE_UNAVAILABLE` says the
         * deployment is incomplete, which is what actually happened.
         */
        const modelFault = /fetch failed|ENOENT|traineddata|Failed to load|NetworkError/i.test(message);
        return {
          ok: false,
          engine: this.name,
          code: timedOut ? 'TIMEOUT' : modelFault ? 'ENGINE_UNAVAILABLE' : 'PROVIDER_ERROR',
          message: message.slice(0, 120),
          retryable: !modelFault,
          durationMs: Date.now() - started,
        };
      } finally {
        // Never let a worker outlive the request, and never let a stuck one stall it.
        await stopWorker(worker);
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
/**
 * Flatten whichever word list this Tesseract version produced.
 *
 * Three shapes exist in the wild: `data.words` (v5 and earlier), and v6/v7's
 * `data.blocks[].paragraphs[].lines[].words[]`. The block tree is preferred because
 * it already carries a line grouping, but it is flattened here so the one portable
 * baseline-grouping path handles both.
 */
export function collectWords(data: any): any[] {
  const direct = Array.isArray(data?.words) ? data.words : [];
  if (direct.length) return direct;
  const collected: any[] = [];
  for (const block of Array.isArray(data?.blocks) ? data.blocks : []) {
    for (const paragraph of Array.isArray(block?.paragraphs) ? block.paragraphs : []) {
      for (const line of Array.isArray(paragraph?.lines) ? paragraph.lines : []) {
        for (const word of Array.isArray(line?.words) ? line.words : []) collected.push(word);
      }
    }
  }
  return collected;
}

/** Page dimensions, from whichever field this version reports. Null when unknown. */
function pageSize(data: any, words: any[]): { width: number; height: number } {
  const direct = { width: Number(data?.width) || 0, height: Number(data?.height) || 0 };
  if (direct.width && direct.height) return direct;
  // v7 omits width/height; the block bounding box still spans the recognised region,
  // and the union of word boxes never exceeds the image, which is all normalising needs.
  let width = 0;
  let height = 0;
  for (const word of words) {
    const box = word?.bbox ?? word?.box;
    if (!box) continue;
    width = Math.max(width, Number(box.x1) || 0);
    height = Math.max(height, Number(box.y1) || 0);
  }
  return { width, height };
}

export function toTesseractLines(data: any, words: any[]): OcrLine[] {
  const { width, height } = pageSize(data, words);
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

  /**
   * Group by vertical *overlap*, not by centre distance.
   *
   * A centre-distance tolerance splits one printed row into several lines the moment
   * words differ in height — which Arabic does constantly: an ascender, a descender
   * and a diacritic push a word's centre away from its neighbours'. On the real
   * receipt this turned each row into two and three fragments, and the parser then
   * read half a row at a time. Overlap is invariant to height: two words share a line
   * when their vertical extents mostly coincide, whatever their size.
   */
  const grouped: Array<{ top: number; bottom: number; words: typeof placed }> = [];
  const withBox = placed.filter(word => word.box);
  const withoutBox = placed.filter(word => !word.box);
  const overlaps = (word: { y0: number; y1: number }, row: { top: number; bottom: number }) => {
    const shared = Math.min(word.y1, row.bottom) - Math.max(word.y0, row.top);
    const shortest = Math.min(word.y1 - word.y0, row.bottom - row.top);
    return shortest > 0 && shared / shortest >= 0.5;
  };
  for (const word of withBox) {
    const box = word.box as any;
    const row = grouped.find(entry => overlaps(box, entry));
    if (row) {
      row.words.push(word);
      row.top = Math.min(row.top, box.y0);
      row.bottom = Math.max(row.bottom, box.y1);
    } else {
      grouped.push({ top: box.y0, bottom: box.y1, words: [word] });
    }
  }

  const lines: OcrLine[] = grouped
    .sort((a, b) => (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2)
    .map(group => {
      /**
       * Words keep the engine's own order, which is *reading* order and therefore
       * already correct for Arabic (right to left). An earlier version sorted this
       * list by `x0` ascending to make the text "left to right", which reversed every
       * Arabic phrase: on the real receipt `لورو زيت ذرة 2.25 لتر` came back as
       * `لتر 2.25 ذرة زيت لورو`, so descriptions landed at the wrong end of the row and
       * the column assignment was off by a cell. Geometry is used for the box, never
       * to reorder the text.
       */
      const ordered = group.words;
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
