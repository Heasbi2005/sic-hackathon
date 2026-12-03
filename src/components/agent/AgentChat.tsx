/**
 * src/components/agent/AgentChat.tsx — the assistant conversation surface.
 *
 * Blueprint §12/§11.5 client contract:
 *  - every turn POSTs {message, history} to /api/agent/runs and renders the
 *    server's answer: text, read tables (ResultTable), proposal cards
 *    (ApprovalCard), executed results with Undo;
 *  - the run's SSE channel (/runs/:id/events) is opened after the response
 *    and keeps cards live (approval/executed/reversed events);
 *  - refresh resilience: the active run_id is kept in sessionStorage and the
 *    EventSource resumes with ?last_event_id= (the server replays strictly
 *    id > lastEventId);
 *  - the client stores NO logic and NO secrets — only display state.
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

/** Merge server-fresh proposal states into a run's proposal list. */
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

  /** Refresh proposal states from the inbox and overlay them on cards. */
  const refreshOverlay = useCallback(async () => {
    try {
      const res = await fetchApprovals('all');
      setProposalOverlay(
        new Map((res.items ?? []).map((i) => [String(i.id ?? i.proposal_id ?? ''), i])),
      );
    } catch {
      /* overlay is best-effort; the inbox page is the source of truth */
    }
  }, []);

  /** Open (or resume) the SSE channel for a run. */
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
        void ev;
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
      es.onerror = () => {
        /* EventSource reconnects natively (and sends Last-Event-ID); nothing
           to do here — the browser handles backoff. */
      };
    },
    [refreshOverlay, onProposalChange],
  );

  // Refresh-resilience: resume the last active run's stream on mount.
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

    // Conversation history: recent agent texts only (the server validates
    // and sanitises; the client holds no tool logic).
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
      if ((run.proposals ?? []).length > 0) onProposalChange?.();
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
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-1 pb-4">
        {resumedRun && messages.length === 0 && (
          <div className="rounded-2xl bg-indigo-50 p-3 text-center text-[11px] text-indigo-700">
            🔁 تم استعادة البث الحي لآخر تشغيل ({resumedRun.slice(0, 8)}…). أرسل رسالة لبدء محادثة جديدة.
          </div>
        )}
        {messages.length === 0 && (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <div className="text-3xl">🤖</div>
            <div className="mt-2 text-sm font-bold text-slate-800">المساعد الذكي للمخزون</div>
            <div className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500">
              اسألني عن الملخص أو الأصناف تحت حد الطلب أو الدفعات القريبة من الانتهاء،
              أو اطلب تسوية مخزون — عمليات الكتابة تمر دائماً بمعاينة وبطاقة موافقة،
              والوكيل لا ينفذ أي تعديل بنفسه.
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {['ملخص المخزون', 'الأصناف تحت حد الطلب', 'الدفعات القريبة من الانتهاء'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setInput(s)}
                  className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-start">
              <div className="max-w-[85%] rounded-3xl rounded-bl-md bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-xs">
                {m.text}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex justify-end">
              <div className="w-full max-w-[92%] space-y-3">
                {m.error && (
                  <div className="rounded-2xl bg-rose-50 p-3 text-xs text-rose-700" role="alert">
                    {m.error}
                  </div>
                )}
                {m.text && (
                  <div className="rounded-3xl rounded-br-md border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-800 shadow-xs">
                    {m.text}
                  </div>
                )}
                {m.run?.error && !m.text && (
                  <div className="rounded-2xl bg-rose-50 p-3 text-xs text-rose-700" role="alert">
                    {arabicErrorText(m.run.error)}
                  </div>
                )}
                {(m.run?.reads ?? []).map((r, i) => (
                  <ResultTable key={`${m.id}-read-${i}`} tool={r.tool} result={r.result} />
                ))}
                {m.run && mergeStatuses(m.run.proposals ?? [], proposalOverlay).map((p, i) => {
                  const pid = String(p.id ?? p.proposal_id ?? i);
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
                        footer={
                          item.status === 'executed' && (item.risk_tier ?? 0) <= 1 ? (
                            <button
                              type="button"
                              onClick={() => void undo(pid)}
                              className="mt-2 w-full cursor-pointer rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
                            >
                              ↩️ تراجع عن التنفيذ (Undo)
                            </button>
                          ) : undefined
                        }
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
          ),
        )}
        {sending && (
          <div className="flex justify-end">
            <div className="rounded-3xl rounded-br-md border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-400 shadow-xs">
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
            className="cursor-pointer rounded-2xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            إرسال
          </button>
        </form>
      </div>
    </div>
  );
};