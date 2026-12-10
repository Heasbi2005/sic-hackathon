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
import { checkNumericGrounding, type NumericGuardResult } from '../gate/numericGuard.ts';
import {
  formatActiveTaskForPrompt,
  runGuidedTaskTurn,
  type ActiveTask,
  type SuggestedReply,
} from './taskState.ts';

/** A model-proposed tool call sequence for one user turn. */
export interface ModelTurn {
  /** Assistant text shown to the user (may be empty when only tools run). */
  readonly text: string;
  /** Ordered tool calls the model chose (possibly empty → pure chat). */
  readonly calls: readonly ToolCall[];
}

/**
 * One prior conversational turn. History must preserve the real user/assistant
 * sequence: flattening it to assistant-only text breaks references such as
 * "the second one" or "do the same for it".
 */
export interface ConversationTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  /** Tool calls proposed/executed in this assistant turn (bounded by the API). */
  readonly calls?: readonly ToolCall[];
  /** Compact, client-supplied context from prior tool results (untrusted). */
  readonly toolSummary?: string;
}

/**
 * The model port. Production: @ai-sdk/google generateObject with the tool
 * catalogue as the schema. Tests/evals: a scripted implementation.
 */
export interface ModelPort {
  complete(input: {
    message: string;
    history: readonly ConversationTurn[];
    ctx: AgentContext;
  }): Promise<ModelTurn>;

  /**
   * Optional second completion that turns already-executed read results into
   * a human answer. Providers that emit tool calls together with empty text
   * (Gemini in particular) need this; without it the chat would show data but
   * no explanation. Implementations must never call tools here.
   */
  summarize?(input: {
    message: string;
    text: string;
    history?: readonly ConversationTurn[];
    reads: readonly ReadEnvelope[];
    proposals: readonly ProposalEnvelope[];
    ctx: AgentContext;
  }): Promise<string>;

  /**
   * Optional continuation after reads, used when the first step only resolved
   * an entity (e.g. searched for the product) but the user asked for a write.
   * May be called more than once (bounded by the orchestrator); each returned
   * call goes through the exact same gate as the first turn.
   */
  followUp?(input: {
    message: string;
    history: readonly ConversationTurn[];
    /** Everything read so far in this run, in execution order. */
    reads: readonly ReadEnvelope[];
    /** Calls already dispatched this run — implementations must not repeat them. */
    calls?: readonly ToolCall[];
    /** 1-based continuation round (1 = the first follow-up). */
    round?: number;
    ctx: AgentContext;
  }): Promise<ModelTurn>;
}

/** Cheap write-intent detector (Arabic + English), orchestrator-local. */
function looksLikeWrite(message: string): boolean {
  return /(تسوي|تعديل|خصم|اخصم|أخصم|اضف|أضف|ضيف|زود|سحب|هالك|تالف|إهدار|اهدار|سداد|دفع|تحصيل|سعر|أسعار|اسعار|فاتور|شراء|اشتريت|بيع|بعت|انشئ|أنشئ|سجل|شركة|عميل|مورد|صنف|منتج|مصروف|حذف|احذف|امسح|adjust|deduct|write.?off|damaged|payment|price|invoice|create|add|buy|bought|sell|sold|company|supplier|customer|product|expense|update|delete)/i.test(
    message,
  );
}

/** Anaphora words (Arabic + English) that refer to a previously mentioned item. */
const ANAPHORA_RE = /(ذلك|هذا|هذه|ذلك الصنف|هذا الصنف|هذه السلعة|ذلك المنتج|هذا المنتج|الصنف السابق|المنتج السابق|السلعة السابقة|الذي فوق|المذكور|it|that|this|the previous|the item|the product)/i;

/**
 * Resolves anaphora to the most relevant item from read results. When the
 * reads contain several distinct record ids the reference is AMBIGUOUS: no id
 * hint is injected, so the model cannot silently pick the wrong item and the
 * run stops to ask the user instead.
 */
