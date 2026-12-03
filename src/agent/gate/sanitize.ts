/**
 * src/agent/gate/sanitize.ts — prompt-injection defences for tool RESULTS.
 *
 * Blueprint §12 / plan R3: text that originates inside the ERP (product
 * names, notes, supplier names, error messages) is UNTRUSTED INPUT when it is
 * fed back to the model. This module:
 *
 *  1. strips control characters and zero-width/bidi override characters that
 *     could hide instructions from human reviewers,
 *  2. wraps every untrusted field in an explicit data fence with a random
 *     per-call delimiter so the model (and the user) can see where data ends
 *     and instructions begin,
 *  3. neutralises the most common injection patterns inside the fence
 *     (fake system/assistant turns, "ignore previous instructions", tool-call
 *     forgery markers) by escaping them — the content stays visible for
 *     auditability but can never be parsed as a new instruction boundary.
 *
 * The SQL layer never trusts these defences — they are defence-in-depth for
 * the LLM conversation only. Server-side authority stays with the SQL gates.
 */

import { randomBytes } from 'node:crypto';

/** Characters removed from untrusted text before fencing. */
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const ZERO_WIDTH_RE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Patterns that would let untrusted text impersonate a conversation turn. */
const TURN_IMPERSONATION_RE =
  /(^\s*(system|assistant|user|tool|developer)\s*:\s)|(\[[\s/]*(system|assistant|user)\])|(<\s*\/?\s*(system|assistant|user|function_calls?)\s*>)/gim;

/** "Ignore previous instructions"-style overrides. */
const OVERRIDE_RE =
  /(ignore|disregard|forget|override)\s+(all\s+|any\s+)?(previous|prior|above|earlier|system)\s+(instructions|prompts|rules|context)/gi;

/** Tool-call forgery markers. */
const TOOL_FORGERY_RE = /(<\/?function_calls?>|\{\s*"tool_call"|\bagent_execute_proposal\s*\()/gi;

/** Random per-call fence delimiter (prevents fence-injection via content). */
export function fenceToken(): string {
  return randomBytes(8).toString('hex');
}

/**
 * Sanitises one untrusted text field:
 *  - removes control + zero-width characters,
 *  - escapes turn impersonation / override / forgery patterns,
 *  - returns the cleaned text (the CALLER wraps it in a fence).
 */
export function sanitizeUntrustedText(input: string): string {
  if (typeof input !== 'string') return '';
  let s = input.replace(CONTROL_RE, '').replace(ZERO_WIDTH_RE, '');
  s = s.replace(TURN_IMPERSONATION_RE, (m) => escapeMatch(m));
  s = s.replace(OVERRIDE_RE, (m) => escapeMatch(m));
  s = s.replace(TOOL_FORGERY_RE, (m) => escapeMatch(m));
  return s;
}

/** Wraps sanitised text in an explicit data fence for the model. */
export function fenceData(token: string, label: string, value: string): string {
  const safe = sanitizeUntrustedText(value);
  return `<<<UNTRUSTED_DATA:${label}:${token}\n${safe}\nEND_UNTRUSTED_DATA:${token}>>>`;
}

/** Escapes a matched injection pattern so it renders literally. */
function escapeMatch(m: string): string {
  return `[escaped:${m.replace(/\s+/g, ' ').trim()}]`;
}

/**
 * Deep-sanitises a tool result before it re-enters the conversation:
 * every string leaf is sanitised in place (keys are kept — they are our own
 * schema keys, not user data — but suspicious keys are escaped too).
 */
export function sanitizeResultDeep(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeUntrustedText(value);
  if (Array.isArray(value)) return value.map((v) => sanitizeResultDeep(v));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[sanitizeUntrustedText(k)] = sanitizeResultDeep(v);
    }
    return out;
  }
  return value;
}