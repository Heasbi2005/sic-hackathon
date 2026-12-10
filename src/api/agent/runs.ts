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

import type { AgentContext, ExecuteEnvelope, ProposalEnvelope } from '../../agent/core/types.ts';
import { AgentCore, type ToolCall } from '../../agent/core/agent.ts';
import type { ConversationTurn, RunResult } from '../../agent/orchestration/run.ts';
import { createRunOrchestrator } from '../../agent/orchestration/run.ts';
import {
  proposeInvoiceFromTask,
  type ActiveTask,
  type SuggestedReply,
} from '../../agent/orchestration/taskState.ts';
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

const MAX_ACTIVE_TASK_CHARS = 8_000;

/** Validates optional client-supplied ActiveTask state (bounded & structurally checked). */
function parseActiveTask(raw: unknown): ActiveTask | null | 'invalid' {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return 'invalid';
  let serialized = '';
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return 'invalid';
  }
  if (serialized.length > MAX_ACTIVE_TASK_CHARS) return 'invalid';
  const obj = raw as Record<string, unknown>;
  const validKinds = new Set(['add_party', 'purchase_invoice', 'sales_invoice', 'create_product']);
  const validStatuses = new Set(['collecting', 'confirming', 'completed', 'cancelled']);
  if (typeof obj.id !== 'string' || !validKinds.has(String(obj.kind)) || !validStatuses.has(String(obj.status))) {
    return 'invalid';
  }
  if (typeof obj.party !== 'object' || obj.party === null || !Array.isArray(obj.items)) {
    return 'invalid';
  }
  return obj as unknown as ActiveTask;
}

/**
 * Validates the request body ({message, history?, active_task?}). History keeps
 * the real user/assistant sequence. A missing role is accepted as legacy assistant
 * history; an unknown role is rejected rather than silently coerced.
 */