function resolveAnaphora(
  message: string,
  reads: readonly ReadEnvelope[],
): {
  resolved: boolean;
  ambiguous?: boolean;
  itemName?: string;
  itemId?: string;
  itemCode?: string;
} {
  if (!ANAPHORA_RE.test(message)) return { resolved: false };
  const rows: Array<Record<string, unknown>> = [];
  for (const read of reads) {
    const raw = read.result;
    if (Array.isArray(raw)) rows.push(...raw);
    else if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      for (const key of ['rows', 'items', 'products', 'batches', 'data']) {
        if (Array.isArray(obj[key])) rows.push(...obj[key]);
      }
    }
  }
  if (rows.length === 0) return { resolved: false };
  const idOf = (row: Record<string, unknown>): string =>
    String(row.record_id ?? row.item_record_id ?? row.product_id ?? '');
  const ids = new Set(rows.map(idOf).filter((id) => id.length > 0));
  if (ids.size > 1) return { resolved: false, ambiguous: true };
  // Prefer the first non-empty row; if multiple, the first with a name.
  const row = rows.find((r) => String(r.name ?? r.product_name ?? r.item_name ?? '').length > 0) ?? rows[0];
  return {
    resolved: true,
    itemName: String(row.name ?? row.product_name ?? row.item_name ?? row.record_id ?? ''),
    itemId: idOf(row),
    itemCode: String(row.code ?? ''),
  };
}

