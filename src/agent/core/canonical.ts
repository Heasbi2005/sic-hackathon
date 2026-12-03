/**
 * src/agent/core/canonical.ts — deterministic canonical JSON + payload hashing.
 *
 * TypeScript mirror of the SQL side (`public.agent_canonical_json`,
 * `public.agent_payload_hash`, `private.agent_utf16_sort_key`) from
 * 0001_agent_core.sql. Byte-for-byte parity is a hard requirement: the
 * `payload_hash` computed here is sent to `agent_execute_proposal` as
 * `p_request_hash`, and the server re-derives it from the STORED params —
 * any divergence would break binding checks (45004) or idempotency (45001).
 *
 * Rules (mirrored from SQL):
 *  - object keys sorted by UTF-16 code-point sequence (≡ agent_utf16_sort_key)
 *  - no whitespace anywhere
 *  - strings escaped exactly like `public.agent_json_string` (no \u00XX for
 *    anything ≥ 0x20 except the two mandatory escapes; control chars via
 *    lowercase-hex \u00xx)
 *  - decimal-looking string VALUES are normalised first (≡ the `^-?(0|[1-9]...`
 *    branch in agent_canonical_json) — "3.00" and "3.0" therefore hash the same
 *  - numbers are normalised decimal text (JSON parse of numeric literals is
 *    avoided upstream: params are built from strings only)
 *
 * Known-answer vector (asserted in tests/agent/canonical-parity.test.ts):
 *   {"a":[1,2],"b":"3"} → sha256 7d979b981c872177b1a620349c82c3e45f5d002941bf19ef510133bedb8a5ced
 */

import { createHash } from 'node:crypto';
import { normalizeDecimalText } from './decimal.ts';

/** JSON values as they may appear in tool params (strings/numbers/bools/null/arrays/objects). */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const DECIMAL_STRING_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;

/**
 * UTF-16 code-point sort key (≡ `private.agent_utf16_sort_key` + `COLLATE "C"`).
 * JS `String.prototype.codePointAt` iterates by code point; SQL iterates by
 * UTF-16 code unit and emits surrogate pairs for cp ≥ 0x10000. The emitted
 * hex strings are identical for both because SQL's pair equals the two
 * surrogate code units JS would emit individually.
 */
export function utf16SortKey(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x10000) {
      const hi = Math.floor((cp - 0x10000) / 0x400) + 0xd800;
      const lo = ((cp - 0x10000) % 0x400) + 0xdc00;
      out += hi.toString(16).padStart(4, '0') + lo.toString(16).padStart(4, '0');
    } else {
      out += cp.toString(16).padStart(4, '0');
    }
  }
  return out;
}

/** Escape a string exactly like `public.agent_json_string` (lowercase hex!). */
export function jsonString(s: string): string {
  let out = '"';
  for (const ch of s) {
    // Iterate by CODE POINT (for…of): a well-formed astral character yields
    // one cp ≥ 0x10000 and is emitted as-is (SQL does the same via substr).
    const cp = ch.codePointAt(0)!;
    // Lone surrogates are not valid UTF-8/JSON: SQL rejects them at jsonb
    // parse time, so we fail loudly instead of emitting replacement chars.
    if (cp >= 0xd800 && cp <= 0xdfff) {
      throw new Error(`canonicalJson: lone surrogate U+${cp.toString(16)} is not JSON-serialisable`);
    }
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (cp === 8) out += '\\b';
    else if (cp === 9) out += '\\t';
    else if (cp === 10) out += '\\n';
    else if (cp === 12) out += '\\f';
    else if (cp === 13) out += '\\r';
    else if (cp < 32) out += '\\u' + cp.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

/**
 * Canonical JSON text of a value (≡ `public.agent_canonical_json`).
 * `undefined` and function/symbol values are rejected — params must be plain
 * JSON (the SQL layer would reject them as non-jsonb anyway).
 */
export function canonicalJson(value: JsonValue): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return (value as boolean) ? 'true' : 'false';
  if (t === 'number') {
    const num = value as number;
    if (!Number.isFinite(num)) {
      throw new Error('canonicalJson: NaN/Infinity are not JSON values');
    }
    // JSON numeric literals reaching here were produced by JSON.stringify of a
    // double; re-render them through the decimal grammar so the output matches
    // the SQL normalisation. Integer-valued doubles are exact; fractional
    // doubles are rendered with enough precision to round-trip.
    return normalizeDecimalText(renderNumber(num));
  }
  if (t === 'string') {
    const str = value as string;
    // ≡ SQL: `if s ~ '^-?(0|[1-9][0-9]*)(\.[0-9]+)?$' then normalise`.
    // Identifier-like strings ("00123", "PRD-001") are NEVER coerced.
    if (DECIMAL_STRING_RE.test(str)) return jsonString(normalizeDecimalText(str));
    return jsonString(str);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(assertJson(v))).join(',') + ']';
  }
  if (t === 'object') {
    const obj = value as Record<string, JsonValue>;
    const keys = Object.keys(obj).sort((a, b) => {
      const ka = utf16SortKey(a);
      const kb = utf16SortKey(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return (
      '{' +
      keys
        .map((k) => `${jsonString(k)}:${canonicalJson(assertJson(obj[k]))}`)
        .join(',') +
      '}'
    );
  }
  throw new Error(`canonicalJson: unsupported type ${t}`);
}

/** sha256 hex of the canonical JSON text (≡ `public.agent_payload_hash`). */
export function payloadHash(value: JsonValue): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

/** Rejects values that cannot be represented in canonical JSON. */
function assertJson(v: unknown): JsonValue {
  if (
    v === null ||
    typeof v === 'string' ||
    typeof v === 'boolean' ||
    (typeof v === 'number' && Number.isFinite(v)) ||
    Array.isArray(v) ||
    (typeof v === 'object' && v !== null && Object.getPrototypeOf(v) !== null &&
      (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null))
  ) {
    return v as JsonValue;
  }
  throw new Error(`canonicalJson: value of type ${typeof v} is not JSON-serialisable`);
}

/** Renders a JS number as a canonical decimal string (no exponent). */
function renderNumber(n: number): string {
  if (Number.isInteger(n)) return String(n);
  // Fractional: use the shortest round-trip representation, then expand any
  // exponent manually so the decimal grammar is satisfied.
  let s = String(n);
  const m = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(s);
  if (m) {
    const [, sign, int, frac = '', expStr] = m;
    const exp = parseInt(expStr, 10);
    const digits = int + frac;
    let pointFromRight = frac.length - exp;
    if (pointFromRight < 0) {
      return `${sign}${digits}${'0'.repeat(-pointFromRight)}`;
    }
    if (pointFromRight > digits.length) {
      return `${sign}0.${'0'.repeat(pointFromRight - digits.length)}${digits}`;
    }
    const intOut = digits.slice(0, digits.length - pointFromRight);
    const fracOut = digits.slice(digits.length - pointFromRight).replace(/0+$/, '');
    return `${sign}${intOut}${fracOut ? `.${fracOut}` : ''}`;
  }
  return s;
}