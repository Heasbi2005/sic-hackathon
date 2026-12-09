/**
 * src/intake/ocr/types.ts — what an OCR engine returns, and what it is allowed
 * to claim.
 *
 * Separate from `extract/visionProvider.ts` on purpose. That file answers "what
 * does this invoice say"; this one answers "what characters are on this page and
 * where". A parser can improve without replacing OCR, and OCR can be swapped
 * without re-teaching the parser — the two failure modes (bad pixels vs bad
 * layout rules) are then diagnosable separately instead of collapsing into one
 * `SOURCE_UNREADABLE`.
 *
 * Everything here is plain data: no I/O, no clock, no provider SDK. The engine
 * adapters live in `providers/` and are the only things that touch the network
 * or a native binary.
 */

/** Normalized 0..1 coordinates, origin top-left. Independent of pixel size. */
export type Box = { x0: number; y0: number; x1: number; y1: number };

export interface OcrWord {
  text: string;
  /** x-height-normalized confidence 0..100 when the engine reports one. */
  confidence: number | null;
  box: Box | null;
}

export interface OcrLine {
  text: string;
  confidence: number | null;
  box: Box | null;
  words: OcrWord[];
}

/** One engine's reading of one page. */
export interface OcrPageResult {
  /** 0-based page index. */
  pageIndex: number;
  lines: OcrLine[];
  /** Concatenated text, `\n` between lines. Kept for the existing parser path. */
  text: string;
  /** Mean token confidence 0..100, or null when the engine reports none. */
  meanConfidence: number | null;
  /** How many non-whitespace characters were recovered. */
  charCount: number;
}

export interface OcrEngineCapabilities {
  /** BCP-47-ish tags the engine was actually configured for. */
  languages: string[];
  returnsWordBoxes: boolean;
  returnsPerWordConfidence: boolean;
  /** True when the engine can read a PDF directly rather than needing rasterization. */
  acceptsPdf: boolean;
  /** True when the engine runs in-process (no network). */
  local: boolean;
}

/**
 * The provider-neutral contract. An adapter is thin: bytes in, geometry out.
 * It must not parse invoice fields, guess missing values, or calculate totals.
 */
export interface OcrEngine {
  readonly name: string;
  readonly version: string;
  readonly capabilities: OcrEngineCapabilities;
  /** True only when this engine can actually run right now in this deployment. */
  isAvailable(): boolean | Promise<boolean>;
  recognize(request: OcrRequest): Promise<OcrOutcome>;
}

export interface OcrRequest {
  bytes: Uint8Array;
  mimeType: string;
  /** Which preprocessing variant these bytes are, so results can be compared. */
  variant: string;
  languages: string[];
  /** AbortSignal support is optional; engines that cannot honour it ignore it. */
  signal?: AbortSignal;
}

export type OcrErrorCode =
  | 'ENGINE_UNAVAILABLE'
  | 'UNSUPPORTED_TYPE'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'PROVIDER_ERROR'
  | 'NO_TEXT'
  | 'CORRUPT_INPUT';

export type OcrOutcome =
  | { ok: true; engine: string; engineVersion: string; pages: OcrPageResult[]; durationMs: number }
  | { ok: false; engine: string; code: OcrErrorCode; message: string; retryable: boolean; durationMs: number };

/** True when a failure is worth retrying with backoff rather than re-uploading. */
export function isRetryable(code: OcrErrorCode): boolean {
  return code === 'TIMEOUT' || code === 'RATE_LIMITED' || code === 'PROVIDER_ERROR';
}
