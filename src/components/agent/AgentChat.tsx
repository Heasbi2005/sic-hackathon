/**
 * src/components/agent/AgentChat.tsx — the assistant conversation surface.
 *
 * Redesigned for a clean, conversational AI experience:
 *  - Simple message bubbles (user left, agent right)
 *  - Approval cards only render when an operation genuinely needs approval
 *  - Direct-execution results (tier ≤ 1) confirm inline in the agent message
 *  - Read results render as compact tables inline
 *  - Modern message composer with Enter-to-send
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  postRun,
  openRunEventStream,
  fetchApprovals,
  reverseProposal,
  arabicErrorText,
  AgentApiError,
  type RunResponse,
  type ProposalItem,
} from './client';
import { ResultTable } from './ResultTable';
import { ApprovalCard } from './ApprovalCard';

interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly text: string;
  readonly run?: RunResponse;
  readonly error?: string;
}

const SESSION_RUN_KEY = 'agent_active_run';
const SESSION_LAST_EVENT_KEY = 'agent_last_event_id';

function mergeStatuses(
  proposals: readonly ProposalItem[],
  fresh: ReadonlyMap<string, ProposalItem>,
): ProposalItem[] {
  return proposals.map((p) => {
    const id = String(p.id ?? p.proposal_id ?? '');
    const hit = fresh.get(id);
    return hit ? { ...p, ...hit } : p;
  });
}

/** Whether a proposal needs an interactive approval card (tier ≥ 2). */
function needsApproval(p: ProposalItem): boolean {
  const tier = p.risk_tier ?? 0;
  const status = String(p.status ?? '');
  return tier > 1 && status === 'pending_approval';
}

