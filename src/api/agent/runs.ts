/**
 * src/api/agent/runs.ts — POST /api/agent/runs (+ persisted-event replay).
 *
 * The HTTP entry point of the read/write pipeline (blueprint §11), rewritten
 * from Express to the fork's web-standard handler shape:
 *
 *   1. The session (userId/tenantId/role) comes from the fork's verified auth
 *      path — identity is never read from the body or headers.
 *   2. Kill-switch check BEFORE the model is invoked (effective_mode ≠ active
 *      → 423). Reads stay possible through the SQL layer's own gating.
 *   3. run.started is persisted first (agent_api_append_event — WORM stream,
 *      monotonic id) so the SSE channel can replay it live.
 *   4. The orchestrator runs the model; every orchestrator event is persisted
 *      by THIS layer (the fork's 0002 RPCs do not write agent_run_events —
 *      unlike the origin, where SQL stored tool.read/proposal.previewed).
 *   5. Tier ≤ 1 proposals are auto-approved at preview time and executed
 *      here immediately (idempotency key derived from run+proposal, so a
 *      replayed request can never double-execute). Tier ≥ 2/3 wait for the
 *      approvals endpoints (Four-Eyes + change_ticket enforced in SQL).
 *   6. GET /:runId — non-streaming replay (refresh-resilient, Last-Event-ID
 *      cursor via ?last_event_id=).
 */

import type { AgentContext, ExecuteEnvelope } from '../../agent/core/types.ts';
import type { ToolCall } from '../../agent/core/agent.ts';
import type { ConversationTurn, RunResult } from '../../agent/orchestration/run.ts';
import { createRunOrchestrator } from '../../agent/orchestration/run.ts';
import {
  agentBackendConfigured,
  fetchKillSwitch,
  fetchRunEvents,
  persistRunEvent,
} from './db.ts';
import { buildAgentContext, type AgentSession } from './context.ts';
import { getAgentModel } from './model.ts';
import {
  agentJson,
  respondAgentError,
  respondBackendMissing,
  respondBadRequest,
} from './errors.ts';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The orchestrator re-emits run.started; we persisted it before the model. */
const SKIP_PERSIST = new Set(['run.started']);

const MAX_HISTORY_TURNS = 20;
const MAX_HISTORY_CHARS = 12_000;
const MAX_TURN_TEXT = 4_000;
const MAX_TOOL_SUMMARY = 2_000;
const DEFAULT_MAX_FOLLOW_UP_ROUNDS = 3;
const DEFAULT_MAX_TOOL_CALLS = 12;

