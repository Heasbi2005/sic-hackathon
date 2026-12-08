/**
 * src/agent/gate/numericGuard.ts — "no ungrounded number" enforcement.
 *
 * The product promise is that the assistant explains decisions the
 * deterministic engine made; it must never author an inventory quantity, price,
 * money amount or day count itself. A prompt instruction is not enforcement, so
 * this module checks the finished answer against the numbers that actually came
 * back from tools in the same run.
 *
 * Design rules (deliberately conservative about what counts as a *claim*):
 *   - only standalone numeric tokens are compared; fragments inside identifiers
 *     (`act-9f2a`, `SKU-1042`) are ignored,
 *   - ISO dates and times are stripped, and bare 4-digit years (1900–2099) are
 *     ignored so "في 2026" is not a finding,
 *   - line-start ordinals ("1.", "2)") are ignored: they are enumeration,
 *   - a number is grounded when some tool number equals it at the precision the
 *     answer displays, so rounding 616.7 to 617 is allowed but inventing 617 is
 *     not,
 *   - the check is pure and synchronous so it can be unit-tested and can never
 *     throw inside the run loop.
 *
 * This is a detection layer. It does not rewrite text.
 */

import type { ReadEnvelope, ProposalEnvelope } from '../core/types.ts';

export interface NumericFinding {
  /** The raw token as it appeared in the answer. */
  raw: string;
  /** Parsed canonical value. */
  value: number;
  /** Number of decimals shown, which defines the tolerance used. */
  decimals: number;
}

export interface NumericGuardResult {
  ok: boolean;
  /** Numbers in the answer that no tool result supports. */
  ungrounded: NumericFinding[];
  /** How many numbers were checked (for observability). */
  checked: number;
  /** How many distinct grounded values were available. */
  grounded: number;
}

const ISO_DATE = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;
/**
 * Identifiers containing letters either side of the digits (`act-9f2a11`,
 * `SKU-1042`). Deliberately restricted to Arabic *letters* (U+0621–U+064A) and
 * not the whole U+0600–U+06FF block: that block also contains the Arabic comma
 * (U+060C) and semicolon used as punctuation, and including them made
 * "7.78،" look like an identifier and silently dropped a real price claim.
 */
const IDENTIFIER = /[A-Za-z\u0621-\u064A][\w\u0621-\u064A.-]*\d[\w\u0621-\u064A.-]*|\d[\w\u0621-\u064A.-]*[A-Za-z\u0621-\u064A]/g;
/** Line-start ordinals: "1.", "2)", "3-". */
const ORDINAL = /^[ \t]*[(\[]?\d{1,2}[.)\]\-–]?(?:[ \t]|$)/gm;
/** "December 8" / "8 December" are dates, not quantities. */
const ENGLISH_MONTH = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b\.?[ \t]*\d{1,2}\b|\b\d{1,2}[ \t]+(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/gi;
/**
 * Arabic definite article applied to a count: "ال 3 منتجات" / "الـ2" means
 * "the 3 products". Without this the article is invisible and the count is
 * reported as an ungrounded claim.
 */
const ARABIC_ARTICLE_COUNT = /ال[ \t\u0640]*\d+(?:\.\d+)?/g;
/** A standalone number, optionally signed/grouped/decimal and optionally a percentage. */
const NUMBER = /-?\d{1,3}(?:[,_٬]\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?\s*%?/g;

function roundTo(value: number, decimals: number): number {
  if (decimals <= 0) return Math.round(value);
  const scale = 10 ** Math.min(decimals, 12);
  return Math.round(value * scale) / scale;
}

function toNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,_٬%\s]/g, '');
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function decimalsOf(raw: string): number {
  const match = raw.replace(/[,_٬%\s]/g, '').match(/\.(\d+)$/);
  return match ? match[1].length : 0;
}

/**
 * Collects every number reachable from tool results.
 *
 * Numeric strings are included (the adapters return decimals as strings to
 * avoid precision loss), and so are the numbers inside key names only when the
 * value is itself numeric — never from arbitrary prose.
 */
export function groundedNumbers(
  reads: readonly ReadEnvelope[],
  proposals: readonly ProposalEnvelope[] = [],
): Set<number> {
  const out = new Set<number>();
  const seen = new Set<unknown>();

  const visit = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || value === undefined) return;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out.add(value);
      return;
    }
    if (typeof value === 'string') {
      // Only strings that are *entirely* numeric count as data. Prose cannot
      // launder a number into the grounded set.
      const trimmed = value.trim();
      if (trimmed && trimmed.length <= 24 && /^-?\d+(?:[.,]\d+)?\s*%?$/.test(trimmed)) {
        const parsed = toNumber(trimmed);
        if (parsed !== null) out.add(parsed);
      }
      return;
    }
    if (typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const item of Object.values(value as Record<string, unknown>)) visit(item, depth + 1);
  };

  for (const read of reads) visit(read.result, 0);
  for (const proposal of proposals) {
    visit(proposal.preview, 0);
    visit(proposal.risk_tier, 0);
  }
  return out;
}

/** Strips the fragments that are not numeric claims. */
function scrub(text: string): string {
  return text
    .replace(ISO_DATE, ' ')
    .replace(ENGLISH_MONTH, ' ')
    .replace(IDENTIFIER, ' ')
    .replace(ARABIC_ARTICLE_COUNT, (match) => match.replace(/\d+(?:\.\d+)?/, ' '))
    .replace(ORDINAL, ' ');
}

/** Extracts the numeric claims from an assistant answer. */
export function extractClaims(text: string): NumericFinding[] {
  const cleaned = scrub(text);
  const findings: NumericFinding[] = [];
  for (const match of cleaned.matchAll(NUMBER)) {
    const raw = match[0].trim();
    if (!raw) continue;
    const value = toNumber(raw);
    if (value === null) continue;
    // A bare year is context, not a quantity.
    if (Number.isInteger(value) && value >= 1900 && value <= 2099 && !raw.includes('%') && !raw.includes('.')) {
      continue;
    }
    findings.push({ raw, value, decimals: decimalsOf(raw) });
  }
  return findings;
}

/**
 * Verifies that every number in `text` is supported by a tool result.
 *
 * `extra` allows callers to seed known-safe values (e.g. counts the orchestrator
 * itself produced).
 */
export function checkNumericGrounding(
  text: string,
  reads: readonly ReadEnvelope[],
  proposals: readonly ProposalEnvelope[] = [],
  extra: readonly number[] = [],
): NumericGuardResult {
  const grounded = groundedNumbers(reads, proposals);
  for (const value of extra) if (Number.isFinite(value)) grounded.add(value);

  // Pre-compute rounded variants so a display rounding always matches.
  const groundedList = [...grounded];
  const claims = extractClaims(text);
  const ungrounded: NumericFinding[] = [];
  for (const claim of claims) {
    // Half of the last displayed digit: quoting 3856.25 as "3856" is honest,
    // but a value rounded at a finer precision must not explain a coarser claim.
    // (roundTo(candidate, 0) === claim round-trips *any* integer, which let an
    // invented 100 be "supported" by a tool value of 99.9.)
    const tolerance = 0.5 * 10 ** -claim.decimals;
    const supported = groundedList.some(
      (candidate) => candidate === claim.value || Math.abs(candidate - claim.value) <= tolerance,
    );
    if (!supported) ungrounded.push(claim);
  }

  return {
    ok: ungrounded.length === 0,
    ungrounded,
    checked: claims.length,
    grounded: grounded.size,
  };
}
