/**
 * src/agent/core/ids.ts — deterministic identity derivation.
 *
 * TypeScript mirror of `public.agent_uuid_from_seed()` (0001_agent_core.sql):
 *   uuid = sha256(seed) hex, then version-5 style stamping:
 *     - char 15 (index 14) forced to '5'
 *     - char 17 (index 16) mapped c→8, d→9, e→a, f→b (else unchanged)
 *
 * Used for:
 *   - principal UUIDs:  seed = `agent-user:` + AppUser.id   (e.g. USR-ADMIN-01)
 *   - tenant UUIDs:     seed = `agent-tenant:` + tenant slug
 *   - warehouse UUIDs:  seed = `agent-warehouse:` + slug (via SQL default)
 *
 * No hardcoded/default UUIDs exist anywhere; dev identity backdoors
 * (x-tenant-id / x-actor-id headers, NODE_ENV bypasses) are rejected by the
 * HTTP layer and covered by tests/agent/e2e.test.ts.
 */

import { createHash, randomBytes } from 'node:crypto';

/**
 * Derives a deterministic v5-style UUID from an arbitrary seed string.
 *
 * Mirrors `public.agent_uuid_from_seed()` (0001_agent_core.sql) EXACTLY,
 * including PostgreSQL's canonical 8-4-4-4-12 uuid rendering: the SQL builds
 * a 32-hex-digit string (version nibble '5' at position 13, RFC-4122 variant
 * nibble at position 16) and casts it to `uuid`, which PGlite/PostgreSQL then
 * re-renders in canonical group sizes. The TS mirror reproduces the same
 * 32 hex digits and renders them canonically.
 */
export function uuidFromSeed(seed: string): string {
  const h = createHash('sha256').update(seed, 'utf8').digest('hex');
  // SQL: substring(h from 17 for 1) with c→8, d→9, e→a, f→b (0-based index 16).
  const variantChar = 'cdef'.includes(h[16])
    ? { c: '8', d: '9', e: 'a', f: 'b' }[h[16]]!
    : h[16];
  // SQL: substring(h from 14 for 3) → 0-based 13..16; the literal '5' before
  // it is the version nibble; substring(h from 18 for 15) → 0-based 17..32.
  const hex32 =
    h.slice(0, 8) + //  bytes 0..8   (group 1)
    h.slice(8, 12) + //  bytes 8..12  (group 2)
    '5' +
    h.slice(13, 16) + // version nibble + 3 hex (group 3)
    variantChar +
    h.slice(17, 32); // variant + 15 hex (groups 4-5)
  if (hex32.length !== 32) {
    throw new Error(`uuidFromSeed: internal error, hex32 length ${hex32.length}`);
  }
  // PostgreSQL renders uuid as 8-4-4-4-12 over the 32 hex digits.
  return (
    hex32.slice(0, 8) +
    '-' +
    hex32.slice(8, 12) +
    '-' +
    hex32.slice(12, 16) +
    '-' +
    hex32.slice(16, 20) +
    '-' +
    hex32.slice(20, 32)
  );
}

/** Principal UUID for an app user id (e.g. `USR-ADMIN-01`). */
export function userUuid(appUserId: string): string {
  return uuidFromSeed(`agent-user:${appUserId}`);
}

/** Tenant UUID for a tenant slug. */
export function tenantUuid(slug: string): string {
  return uuidFromSeed(`agent-tenant:${slug}`);
}

/** Random hex string of `bytes` bytes (≡ `private.agent_random_hex`). */
export function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}