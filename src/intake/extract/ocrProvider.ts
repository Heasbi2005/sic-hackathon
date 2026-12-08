/**
 * Vision/OCR provider seam.
 *
 * IMPORTANT — what is and is not implemented, stated plainly:
 *
 *  - The interface below is real and is what the HTTP layer calls.
 *  - A `fixture` provider is real: it returns a stored extraction, which is how
 *    the whole pipeline is tested end-to-end without a camera or a vendor.
 *  - A `text` provider is real: it parses already-extracted text (e.g. pasted
 *    from a PDF reader or produced by an external tool).
 *  - **No vendor integration is wired.** No API key exists in this environment
 *    and there is no network egress to Google Vision / Azure / OpenAI from here.
 *    When no provider is configured, `resolveOcrProvider()` returns a provider
 *    that answers `NOT_CONFIGURED` with a blocking issue. It does not pretend to
 *    read the image. This is deliberate (§22: never claim an integration works
 *    unless it is configured and tested).
 *
 * To add a real vendor later: implement `OcrProvider.extract` in a new file,
 * register it in `resolveOcrProvider()` behind an env-var check, and add a test
 * that asserts the NOT_CONFIGURED branch is gone for that key — nothing else in
 * the pipeline changes.
 */

import type { ExtractionResult } from '../types';

export interface OcrRequest {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  /** Tenant id — providers that need per-tenant quotas use it. */
  tenantId: string;
  /** BCP-47 hints; Arabic-first. */
  languages: string[];
}

export type OcrOutcome =
  | { ok: true; result: ExtractionResult }
  | { ok: false; code: 'NOT_CONFIGURED' | 'PROVIDER_ERROR' | 'UNSUPPORTED_TYPE'; message: string };

export interface OcrProvider {
  readonly name: string;
  readonly kind: 'vision' | 'text' | 'fixture' | 'none';
  /** True only when this provider can actually read a file right now. */
  readonly available: boolean;
  extract(request: OcrRequest): Promise<OcrOutcome>;
}

/** The honest default: nothing is configured, so say so. */
export const notConfiguredProvider: OcrProvider = {
  name: 'none',
  kind: 'none',
  available: false,
  async extract() {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message:
        '\u0644\u0645 \u064a\u062a\u0645 \u0631\u0628\u0637 \u062e\u062f\u0645\u0629 \u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0645\u0633\u062a\u0646\u062f\u0627\u062a. \u0627\u0631\u0641\u0639 \u0645\u0644\u0641 Excel \u0623\u0648 \u0623\u062f\u062e\u0644 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u064a\u062f\u0648\u064a\u0627\u064b.',
    };
  },
};

/**
 * A provider backed by a stored extraction. This is what tests and demos use:
 * it exercises every downstream stage with realistic data and never touches the
 * network.
 */
export function fixtureProvider(extraction: ExtractionResult): OcrProvider {
  return {
    name: `fixture:${extraction.provider}`,
    kind: 'fixture',
    available: true,
    async extract() {
      return { ok: true, result: extraction };
    },
  };
}

export interface OcrConfig {
  /** e.g. 'none' | 'fixture' | (future) 'google-vision' | 'azure-document-intelligence' */
  provider?: string;
  /** Only used to decide availability; never logged. */
  apiKey?: string;
}

/**
 * Choose the provider. Order of precedence:
 *   1. explicit config,
 *   2. a vendor whose key is present (none exist yet),
 *   3. NOT_CONFIGURED.
 */
export function resolveOcrProvider(config: OcrConfig = {}): OcrProvider {
  const requested = (config.provider || '').trim().toLowerCase();
  if (!requested || requested === 'none') return notConfiguredProvider;
  if (requested === 'fixture') {
    // A fixture provider must be given the extraction explicitly; without one
    // there is nothing to read, so configuration is still missing.
    return notConfiguredProvider;
  }
  // Any vendor name lands here until it is actually implemented AND keyed.
  return notConfiguredProvider;
}