/** Integer env override (>= min), else the default. */
function envInt(name: string, fallback: number, min = 0): number {
  const n = Number(process.env[name] || fallback);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

/**
 * Validates the request body ({message, history?}). History keeps the real
 * user/assistant sequence. A missing role is accepted as legacy assistant
 * history; an unknown role is rejected rather than silently coerced.
 */
export function parseRunBody(body: unknown): { message: string; history: ConversationTurn[] } | string {
  if (typeof body !== 'object' || body === null) return 'body must be a JSON object';
  const { message, history } = body as { message?: unknown; history?: unknown };
  if (typeof message !== 'string' || message.trim().length === 0) {
    return 'message is required (non-empty string)';
  }
  if (message.length > 4000) return 'message too long (max 4000 chars)';
  const turns: ConversationTurn[] = [];
  if (history !== undefined) {
    if (!Array.isArray(history) || history.length > MAX_HISTORY_TURNS) {
      return `history must be an array (max ${MAX_HISTORY_TURNS} turns)`;
    }
    for (const turn of history) {
      if (typeof turn !== 'object' || turn === null) return 'history turn must be an object';
      const t = turn as { role?: unknown; text?: unknown; calls?: unknown; toolSummary?: unknown };
      if (t.role !== undefined && t.role !== 'user' && t.role !== 'assistant') {
        return 'history role must be user or assistant';
      }
      const role: ConversationTurn['role'] = t.role === 'user' ? 'user' : 'assistant';
      if (typeof t.text !== 'string' || t.text.length > MAX_TURN_TEXT) return 'history turn text invalid';
      if (t.toolSummary !== undefined && (typeof t.toolSummary !== 'string' || t.toolSummary.length > MAX_TOOL_SUMMARY)) {
        return 'history tool summary invalid';
      }
      const calls: ToolCall[] = [];
      if (t.calls !== undefined) {
        if (!Array.isArray(t.calls) || t.calls.length > 10) return 'history turn calls invalid';
        for (const c of t.calls) {
          if (typeof c !== 'object' || c === null) return 'history call must be an object';
          const cc = c as { name?: unknown; params?: unknown };
          if (typeof cc.name !== 'string' || cc.name.length > 64) return 'history call name invalid';
          calls.push({
            name: cc.name,
            params:
              typeof cc.params === 'object' && cc.params !== null
                ? (cc.params as Record<string, unknown>)
                : {},
          });
        }
      }
      turns.push({ role, text: t.text, calls, toolSummary: typeof t.toolSummary === 'string' ? t.toolSummary : undefined });
    }
  }
  return { message: message.trim(), history: turns };
}

/**
 * Bounds prior context by both turn count and serialized size. When older
 * turns are dropped, a compact deterministic summary is kept so references and
 * intent survive instead of relying solely on assistant prose.
 */
export function boundHistory(
  history: readonly ConversationTurn[],
  maxTurns = MAX_HISTORY_TURNS,
  maxChars = MAX_HISTORY_CHARS,
): ConversationTurn[] {
  if (history.length === 0) return [];
  const recent = history.slice(-Math.max(1, maxTurns));
  const dropped = history.slice(0, Math.max(0, history.length - recent.length));
  const sizeOf = (turn: ConversationTurn) => turn.text.length + (turn.toolSummary?.length ?? 0);

  let start = 0;
  let total = recent.reduce((sum, turn) => sum + sizeOf(turn), 0);
  while (start < recent.length - 1 && total > maxChars) {
    total -= sizeOf(recent[start]);
    start += 1;
  }
  const kept = recent.slice(start).map((turn) => ({ ...turn }));
  const summarized = [...dropped, ...recent.slice(0, start)];
  if (summarized.length > 0) {
    const summary = summarized
      .filter((turn) => turn.text.trim().length > 0)
      .map((turn) => `${turn.role === 'user' ? 'المستخدم' : 'المساعد'}: ${turn.text.trim()}`)
      .join(' | ')
      .slice(0, 600);
    if (summary) {
      const prefix = '[ملخص المحادثة السابقة — مرجعي فقط] ';
      const budget = Math.max(0, maxChars - kept.reduce((sum, turn) => sum + sizeOf(turn), 0) - prefix.length);
      if (budget > 0) {
        kept.unshift({
          role: 'assistant',
          text: `${prefix}${summary.slice(0, budget)}`,
          calls: [],
        });
      }
    }
  }
  return kept;
}

/** POST /api/agent/runs — one orchestrated user turn. */
export async function handleRunCreate(req: Request, session: AgentSession): Promise<Response> {
  let ctx: AgentContext;
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return respondBadRequest('body must be valid JSON');
    }
    const parsed = parseRunBody(body);
    if (typeof parsed === 'string') return respondBadRequest(parsed);

    ctx = await buildAgentContext(session);

    // Kill switch BEFORE the model (blueprint §11.1). The fork's effective
    // mode collapses global/tenant/tool rows: anything not 'active' blocks.
    const kill = await fetchKillSwitch(ctx.tenantId, ctx.userId);
    if (kill.effective_mode !== 'active') {
      return agentJson(423, {
        success: false,
        error: {
          code: 'kill_switch_active',
          sqlstate: '45005',
          message: `kill_switch_active (${kill.effective_mode}): تم تعليق عمليات الوكيل لهذا المتجر مؤقتًا`,
          retryable: false,
        },
      });
    }

    // Create the run + persist run.started first (SSE sees it live).
    const runId = crypto.randomUUID();
    await persistRunEvent(ctx.tenantId, runId, ctx.userId, {
      type: 'run.started',
      data: { run_id: runId, actor: ctx.appUserId, role: ctx.role },
    });

    // Orchestrate (model proposes; SQL disposes).
    const maxHistoryTurns = Number(process.env.AGENT_MAX_HISTORY_TURNS || MAX_HISTORY_TURNS);
    const maxHistoryChars = Number(process.env.AGENT_MAX_HISTORY_CHARS || MAX_HISTORY_CHARS);
    const trimmedHistory = boundHistory(
      parsed.history,
      Number.isFinite(maxHistoryTurns) && maxHistoryTurns > 0 ? maxHistoryTurns : MAX_HISTORY_TURNS,
      Number.isFinite(maxHistoryChars) && maxHistoryChars > 0 ? maxHistoryChars : MAX_HISTORY_CHARS,
    );
    const orchestrator = createRunOrchestrator({
      model: getAgentModel(),
      killSwitchActive: false, // pre-checked above; SQL re-checks per tool
      newRunId: () => runId,
      maxFollowUpRounds: envInt('AGENT_MAX_FOLLOW_UP_ROUNDS', DEFAULT_MAX_FOLLOW_UP_ROUNDS),
      maxToolCalls: envInt('AGENT_MAX_TOOL_CALLS', DEFAULT_MAX_TOOL_CALLS, 1),
    });
    const result: RunResult = await orchestrator({
      message: parsed.message,
      history: trimmedHistory,
      ctx,
    });

    // Persist every orchestrator event (the fork's SQL writes none itself);
    // run.started was already stored above.
    for (const event of result.events) {
      if (SKIP_PERSIST.has(event.type)) continue;
      await persistRunEvent(ctx.tenantId, runId, ctx.userId, event);
    }

    // Tier ≤ 1 proposals are auto-approved → execute immediately, unless
    // AGENT_AUTO_EXECUTE_TIER1=false (then tier 1 awaits explicit approval).
    const autoExecuteTier1 = (process.env.AGENT_AUTO_EXECUTE_TIER1 || 'true').toLowerCase() !== 'false';
    const executed: ExecuteEnvelope[] = [];
    const executionErrors: Array<{ proposal_id: string; code: string; message: string }> = [];
    for (const proposal of result.proposals) {
      if (proposal.status !== 'approved' || proposal.risk_tier > 1) continue;
      if (proposal.risk_tier === 1 && !autoExecuteTier1) continue;
      try {
        const envelope = await ctx.ports.execute(
          proposal.proposal_id,
          `run:${runId}:${proposal.proposal_id}`, // deterministic → idempotent replay
          proposal.payload_hash,
          proposal.nonce,
        );
        executed.push(envelope);
      } catch (e) {
        const err = e as { sqlstate?: string; message?: string };
        executionErrors.push({
          proposal_id: proposal.proposal_id,
          code: err.sqlstate ?? 'XX000',
          message: err.message ?? 'execution failed',
        });
      }
    }

    return agentJson(200, {
      success: true,
      run_id: runId,
      text: result.text,
      reads: result.reads,
      proposals: result.proposals,
      executed,
      execution_errors: executionErrors,
      events: result.events,
      error: result.error ?? null,
    });
  } catch (e) {
    return respondAgentError(e);
  }
}

/** GET /api/agent/runs/:runId — non-streaming replay of persisted events. */
export async function handleRunReplay(runId: string, session: AgentSession, url: URL): Promise<Response> {
  try {
    if (!agentBackendConfigured()) return respondBackendMissing();
    if (!UUID_RE.test(runId)) return respondBadRequest('run_id must be a uuid');

    const ctx = await buildAgentContext(session);
    const afterIdRaw = Number(url.searchParams.get('last_event_id') ?? 0);
    const afterId = Number.isFinite(afterIdRaw) && afterIdRaw > 0 ? afterIdRaw : 0;
    const events = await fetchRunEvents(ctx.tenantId, ctx.userId, runId, afterId, 500);
    return agentJson(200, { success: true, run_id: runId, events });
  } catch (e) {
    return respondAgentError(e);
  }
}
