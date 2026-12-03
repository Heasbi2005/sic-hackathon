/**
 * src/agent/orchestration/run.ts — the run-loop orchestrator.
 *
 * Ties the deterministic stack together for ONE user turn (blueprint §11):
 *
 *   1. validate the request context (tenant/actor/role — server-derived only),
 *   2. check the kill switch BEFORE the model is invoked,
 *   3. hand the user message to the (pluggable) model, which may only choose
 *      tools + params,
 *   4. route each proposed call through AgentCore (zod .strict() validation,
 *      role gate, SQL preview),
 *   5. collect RunEvents for the resumable SSE channel (agent_run_events is
 *      the event source; this module emits the in-memory mirror the HTTP
 *      layer streams),
 *   6. for write tools, return the ProposalEnvelope(s) so the UI can render
 *      ApprovalCards — execution NEVER happens here.
 *
 * The model is injected as a `ModelPort` so the orchestrator is fully
 * testable without an API key (the evals suite uses a scripted model;
 * production wires @ai-sdk/google behind the same interface).
 */

import { AgentCore, type ToolCall, type ToolCallOutcome } from '../core/agent.ts';
import { AgentRpcError } from '../core/errors.ts';
import type {
  AgentContext,
  ProposalEnvelope,
  ReadEnvelope,
} from '../core/types.ts';
import { assertWriteAllowed } from '../gate/policyGate.ts';
import { sanitizeResultDeep } from '../gate/sanitize.ts';

/** A model-proposed tool call sequence for one user turn. */
export interface ModelTurn {
  /** Assistant text shown to the user (may be empty when only tools run). */
  readonly text: string;
  /** Ordered tool calls the model chose (possibly empty → pure chat). */
  readonly calls: readonly ToolCall[];
}

/**
 * The model port. Production: @ai-sdk/google generateObject with the tool
 * catalogue as the schema. Tests/evals: a scripted implementation.
 */
export interface ModelPort {
  complete(input: {
    message: string;
    history: readonly ModelTurn[];
    ctx: AgentContext;
  }): Promise<ModelTurn>;
}

/** One SSE-frame mirror of an agent_run_events row. */
export interface RunEvent {
  readonly seq: number;
  readonly type:
    | 'run.started'
    | 'run.completed'
    | 'run.failed'
    | 'tool.read'
    | 'proposal.previewed'
    | 'tool.denied';
  readonly data: Record<string, unknown>;
}

/** The outcome of one orchestrated run. */
export interface RunResult {
  readonly runId: string;
  readonly text: string;
  readonly reads: readonly ReadEnvelope[];
  readonly proposals: readonly ProposalEnvelope[];
  readonly events: readonly RunEvent[];
  /** Set when the run aborted with a business SQLSTATE. */
  readonly error?: { readonly code: string; readonly message: string };
}

export interface RunOrchestratorOptions {
  model: ModelPort;
  /** Kill-switch state for the tenant (checked before the model runs). */
  killSwitchActive?: boolean;
  /** Random run-id source (defaults to crypto.randomUUID). */
  newRunId?: () => string;
}

/**
 * Creates the run orchestrator. One instance per server; runs are stateless
 * (history is passed in by the HTTP layer, which owns the conversation).
 */
export function createRunOrchestrator(options: RunOrchestratorOptions) {
  const core = new AgentCore();
  const { model, killSwitchActive = false, newRunId = () => crypto.randomUUID() } = options;

  return async function run(input: {
    message: string;
    history?: readonly ModelTurn[];
    ctx: AgentContext;
  }): Promise<RunResult> {
    const runId = newRunId();
    const events: RunEvent[] = [];
    let seq = 0;
    const emit = (type: RunEvent['type'], data: Record<string, unknown>) => {
      events.push({ seq: seq++, type, data });
    };

    emit('run.started', { run_id: runId });

    // Step 2: kill switch BEFORE the model is even invoked (blueprint §11.1).
    if (killSwitchActive) {
      // Reads are still allowed; only writes are suspended. The model may
      // propose reads; any write proposal will be denied by the SQL layer
      // (45005) — but we can fail fast here for clarity:
      emit('run.failed', { code: '45005', message: 'kill_switch_active' });
      return {
        runId,
        text: '',
        reads: [],
        proposals: [],
        events,
        error: {
          code: '45005',
          message: 'kill_switch_active: agent writes are suspended for this tenant',
        },
      };
    }

    // Step 3: the model chooses tools (it never executes).
    let turn: ModelTurn;
    try {
      turn = await model.complete({ message: input.message, history: input.history ?? [], ctx: input.ctx });
    } catch (e) {
      const err = e instanceof AgentRpcError ? e : null;
      emit('run.failed', {
        code: err?.sqlstate ?? 'XX000',
        message: e instanceof Error ? e.message : String(e),
      });
      return {
        runId,
        text: '',
        reads: [],
        proposals: [],
        events,
        error: {
          code: err?.sqlstate ?? 'XX000',
          message: e instanceof Error ? e.message : String(e),
        },
      };
    }

    // Steps 4-6: route each call.
    const reads: ReadEnvelope[] = [];
    const proposals: ProposalEnvelope[] = [];
    try {
      for (const call of turn.calls) {
        const meta = core.getTool(call.name);
        if (meta?.mode === 'write') {
          // Fail-fast pre-flight (the SQL layer re-checks inside the tx).
          assertWriteAllowed(input.ctx, killSwitchActive);
        }
        const outcome: ToolCallOutcome = await core.call(call, input.ctx, runId);
        if (outcome.kind === 'read') {
          // Sanitise the result before it re-enters the conversation.
          const safe = sanitizeResultDeep(outcome.envelope.result);
          const clean: ReadEnvelope = { ...outcome.envelope, result: safe };
          reads.push(clean);
          emit('tool.read', { tool: call.name });
        } else {
          proposals.push(outcome.envelope);
          emit('proposal.previewed', {
            proposal_id: outcome.envelope.proposal_id,
            risk_tier: outcome.envelope.risk_tier,
            status: outcome.envelope.status,
          });
        }
      }
    } catch (e) {
      const err = e instanceof AgentRpcError ? e : null;
      emit('tool.denied', {
        code: err?.sqlstate ?? 'XX000',
        message: e instanceof Error ? e.message : String(e),
      });
      emit('run.failed', {
        code: err?.sqlstate ?? 'XX000',
        message: e instanceof Error ? e.message : String(e),
      });
      return {
        runId,
        text: turn.text,
        reads,
        proposals,
        events,
        error: {
          code: err?.sqlstate ?? 'XX000',
          message: e instanceof Error ? e.message : String(e),
        },
      };
    }

    emit('run.completed', { run_id: runId });
    return { runId, text: turn.text, reads, proposals, events };
  };
}