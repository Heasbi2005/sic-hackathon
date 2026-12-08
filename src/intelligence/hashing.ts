/**
 * src/intelligence/hashing.ts — the two hash functions the engine needs.
 *
 * ## Why two
 *
 * There are two genuinely different requirements, and using one hash for both
 * was a real defect:
 *
 * 1. **Matching within a run** — "is this stored plan the same as the one I just
 *    computed?" and "is this snapshot the same as the last one?". Both values are
 *    produced in the same process moments apart, so a fast non-cryptographic hash
 *    is adequate. These stay **synchronous** because they are used in tight,
 *    allocation-heavy paths (snapshot hashing walks every product and batch).
 *
 * 2. **Durable, auditable identity** — `decisionHash` and `artifactHash` are
 *    written to the plan record and referenced by approvals. An approval that
 *    points at a 64-bit FNV value is a weak claim: FNV is trivially collidable
 *    and says nothing about tampering. These are **SHA-256, hex**, produced by
 *    `crypto.subtle`.
 *
 * The SHA-256 functions are async. That is a deliberate trade: WebCrypto has no
 * synchronous digest, and faking one would mean either a blocking implementation
 * or a weaker hash where a strong one was requested.
 *
 * Both functions hash the *same canonical JSON* (`canonicalJson`), so the two
 * identities are computed over byte-identical input and cannot drift apart.
 */

import { canonicalJson, fnv1a64 } from './decimal';

/** Hex-encoded SHA-256 of a string, via WebCrypto. */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  let out = '';
  for (const byte of new Uint8Array(digest)) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** Async counterpart of `stableHash`, for values that must be auditable. */
export async function stableHashStrong(value: unknown): Promise<string> {
  return sha256Hex(canonicalJson(value));
}

/** Fast in-run hash (FNV-1a 64). Never use for an audit claim. */
export function stableHashFast(value: unknown): string {
  return fnv1a64(canonicalJson(value));
}