export const AgentChat: React.FC<{ onProposalChange?: () => void }> = ({ onProposalChange }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [proposalOverlay, setProposalOverlay] = useState<Map<string, ProposalItem>>(new Map());
  const [undoTokens, setUndoTokens] = useState<Map<string, string>>(new Map());
  const [resumedRun, setResumedRun] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const refreshOverlay = useCallback(async () => {
    try {
      const res = await fetchApprovals('all');
      setProposalOverlay(
        new Map((res.items ?? []).map((i) => [String(i.id ?? i.proposal_id ?? ''), i])),
      );
    } catch {
      /* overlay is best-effort */
    }
  }, []);

  const subscribe = useCallback(
    (runId: string, lastEventId = 0) => {
      esRef.current?.close();
      const url =
        lastEventId > 0
          ? `/api/agent/runs/${encodeURIComponent(runId)}/events?last_event_id=${lastEventId}`
          : `/api/agent/runs/${encodeURIComponent(runId)}/events`;
      const es = new EventSource(url, { withCredentials: true });
      esRef.current = es;

      const handler = (typeName: string) => (ev: MessageEvent) => {
        try {
          sessionStorage.setItem(SESSION_LAST_EVENT_KEY, String((ev as MessageEvent & { lastEventId?: string }).lastEventId ?? ''));
        } catch { /* storage may be unavailable */ }
        if (
          typeName === 'proposal.approved' ||
          typeName === 'proposal.rejected' ||
          typeName === 'proposal.executed' ||
          typeName === 'proposal.failed' ||
          typeName === 'proposal.reversed'
        ) {
          void refreshOverlay();
          onProposalChange?.();
        }
        if (typeName === 'stream.end' || typeName === 'stream.error') {
          es.close();
          if (esRef.current === es) esRef.current = null;
        }
      };

      for (const type of [
        'proposal.approved',
        'proposal.rejected',
        'proposal.executed',
        'proposal.failed',
        'proposal.reversed',
      ]) {
        es.addEventListener(type, handler(type));
      }
      es.addEventListener('stream.end', handler('stream.end'));
      es.addEventListener('stream.error', handler('stream.error'));
      es.onerror = () => { /* EventSource reconnects natively */ };
    },
    [refreshOverlay, onProposalChange],
  );

  useEffect(() => {
    let runId: string | null = null;
    let lastEventId = 0;
    try {
      runId = sessionStorage.getItem(SESSION_RUN_KEY);
      lastEventId = Number(sessionStorage.getItem(SESSION_LAST_EVENT_KEY) ?? 0) || 0;
    } catch { /* ignore */ }
    if (runId) {
      setResumedRun(runId);
      subscribe(runId, lastEventId);
    }
    void refreshOverlay();
    return () => esRef.current?.close();
  }, []);

  async function send() {
    const message = input.trim();
    if (!message || sending) return;
    setInput('');
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: message },
    ]);

    const history = messages
      .filter((m) => m.role === 'agent' && m.text)
      .slice(-6)
      .map((m) => ({ text: m.text }));

    try {
      const run = await postRun(message, history);
      setMessages((prev) => [
        ...prev,
        { id: `a-${run.run_id}`, role: 'agent', text: run.text, run },
      ]);
      const tokens = new Map(undoTokens);
      for (const ex of run.executed ?? []) {
        if (ex.undo_token) tokens.set(ex.proposal_id, ex.undo_token);
      }
      setUndoTokens(tokens);
      try {
        sessionStorage.setItem(SESSION_RUN_KEY, run.run_id);
        sessionStorage.removeItem(SESSION_LAST_EVENT_KEY);
      } catch { /* ignore */ }
      subscribe(run.run_id, 0);
      void refreshOverlay();
      if ((run.proposals ?? []).some((p) => needsApproval(p))) onProposalChange?.();
    } catch (e) {
      const text =
        e instanceof AgentApiError && e.body.sqlstate === '45005'
          ? arabicErrorText(e)
          : `تعذّر تنفيذ الطلب: ${arabicErrorText(e)}`;
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'agent', text: '', error: text },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function undo(proposalId: string) {
    try {
      await reverseProposal(proposalId, 'تراجع من المحادثة', undoTokens.get(proposalId));
      await refreshOverlay();
      setMessages((prev) =>
        prev.map((m) =>
          m.run
            ? {
                ...m,
                run: {
                  ...m.run,
                  execution_errors: [
                    ...m.run.execution_errors.filter((x) => x.proposal_id !== proposalId),
                  ],
                },
              }
            : m,
        ),
      );
      onProposalChange?.();
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        { id: `undo-err-${Date.now()}`, role: 'agent', text: '', error: `فشل التراجع: ${arabicErrorText(e)}` },
      ]);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col" dir="rtl">
      {/* Transcript */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pb-6">
        {resumedRun && messages.length === 0 && (
          <div className="rounded-2xl bg-indigo-50 p-3 text-center text-[11px] text-indigo-700">
            🔁 تم استعادة البث الحي لآخر تشغيل ({resumedRun.slice(0, 8)}…). أرسل رسالة لبدء محادثة جديدة.
          </div>
        )}
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="text-4xl mb-3">🤖</div>
            <div className="text-sm font-medium text-slate-800">المساعد الذكي للمخزون</div>
            <div className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
              اسألني عن المخزون، الأصناف، العملاء، الموردين، أو أي عملية—Senza تعقيدات.
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className="flex justify-start">
            {/* User message */}
            <div className="max-w-[80%] rounded-2xl rounded-bl-md bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm" dir="rtl">
              {m.text}
            </div>
          </div>
        ))}
        {messages.map((m) => {
          if (m.role === 'user') return null;
          return (
            <div key={m.id} className="flex justify-end">
              <div className="w-full max-w-[90%] space-y-3">
                {m.error && (
                  <div className="rounded-2xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-700" role="alert" dir="rtl">
                    {m.error}
                  </div>
                )}
                {m.text && (
                  <div className="rounded-2xl border border-slate-100 bg-white px-4 py-2.5 text-sm text-slate-800 shadow-sm" dir="rtl">
                    {m.text}
                  </div>
                )}
                {m.run?.error && !m.text && (
                  <div className="rounded-2xl bg-rose-50 border border-rose-100 p-3 text-xs text-rose-700" role="alert">
                    {arabicErrorText(m.run.error)}
                  </div>
                )}
                {(m.run?.reads ?? []).map((r, i) => (
                  <ResultTable key={`${m.id}-read-${i}`} tool={r.tool} result={r.result} />
                ))}
                {(m.run?.executed ?? []).map((ex, i) => {
                  const tier = ex.risk_tier ?? 0;
                  return tier <= 1 ? (
                    <div key={`${m.id}-exec-${i}`} className="mt-2 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 flex items-center gap-2" dir="rtl">
                      <span className="text-xs font-bold">✅ تم التنفيذ</span>
                      <span>{String(ex.result?.message ?? 'تم تنفيذ الطلب بنجاح.')}</span>
                      {ex.undo_token && (
                        <button
                          type="button"
                          onClick={() => void undo(ex.proposal_id)}
                          className="ml-auto cursor-pointer rounded-md border border-emerald-200 bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-200"
                        >
                          تراجع
                        </button>
                      )}
                    </div>
                  ) : null;
                })}
                {mergeStatuses(m.run?.proposals ?? [], proposalOverlay).map((p, i) => {
                  const pid = String(p.id ?? p.proposal_id ?? i);
                  if (!needsApproval(p)) return null;
                  const executedHit = (m.run?.executed ?? []).find((x) => x.proposal_id === pid);
                  const failedHit = (m.run?.execution_errors ?? []).find((x) => x.proposal_id === pid);
                  const item: ProposalItem = executedHit
                    ? {
                        ...p,
                        status: executedHit.status === 'executed' ? 'executed' : p.status,
                        executed_at: executedHit.executed_at ?? p.executed_at,
                        result: (executedHit.result as Record<string, unknown>) ?? p.result,
                        risk_tier: executedHit.risk_tier ?? p.risk_tier,
                      }
                    : p;
                  return (
                    <div key={`${m.id}-prop-${i}`} className="space-y-2">
                      <ApprovalCard
                        item={item}
                        onDecided={() => { void refreshOverlay(); onProposalChange?.(); }}
                      />
                      {failedHit && (
                        <div className="rounded-2xl bg-rose-50 p-2 text-[11px] text-rose-700">
                          فشل التنفيذ ({failedHit.code}): {failedHit.message}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )
        })}
        {sending && (
          <div className="flex justify-end">
            <div className="rounded-2xl border border-slate-100 bg-white px-4 py-2.5 text-xs text-slate-400 shadow-sm">
              <span className="inline-block animate-pulse">🤖 الوكيل يفكر…</span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200 bg-white p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="اكتب طلبك… (مثال: وريني الأصناف تحت حد الطلب)"
            aria-label="رسالة إلى المساعد الذكي"
            disabled={sending}
            className="flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none focus:border-indigo-400 focus:bg-white disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || input.trim().length === 0}
            className="cursor-pointer rounded-2xl bg-indigo-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:opacity-60"
          >
            إرسال
          </button>
        </form>
      </div>
    </div>
  );
};
