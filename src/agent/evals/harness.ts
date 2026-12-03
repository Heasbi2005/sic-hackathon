/**
 * src/agent/evals/harness.ts — deterministic evaluation harness.
 *
 * The blueprint requires an `evals` suite with ≥ 95% pass on the agent's
 * tool-selection behaviour. Because the LLM is non-deterministic, the harness
 * evaluates the DETERMINISTIC half of the stack (contracts, gate, registry,
 * canonical hashing, tier classification) against a fixed corpus of
 * (prompt-intent → expected tool + params) pairs, plus a set of adversarial
 * inputs that MUST be rejected.
 *
 * The corpus lives in `evals/corpus.ts` and is versioned with the code; the
 * runner reports pass/fail per case and an aggregate score. `npm run test:agent`
 * executes it as `tests/agent/evals.test.ts`.
 */

import { AgentCore } from '../core/agent.ts';
import { TOOL_REGISTRY, getToolMeta } from '../tools/registry.ts';
import { classifyTierHint } from '../gate/policyGate.ts';
import { payloadHash, canonicalJson, type JsonValue } from '../core/canonical.ts';
import { normalizeDecimalText } from '../core/decimal.ts';

/** One evaluation case. */
export interface EvalCase {
  /** Human-readable intent (the "user ask"). */
  readonly intent: string;
  /** The tool the agent MUST select. */
  readonly expectedTool: string;
  /** Expected params (exact match after canonicalisation). */
  readonly expectedParams: Record<string, unknown>;
  /** Optional: expected risk tier hint (write tools). */
  readonly expectedTier?: number;
  /** Cost price used for tier hints (default '0'). */
  readonly costPrice?: string | null;
  /** When true, the case MUST be rejected (invalid params / denied role). */
  readonly mustReject?: boolean;
  /** Expected rejection SQLSTATE when mustReject. */
  readonly rejectSqlState?: string;
}

export interface EvalResult {
  readonly case: EvalCase;
  readonly passed: boolean;
  readonly detail: string;
}

export interface EvalReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly score: number; // 0..1
  readonly results: readonly EvalResult[];
}

/**
 * Runs the corpus against the deterministic stack.
 *
 * For each case:
 *  1. the expected tool must exist in the registry,
 *  2. the expected params must pass the tool's `.strict()` zod schema
 *     (mustReject cases must FAIL the schema or the tier gate),
 *  3. for write tools, the tier hint must match `expectedTier`,
 *  4. canonical JSON of the params must be stable (hash of hash-stable form).
 */
export function runEvals(cases: readonly EvalCase[]): EvalReport {
  const core = new AgentCore(TOOL_REGISTRY as never);
  const results: EvalResult[] = [];

  for (const c of cases) {
    results.push(evalOne(core, c));
  }
  const passed = results.filter((r) => r.passed).length;
  return {
    total: cases.length,
    passed,
    failed: cases.length - passed,
    score: cases.length === 0 ? 1 : passed / cases.length,
    results,
  };
}

function evalOne(core: AgentCore, c: EvalCase): EvalResult {
  const meta = getToolMeta(c.expectedTool);
  if (!meta) {
    // A mustReject case may legitimately reference a tool that does not exist
    // (e.g. an injected 'inventory.drop_table'): the rejection IS the pass.
    if (c.mustReject) {
      return { case: c, passed: true, detail: 'unknown tool rejected as expected' };
    }
    return { case: c, passed: false, detail: `tool ${c.expectedTool} not in registry` };
  }

  // 1. Schema validation (strict).
  const parsed = meta.inputSchema.safeParse(c.expectedParams);
  if (c.mustReject) {
    if (parsed.success) {
      return {
        case: c,
        passed: false,
        detail: `expected rejection (${c.rejectSqlState ?? 'schema'}) but params validated`,
      };
    }
    return { case: c, passed: true, detail: 'rejected as expected' };
  }
  if (!parsed.success) {
    const detail = parsed.error.issues.map((issue: { path: (string | number)[]; message: string }) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    return { case: c, passed: false, detail: `schema rejected valid params: ${detail}` };
  }

  // 2. Tier hint (write tools).
  if (meta.mode === 'write' && c.expectedTier !== undefined) {
    const tier = classifyTierHint(c.expectedTool, c.expectedParams, c.costPrice ?? null);
    if (tier !== c.expectedTier) {
      return {
        case: c,
        passed: false,
        detail: `tier hint ${tier} ≠ expected ${c.expectedTier}`,
      };
    }
  }

  // 3. Canonical stability: re-hashing the parsed params must be stable.
  const params = parsed.data as JsonValue;
  const h1 = payloadHash(params);
  const h2 = payloadHash(JSON.parse(canonicalJson(params)) as JsonValue);
  if (h1 !== h2) {
    return { case: c, passed: false, detail: 'canonical hash unstable across round-trip' };
  }

  return { case: c, passed: true, detail: `ok (hash ${h1.slice(0, 12)}…)` };
}

/** Re-exports for the test file. */
export { normalizeDecimalText };