export function parseRunBody(
  body: unknown,
): { message: string; history: ConversationTurn[]; activeTask?: ActiveTask | null } | string {
  if (typeof body !== 'object' || body === null) return 'body must be a JSON object';
  const { message, history, active_task } = body as {
    message?: unknown;
    history?: unknown;
    active_task?: unknown;
  };
  if (typeof message !== 'string' || message.trim().length === 0) {
    return 'message is required (non-empty string)';
  }
  if (message.length > 4000) return 'message too long (max 4000 chars)';
  const activeTask = parseActiveTask(active_task);
  if (activeTask === 'invalid') return 'active_task invalid';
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
  return { message: message.trim(), history: turns, ...(activeTask ? { activeTask } : {}) };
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
      enableGuidedWorkflows: true,
    });
    const result: RunResult = await orchestrator({
      message: parsed.message,
      history: trimmedHistory,
      activeTask: parsed.activeTask ?? null,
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
    const proposals: ProposalEnvelope[] = [...result.proposals];
    const executed: ExecuteEnvelope[] = [];
    const executionErrors: Array<{ proposal_id: string; code: string; message: string }> = [];
    for (const proposal of proposals) {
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

    // Post-execution verification & multi-step chaining (Rule #1 & Rule #10):
    // NEVER claim an entity/product was created before real backend execution succeeded!
    let finalText = result.text;
    let finalActiveTask: ActiveTask | null = result.activeTask ?? null;
    let finalSuggestedReplies: SuggestedReply[] = [...(result.suggestedReplies ?? [])];

    const extractExecutedRecordId = (env: ExecuteEnvelope | undefined): string | null => {
      if (!env || !env.ok) return null;
      const r = env.result ?? {};
      for (const k of ['record_id', 'product_id', 'supplier_id', 'customer_id', 'company_id', 'invoice_id', 'id']) {
        const v = r[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return null;
    };

    // Case A: Chained multi-step invoice after creating a missing product
    if (result.pendingChainedInvoice && finalActiveTask) {
      const prodExec = executed.find((ex) => ex.ok);
      const createdProdId = extractExecutedRecordId(prodExec);
      const isAr = finalActiveTask.locale === 'ar';
      const item = finalActiveTask.items[0];
      const prodName = item?.productName ?? item?.queryName ?? '';

      if (executionErrors.length > 0 || !createdProdId) {
        const errMsg = executionErrors[0]?.message ?? (isAr ? 'لم يتم تأكيد إنشاء الصنف من الخادم' : 'Product creation was not confirmed by the server');
        finalText = isAr
          ? `تعذّر إضافة الصنف **${prodName}** في النظام (${errMsg})، ولذلك لم أُنشئ الفاتورة. راجع البيانات وحاول مرة أخرى.`
          : `Could not create product **${prodName}** (${errMsg}), so the invoice was not created. Please check the details and retry.`;
      } else {
        // Record completed product creation so it is never repeated on retry
        const updatedTask: ActiveTask = {
          ...finalActiveTask,
          status: 'completed',
          awaitingField: null,
          items: finalActiveTask.items.map((it, idx) =>
            idx === 0 ? { ...it, productId: createdProdId, existsInCatalog: true, pendingCreation: false } : it,
          ),
          completedSteps: [
            ...finalActiveTask.completedSteps,
            { step: 'create_product', tool: 'inventory.create_product', recordId: createdProdId, label: prodName },
          ],
          updatedAt: new Date().toISOString(),
        };
        finalActiveTask = updatedTask;

        try {
          const core = new AgentCore();
          const invProposal = await proposeInvoiceFromTask(core, ctx, runId, updatedTask, createdProdId, proposals);
          await persistRunEvent(ctx.tenantId, runId, ctx.userId, {
            type: 'proposal.previewed',
            data: {
              proposal_id: invProposal.proposal_id,
              risk_tier: invProposal.risk_tier,
              status: invProposal.status,
            },
          });
          finalText = isAr
            ? `تم إضافة الصنف **${prodName}** بنجاح (المعرف: \`${createdProdId}\`)، وجهّزت مقترح **فاتورة الشراء** في بطاقة الموافقة أدناه. راجعها واضغط اعتماد لتسجيل الفاتورة وإضافة الكمية للمخزون.`
            : `Product **${prodName}** was created successfully (ID: \`${createdProdId}\`), and the **purchase invoice** proposal is ready below for your approval. Stock will only update after approval.`;
        } catch (chainErr) {
          const msg = chainErr instanceof Error ? chainErr.message : String(chainErr);
          finalText = isAr
            ? `تم إضافة الصنف **${prodName}** بنجاح (المعرف: \`${createdProdId}\`)، لكن تعذّر تجهيز مقترح فاتورة الشراء تلقائياً (${msg}). الصنف محفوظ ولن يتكرر؛ تقدر تطلب تجهيز الفاتورة مباشرة الآن.`
            : `Product **${prodName}** was created (ID: \`${createdProdId}\`), but preparing the purchase invoice failed (${msg}). The product is saved and will not be duplicated.`;
        }
      }
    }
    // Case B: Guided party creation — confirm ONLY after verified backend execution
    else if (finalActiveTask?.kind === 'add_party' && finalActiveTask.status === 'completed' && proposals.length > 0) {
      const isAr = finalActiveTask.locale === 'ar';
      const partyName = finalActiveTask.party.name ?? '';
      const role = finalActiveTask.party.role ?? 'supplier';
      const okExecs = executed.filter((ex) => ex.ok);
      if (executionErrors.length > 0 || okExecs.length === 0) {
        const errMsg = executionErrors[0]?.message ?? (isAr ? 'لم يتم تأكيد التنفيذ من الخادم' : 'Backend execution was not confirmed');
        finalText = isAr
          ? `لم يتم إنشاء **${partyName}** بسبب خطأ أثناء التنفيذ: ${errMsg}.`
          : `Could not create **${partyName}**: ${errMsg}.`;
        finalActiveTask = { ...finalActiveTask, status: 'collecting', awaitingField: 'party_optional_contact' };
      } else {
        const firstId = extractExecutedRecordId(okExecs[0]);
        const roleLabelAr =
          role === 'supplier' ? 'مورد' : role === 'customer' ? 'عميل' : role === 'both' ? 'عميل ومورد' : 'شركة';
        finalActiveTask = {
          ...finalActiveTask,
          party: { ...finalActiveTask.party, recordId: firstId, alreadyExists: true },
          lastParty: { name: partyName, role, recordId: firstId },
          completedSteps: okExecs.map((ex) => ({
            step: 'create_party',
            tool: ex.tool ?? 'suppliers.create',
            recordId: extractExecutedRecordId(ex),
            label: partyName,
          })),
        };
        finalText = isAr
          ? `تم تسجيل **${partyName}** بنجاح بصفة **${roleLabelAr}**${firstId ? ` (المعرف: \`${firstId}\`)` : ''}. تحب نجهّز ليها فاتورة دلوقتي؟`
          : `Successfully created **${partyName}** as a **${role}**${firstId ? ` (ID: \`${firstId}\`)` : ''}. Would you like to create an invoice for them now?`;
        finalSuggestedReplies = isAr
          ? [
              {
                label: role === 'customer' ? `اعمل فاتورة بيع لـ ${partyName}` : `اعمل فاتورة شراء من ${partyName}`,
                value: role === 'customer' ? `اعمل ليها فاتورة بيع` : `اعمل ليها فاتورة شراء`,
              },
            ]
          : [
              {
                label: role === 'customer' ? `Create sales invoice for ${partyName}` : `Create purchase invoice from ${partyName}`,
                value: role === 'customer' ? 'Create a sales invoice for them' : 'Create a purchase invoice from them',
              },
            ];
      }
    }
    // Case C: Non-guided tier-1 execution failure -> NEVER allow silent success text
    else if (executionErrors.length > 0) {
      const reasons = executionErrors.map((e) => e.message).join(' — ');
      finalText = `${finalText ? `${finalText}\n\n` : ''}تنبيه: تعذّر إتمام التنفيذ الفعلي في النظام (${reasons}). لم تُحفظ التغييرات المتأثرة.`;
    }

    return agentJson(200, {
      success: true,
      run_id: runId,
      text: finalText,
      reads: result.reads,
      proposals,
      executed,
      execution_errors: executionErrors,
      events: result.events,
      error: result.error ?? null,
      active_task: finalActiveTask,
      suggested_replies: finalSuggestedReplies,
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