/** Stable JSON of tool params, used to detect a repeated (looping) call. */
function stableParams(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableParams).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableParams(obj[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function callKey(call: ToolCall): string {
  return `${call.name}:${stableParams(call.params)}`;
}

/** Deterministic Arabic answer when the model produced no text of its own. */
function fallbackSummary(
  reads: readonly ReadEnvelope[],
  proposals: readonly ProposalEnvelope[],
): string {
  const rowsOf = (result: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
    if (result && typeof result === 'object') {
      const obj = result as Record<string, unknown>;
      for (const key of ['rows', 'items', 'products', 'batches', 'data']) {
        if (Array.isArray(obj[key])) return obj[key] as Array<Record<string, unknown>>;
      }
    }
    return [];
  };
  const num = (value: unknown): number => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };
  const name = (row: Record<string, unknown>): string =>
    String(row.name ?? row.product_name ?? row.item_name ?? row.record_id ?? 'صنف');

  const parts: string[] = [];
  for (const read of reads) {
    const rows = rowsOf(read.result);
    if (read.tool === 'reports.stock_summary') {
      if (rows.length === 0) {
        parts.push('لا توجد أصناف مسجلة في مخزون متجرك حالياً.');
        continue;
      }
      const totalQty = rows.reduce((sum, row) => sum + num(row.quantity ?? row.quantity_on_hand), 0);
      const low = rows.filter((row) => num(row.quantity ?? row.quantity_on_hand) <= num(row.min_stock_limit)).length;
      const unit = rows[0]?.unit ?? 'قطعة';
      parts.push(
        `**ملخص المخزون**\n- الأصناف المسجلة: **${rows.length} صنف**\n- إجمالي الكمية: **${totalQty} ${unit}**${
          low > 0 ? `\n- أصناف تحت حد الطلب: **${low} صنف** تحتاج إعادة توريد [تحت الحد]` : ''
        }`,
      );
    } else if (read.tool === 'reports.low_stock') {
      if (rows.length === 0) {
        parts.push('**حالة المخزون مستقرة**\nلا توجد أي أصناف تحت حد الطلب حالياً؛ جميع الأصناف متوفرة ضمن المستويات الآمنة.');
        continue;
      }
      const list = rows
        .slice(0, 5)
        .map((row) => `- **${name(row)}**: ${num(row.quantity ?? row.quantity_on_hand)} من ${num(row.min_stock_limit)}`)
        .join('\n');
      parts.push(`**تنبيه حد الطلب (${rows.length} صنف)**\n${list}`);
    } else if (read.tool === 'reports.expiring_batches') {
      if (rows.length === 0) {
        parts.push('**صلاحية التشغيلات مستقرة**\nلا توجد دفعات قريبة من الانتهاء.');
        continue;
      }
      const list = rows
        .slice(0, 5)
        .map((row) => `- **${name(row)}** — تنتهي بعد **${num(row.days_left)} يوماً**`)
        .join('\n');
      parts.push(`**دفعات قريبة من الانتهاء (${rows.length} دفعة)**\n${list}`);
    } else if (read.tool === 'inventory.search_products' || read.tool === 'inventory.get_stock') {
      if (rows.length === 0) {
        parts.push('لم يتم العثور على أصناف مطابقة لبحثك.');
        continue;
      }
      const list = rows
        .slice(0, 5)
        .map((row) => `- **${name(row)}**: **${num(row.quantity ?? row.quantity_on_hand)}** ${String(row.unit ?? '')}`)
        .join('\n');
      parts.push(`${rows.length > 1 ? `**نتائج البحث (${rows.length})**` : '**النتيجة**'}\n${list}`);
    }
  }

  for (const proposal of proposals) {
    const tierLabel =
      proposal.risk_tier === 1
        ? 'طبقة ١ (منخفضة)'
        : proposal.risk_tier === 2
          ? 'طبقة ٢ (مالية)'
          : 'طبقة ٣ (جماعية)';
    if (proposal.status === 'pending_approval') {
      parts.push(`**مقترح عملية بانتظار الموافقة (${tierLabel})**\nيرجى مراجعته من بطاقة الموافقة واعتماده للتنفيذ.`);
    } else {
      parts.push(`**تم اعتماد مقترح العملية (${tierLabel})**\nتمت الموافقة وجارٍ تنفيذ العملية.`);
    }
  }

  if (parts.length === 0) {
    parts.push(
      'اختر ما تحتاجه: عرض المخزون، البحث عن صنف، أو تجهيز تسوية مخزون.',
    );
  }
  return parts.join('\n\n');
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
    | 'tool.denied'
    | 'run.step'
    | 'answer.ungrounded_numbers';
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
  /**
   * Result of the "no ungrounded number" check over the final answer.
   *
   * `ok: false` means the answer contained at least one number that no tool
   * result in this run supports. The answer is still returned (blocking text
   * would be worse UX than a visible audit flag) but the event stream carries
   * `answer.ungrounded_numbers` so the UI/log can surface it and it can be
   * alerted on. Nothing here ever rewrites the text.
   */
  readonly numericGrounding?: NumericGuardResult;
  /** Active multi-step conversational task state to persist for the next turn. */
  readonly activeTask?: ActiveTask | null;
  /** Contextual clickable reply chips rendered beneath the assistant response. */
  readonly suggestedReplies?: readonly SuggestedReply[];
  /** Signals the HTTP layer to chain invoice proposal creation after tier-1 product creation executes. */
  readonly pendingChainedInvoice?: boolean;
}

export interface RunOrchestratorOptions {
  model: ModelPort;
  /** Kill-switch state for the tenant (checked before the model runs). */
  killSwitchActive?: boolean;
  /** Random run-id source (defaults to crypto.randomUUID). */
  newRunId?: () => string;
  /** Max continuation rounds after the first model turn (default 3). */
  maxFollowUpRounds?: number;
  /** Hard cap on dispatched tool calls per run (default 12). */
  maxToolCalls?: number;
  /**
   * Enforce that the final answer states no number that is absent from a tool
   * result (default true). Detection only — see `RunResult.numericGrounding`.
   */
  enforceNumericGrounding?: boolean;
  /**
   * Enable Layer 2 guided conversational task workflows (disambiguation,
   * duplicate checks, slot-filling, and multi-step invoice/party creation).
   * Enabled in production HTTP runs; opt-in for unit tests.
   */
  enableGuidedWorkflows?: boolean;
}

const DEFAULT_MAX_FOLLOW_UP_ROUNDS = 3;
const DEFAULT_MAX_TOOL_CALLS = 12;

/**
 * Creates the run orchestrator. One instance per server; runs are stateless
 * (history is passed in by the HTTP layer, which owns the conversation).
 */
export function createRunOrchestrator(options: RunOrchestratorOptions) {
  const core = new AgentCore();
  const {
    model,
    killSwitchActive = false,
    newRunId = () => crypto.randomUUID(),
    maxFollowUpRounds = DEFAULT_MAX_FOLLOW_UP_ROUNDS,
    maxToolCalls = DEFAULT_MAX_TOOL_CALLS,
    enforceNumericGrounding = true,
    enableGuidedWorkflows = false,
  } = options;
  const roundLimit = Number.isFinite(maxFollowUpRounds) && maxFollowUpRounds >= 0
    ? Math.floor(maxFollowUpRounds)
    : DEFAULT_MAX_FOLLOW_UP_ROUNDS;
  const callLimit = Number.isFinite(maxToolCalls) && maxToolCalls > 0
    ? Math.floor(maxToolCalls)
    : DEFAULT_MAX_TOOL_CALLS;

  return async function run(input: {
    message: string;
    history?: readonly ConversationTurn[];
    activeTask?: ActiveTask | null;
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

    // Layer 2: Conversational Task & Workflow Orchestrator (Understand -> Clarify -> Prepare -> Validate -> Confirm -> Execute)
    if (enableGuidedWorkflows) {
      try {
        const guided = await runGuidedTaskTurn({
          message: input.message,
          activeTask: input.activeTask,
          core,
          ctx: input.ctx,
          runId,
        });
        if (guided.handled) {
          const cleanReads: ReadEnvelope[] = guided.reads.map((r) => {
            emit('tool.read', { tool: r.tool });
            return { ...r, result: sanitizeResultDeep(r.result) };
          });
          for (const p of guided.proposals) {
            emit('proposal.previewed', {
              proposal_id: p.proposal_id,
              risk_tier: p.risk_tier,
              status: p.status,
            });
          }
          emit('run.completed', { run_id: runId });
          return {
            runId,
            text: guided.text,
            reads: cleanReads,
            proposals: guided.proposals,
            events,
            activeTask: guided.activeTask,
            suggestedReplies: guided.suggestedReplies,
            pendingChainedInvoice: guided.pendingChainedInvoice,
          };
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
          text: '',
          reads: [],
          proposals: [],
          events,
          activeTask: input.activeTask ?? null,
          error: {
            code: err?.sqlstate ?? 'XX000',
            message: e instanceof Error ? e.message : String(e),
          },
        };
      }
    }

    const taskContextHint = formatActiveTaskForPrompt(input.activeTask);
    const modelHistory: ConversationTurn[] = taskContextHint
      ? [...(input.history ?? []), { role: 'assistant', text: taskContextHint }]
      : [...(input.history ?? [])];

    // Step 3: the model chooses tools (it never executes).
    let turn: ModelTurn;
    try {
      turn = await model.complete({ message: input.message, history: modelHistory, ctx: input.ctx });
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

    // Steps 4-6: route each call through the same server-side gate.
    const reads: ReadEnvelope[] = [];
    const proposals: ProposalEnvelope[] = [];
    const dispatchedCalls: ToolCall[] = [];
    // Repeated identical calls are never re-dispatched (a looping model must
    // not burn reads/writes or duplicate a proposal) and total calls are
    // capped per run.
    const seenCalls = new Set<string>();
    let callBudgetReached = false;

    const dispatch = async (
      calls: readonly ToolCall[],
    ): Promise<{ executed: number; duplicates: number }> => {
      let executed = 0;
      let duplicates = 0;
      for (const call of calls) {
        const key = callKey(call);
        if (seenCalls.has(key)) {
          duplicates += 1;
          continue;
        }
        if (dispatchedCalls.length >= callLimit) {
          callBudgetReached = true;
          break;
        }
        seenCalls.add(key);
        dispatchedCalls.push(call);

        const meta = core.getTool(call.name);
        if (meta?.mode === 'write') {
          // Fail-fast pre-flight (the SQL layer re-checks inside the tx).
          assertWriteAllowed(input.ctx, killSwitchActive);
        }
        const outcome: ToolCallOutcome = await core.call(call, input.ctx, runId);
        executed += 1;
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
      return { executed, duplicates };
    };

    try {
      await dispatch(turn.calls);

      // Bounded continuation loop. A single-step tool model often resolves the
      // product first (search → get_stock) and only then can propose the write
      // with the real record id. Every round still goes through `dispatch`,
      // so the gate, role check, kill switch and dedupe apply identically.
      let round = 0;
      while (
        model.followUp &&
        round < roundLimit &&
        !callBudgetReached &&
        proposals.length === 0 &&
        reads.length > 0 &&
        looksLikeWrite(input.message)
      ) {
        // Resolve anaphora ("ذلك", "هذا الصنف", "the previous item") to the
        // most recent read result so the model can propose the write without
        // the user repeating the product name. Ambiguous reads inject NO id:
        // the run stops and the answer lists the candidates instead of
        // silently acting on the wrong product.
        let followUpMessage = input.message;
        const ana = resolveAnaphora(input.message, reads);
        if (ana.ambiguous) break;
        if (ana.resolved && ana.itemId) {
          followUpMessage = `${input.message}\n\n[تلميح: "${ana.itemName}"${ana.itemCode ? ` (الكود: ${ana.itemCode})` : ''} (المعرف: ${ana.itemId})]`;
        }

        let follow: ModelTurn;
        try {
          follow = await model.followUp({
            message: followUpMessage,
            history: input.history ?? [],
            reads,
            calls: dispatchedCalls,
            round: round + 1,
            ctx: input.ctx,
          });
        } catch {
          // The continuation is best-effort; earlier reads remain available.
          break;
        }

        round += 1;
        const outcome = await dispatch(follow.calls);
        emit('run.step', {
          round,
          executed: outcome.executed,
          duplicates: outcome.duplicates,
          reads: reads.length,
          proposals: proposals.length,
        });
        if (!turn.text.trim() && follow.text.trim()) turn = { ...turn, text: follow.text };

        // No new work means the model is done: asking again would just repeat
        // the same (already-known) observation.
        if (outcome.executed === 0) break;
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

    // Step 7: turn the executed reads into a human answer. Live providers
    // often return tool calls with empty text (tool call and text are mutually
    // exclusive in one step), so a second no-tools completion is required.
    let finalText = turn.text;
    if (reads.length > 0 || proposals.length > 0) {
      if (model.summarize) {
        try {
          const summary = await model.summarize({
            message: input.message,
            text: turn.text,
            history: modelHistory,
            reads,
            proposals,
            ctx: input.ctx,
          });
          if (typeof summary === 'string' && summary.trim()) finalText = summary.trim();
        } catch {
          // A failed summary must never fail an otherwise successful run.
        }
      }
      if (!finalText.trim()) finalText = fallbackSummary(reads, proposals);
    }

    // Step 8: the answer may only quote numbers a tool produced.
    let numericGrounding: NumericGuardResult | undefined;
    if (enforceNumericGrounding && finalText.trim()) {
      numericGrounding = checkNumericGrounding(finalText, reads, proposals);
      if (!numericGrounding.ok) {
        emit('answer.ungrounded_numbers', {
          count: numericGrounding.ungrounded.length,
          values: numericGrounding.ungrounded.map((finding) => finding.raw),
          checked: numericGrounding.checked,
          grounded: numericGrounding.grounded,
        });
      }
    }

    emit('run.completed', { run_id: runId });
    return {
      runId,
      text: finalText,
      reads,
      proposals,
      events,
      numericGrounding,
      activeTask: input.activeTask ?? null,
    };
  };
}