/**
 * src/components/agent/AgentChat.tsx — the assistant conversation surface.
 *
 * Dashboard conversation surface:
 *  - Compact archive bar, document-style turns, and a rectangular composer
 *  - Approval cards only when an operation needs confirmation
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CircleCheck,
  FileText,
  History,
  Package,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import {
  postRun,
  fetchApprovals,
  reverseProposal,
  errorText,
  AgentApiError,
  type ActiveTask,
  type ProposalItem,
} from './client';
import { AgentMessageContent } from './AgentMessageContent';
import { InvoiceUploadCard } from './InvoiceUploadCard';
import { ResultTable, hasDisplayableReadData } from './ResultTable';
import { ApprovalCard } from './ApprovalCard';
import { buildConversationHistory, summarizeToolResults } from './history';
import { recordRouteForTool } from '../../config/routes';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { useOptionalAiMention } from '../../context/AiMentionContext';
import { useAuth } from '../../context/AuthContext';
import { HesabiAgentMark } from '../brand/HesabiAgentMark';
import { Button } from '../ui';
import {
  createConversationId,
  loadArchive,
  saveArchive,
  titleFromMessages,
  upsertConversation,
  type StoredChatMessage,
  type StoredConversation,
} from './conversationStore';

type ChatMessage = StoredChatMessage;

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

/** First record-ish id found in an execution result (server data, display only). */
function resultRecordId(result: Record<string, unknown> | null | undefined): string | null {
  if (!result) return null;
  for (const key of ['id', 'record_id', 'company_id', 'customer_id', 'supplier_id', 'invoice_id', 'voucher_id', 'audit_id']) {
    const v = result[key];
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

/**
 * Deep-link target for an executed write.
 *
 * Delegates to the shared route table: this function used to build retired URLs
 * (`/accounts`, `/products/:id`, `/invoices`), and the shell's legacy redirect
 * then unmounted the page under the user's feet.
 */
function viewPathFor(tool: string, id: string | null, role?: string | null): string | null {
  return recordRouteForTool(tool, id, role);
}

/**
 * Opening prompts. The labels are also the literal sentences sent, so they are
 * phrased the way a shop owner speaks and they land on the eval corpus intents
 * (see src/agent/evals/corpus.ts) rather than on free-form prose.
 */
const QUICK_CHIPS: ReadonlyArray<{ icon: React.ComponentType<{ className?: string }>; labelKey: string }> = [
  { icon: FileText, labelKey: 'agent.chip.intake' },
  { icon: Package, labelKey: 'agent.chip.lowStock' },
  { icon: BarChart3, labelKey: 'agent.chip.plan' },
  { icon: ShoppingCart, labelKey: 'agent.chip.addProduct' },
];

function tokensToRecord(tokens: Map<string, string>): Record<string, string> {
  return Object.fromEntries(tokens.entries());
}

function recordToTokens(record: Record<string, string> | undefined): Map<string, string> {
  return new Map(Object.entries(record || {}));
}

export interface QueuedAgentPrompt {
  id: number;
  text: string;
}

export const AgentChat: React.FC<{
  onProposalChange?: () => void;
  active?: boolean;
  queuedPrompt?: QueuedAgentPrompt | null;
  onQueuedPromptConsumed?: () => void;
}> = ({
  onProposalChange,
  active = true,
  queuedPrompt = null,
  onQueuedPromptConsumed,
}) => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const { currentUser } = useAuth();
  const mention = useOptionalAiMention();
  const ownerId = currentUser?.id || 'anon';
  const initialArchive = useMemo(() => loadArchive(ownerId), [ownerId]);
  const initialActive = useMemo(() => {
    const found = initialArchive.conversations.find(item => item.id === initialArchive.activeId);
    return found || initialArchive.conversations[0] || null;
  }, [initialArchive]);

  const [activeId, setActiveId] = useState(() => initialActive?.id || createConversationId());
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialActive?.messages ?? []);
  const [activeTask, setActiveTask] = useState<ActiveTask | null>(() => initialActive?.activeTask ?? null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [proposalOverlay, setProposalOverlay] = useState<Map<string, ProposalItem>>(new Map());
  const [undoTokens, setUndoTokens] = useState<Map<string, string>>(
    () => recordToTokens(initialActive?.undoTokens),
  );
  const [resumedRun, setResumedRun] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const persistTimer = useRef<number | undefined>(undefined);
  const consumedPromptIdRef = useRef<number>(0);

  useEffect(() => {
    if (!active || !queuedPrompt || sending) return;
    if (queuedPrompt.id === consumedPromptIdRef.current) return;
    consumedPromptIdRef.current = queuedPrompt.id;
    onQueuedPromptConsumed?.();
    void send(queuedPrompt.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by monotonic prompt id
  }, [active, queuedPrompt, sending]);

  useEffect(() => {
    if (!active) return;
    const thread = threadRef.current;
    if (!thread) return;
    // jsdom and a few embedded webviews do not implement Element.scrollTo.
    // Keep the conversation usable there while retaining smooth browser scrolling.
    if (typeof thread.scrollTo === 'function') {
      thread.scrollTo({ top: thread.scrollHeight, behavior: 'auto' });
    } else {
      thread.scrollTop = thread.scrollHeight;
    }
  }, [messages, sending, activeId, active]);

  // Auto-grow the composer textarea (capped).
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const timeLabel = useCallback(
    (ts: number) =>
      new Date(ts).toLocaleTimeString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }),
    [locale],
  );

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

  const persistNow = useCallback(() => {
    const current: StoredConversation = {
      id: activeId,
      title: titleFromMessages(messages, t('agent.untitledChat')),
      updatedAt: Date.now(),
      messages,
      undoTokens: tokensToRecord(undoTokens),
      activeRunId: messages.reduce<string | null>((last, message) => message.run?.run_id || last, null),
      activeTask,
    };
    const existing = loadArchive(ownerId);
    saveArchive(ownerId, upsertConversation(existing, current));
  }, [activeId, activeTask, messages, ownerId, t, undoTokens]);

  useEffect(() => {
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => persistNow(), 200);
    return () => {
      if (persistTimer.current) window.clearTimeout(persistTimer.current);
    };
  }, [persistNow]);

  useEffect(() => {
    return () => persistNow();
  }, [persistNow]);

  useEffect(() => {
    let runId: string | null = initialActive?.activeRunId || null;
    let lastEventId = 0;
    try {
      if (!runId) runId = sessionStorage.getItem(SESSION_RUN_KEY);
      lastEventId = Number(sessionStorage.getItem(SESSION_LAST_EVENT_KEY) ?? 0) || 0;
    } catch { /* ignore */ }
    if (runId && messages.length > 0) {
      setResumedRun(runId);
      subscribe(runId, lastEventId);
    }
    void refreshOverlay();
    return () => esRef.current?.close();
  }, []);

  const archived = loadArchive(ownerId).conversations;

  function applyConversation(conversation: StoredConversation | null, persistCurrent = true) {
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    if (persistCurrent) persistNow();
    esRef.current?.close();
    const nextId = conversation?.id || createConversationId();
    const nextMessages = conversation?.messages ?? [];
    setActiveId(nextId);
    setMessages(nextMessages);
    setActiveTask(conversation?.activeTask ?? null);
    setUndoTokens(recordToTokens(conversation?.undoTokens));
    setArchiveOpen(false);
    setResumedRun(conversation?.activeRunId || null);
    try {
      if (conversation?.activeRunId) {
        sessionStorage.setItem(SESSION_RUN_KEY, conversation.activeRunId);
      } else {
        sessionStorage.removeItem(SESSION_RUN_KEY);
        sessionStorage.removeItem(SESSION_LAST_EVENT_KEY);
      }
    } catch { /* ignore */ }
    if (conversation?.activeRunId) subscribe(conversation.activeRunId, 0);
  }

  function startNewChat() {
    applyConversation(null);
  }

  function deleteConversation(id: string) {
    if (id !== activeId) persistNow();
    const existing = loadArchive(ownerId);
    const remaining = existing.conversations.filter(item => item.id !== id);
    const nextActive = id === activeId ? remaining[0] || null : remaining.find(item => item.id === activeId) || remaining[0] || null;
    saveArchive(ownerId, {
      version: 1,
      activeId: nextActive?.id ?? null,
      conversations: remaining,
    });
    if (id === activeId) applyConversation(nextActive, false);
  }

  async function send(preset?: string) {
    const message = (preset ?? input).trim();
    if (!message || sending) return;
    setInput('');
    setSending(true);
    const section = mention?.mentionedSection;
    const outbound = section
      ? [
          message,
          '',
          'سياق الشاشة المشار إليه (اعتمد عليه في الإجابة، واستخدم أدوات القراءة إن احتجت أرقاماً أحدث):',
          `الصفحة: ${section.path}`,
          `القسم: ${section.title}`,
          section.summary ? `المحتوى الظاهر:\n${section.summary}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : message;
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: message, ts: Date.now() },
    ]);

    // Preserve the real chronological user/assistant sequence. Previously only
    // assistant prose was sent, which broke references like "the second one".
    const history = buildConversationHistory(
      messages.map((m) => ({
        role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
        text: m.text,
        toolSummary: m.run ? summarizeToolResults(m.run.reads) : undefined,
      })),
    );

    try {
      const run = await postRun(outbound, history, undefined, activeTask);
      setActiveTask(run.active_task ?? null);
      setMessages((prev) => [
        ...prev,
        { id: `a-${run.run_id}`, role: 'agent', text: run.text, ts: Date.now(), run },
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
          ? errorText(e, locale)
          : `${t('agent.errorPrefix')}: ${errorText(e, locale)}`;
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'agent', text: '', ts: Date.now(), error: text },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function undo(proposalId: string) {
    try {
      await reverseProposal(proposalId, locale === 'ar' ? 'تراجع من المحادثة' : 'Undone from chat', undoTokens.get(proposalId));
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
        { id: `undo-err-${Date.now()}`, role: 'agent', text: '', ts: Date.now(), error: `${t('agent.undoError')}: ${errorText(e, locale)}` },
      ]);
    }
  }

  const agentMark = <HesabiAgentMark className="size-8 shrink-0" />;
  const currentTitle = titleFromMessages(messages, t('agent.untitledChat'));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-card">
      <div className="flex shrink-0 items-center gap-2 border-b border-border-default px-4 py-2.5">
        <button
          type="button"
          onClick={() => setArchiveOpen(open => !open)}
          aria-expanded={archiveOpen}
          aria-label={t('agent.archiveTitle')}
          className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
            archiveOpen
              ? 'bg-surface-muted text-text-heading'
              : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
          }`}
        >
          <History className="size-4" aria-hidden="true" />
          <span>{t('agent.archive')}</span>
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-text-heading">{currentTitle}</p>
        <Button type="button" variant="outline" size="sm" icon={<Plus className="size-4" />} onClick={startNewChat}>
          {t('agent.newChat')}
        </Button>
      </div>

      {archiveOpen && (
        <div className="max-h-56 shrink-0 overflow-y-auto border-b border-border-default bg-surface-muted/50">
          {archived.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-text-muted">{t('agent.archiveEmpty')}</p>
          ) : (
            <ul>
              {archived.map(item => {
                const active = item.id === activeId;
                return (
                  <li key={item.id} className={`flex items-center gap-1 ${active ? 'bg-surface-card' : ''}`}>
                    <button
                      type="button"
                      onClick={() => applyConversation(item)}
                      className="min-h-11 min-w-0 flex-1 cursor-pointer px-4 py-2.5 text-start"
                    >
                      <span className="block truncate text-[15px] font-medium text-text-heading">{item.title}</span>
                      <span className="mt-0.5 block text-xs text-text-muted tabular-nums ltr-isolate">
                        {new Date(item.updatedAt).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteConversation(item.id)}
                      aria-label={t('agent.deleteChat')}
                      className="me-2 inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger-bg hover:text-danger-text"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div ref={threadRef} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
        {resumedRun && messages.length === 0 && (
          <div className="flex items-center justify-center gap-1.5 text-center text-xs text-text-muted" role="status">
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('agent.resumed')} ({resumedRun.slice(0, 8)}…). {t('agent.resumedHint')}
            </span>
          </div>
        )}

        {messages.length === 0 && (
          <div className="mx-auto flex max-w-xl flex-col items-start gap-4 pt-6">
            <HesabiAgentMark className="size-12" />
            <div>
              <h3 className="text-[17px] font-semibold text-text-heading">{t('agent.hello')}</h3>
              <p className="mt-1 text-[15px] leading-6 text-text-muted">{t('agent.heroDesc')}</p>
              {/* The boundary is the product promise: say it where the user starts. */}
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-text-muted">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                <span>{t('agent.heroSafety')}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {QUICK_CHIPS.map(chip => (
                <button
                  key={chip.labelKey}
                  type="button"
                  onClick={() => void send(t(chip.labelKey))}
                  disabled={sending}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-input bg-surface-card px-3.5 text-sm font-medium text-text-heading transition-colors duration-150 hover:bg-surface-muted disabled:opacity-60"
                >
                  <chip.icon className="size-4 text-text-muted" aria-hidden="true" />
                  {t(chip.labelKey)}
                </button>
              ))}
            </div>

            {/*
              The hero lists "أضف منتج" and "اعرض الأصناف" but had no way to get a
              purchase invoice IN. Invoice reading already exists (and is careful:
              every line is reviewed before anything is posted), so this only puts
              the entry point where the user already is, and hands off to that
              review — it never posts stock from here.
            */}
            <div className="w-full">
              <InvoiceUploadCard userId={currentUser?.id} />
            </div>
          </div>
        )}

        {messages.map((m, msgIdx) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[min(36rem,88%)]">
                <div
                  dir="auto"
                  className="rounded-md bg-navy px-4 py-3 text-[15px] leading-6 text-text-on-dark"
                >
                  {m.text}
                </div>
                <div className="mt-1.5 text-end text-xs text-text-subtle tabular-nums">{timeLabel(m.ts)}</div>
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-3">
              {agentMark}
              <div className="min-w-0 flex-1 space-y-3">
                {m.error && (
                  <div className="rounded-md border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-text" role="alert">
                    {m.error}
                  </div>
                )}
                {m.text && (
                  <div className="rounded-md bg-surface-muted/80 px-4 py-3">
                    <AgentMessageContent text={m.text} />
                    {m.run && ((m.run.reads?.length ?? 0) > 0 || (m.run.proposals?.length ?? 0) > 0) && (
                      <p className="mt-2 border-t border-border-default pt-2 text-xs text-text-muted ltr-isolate">
                        {locale === 'ar' ? 'مبني على: ' : 'Based on: '}
                        {[
                          ...new Set([
                            ...(m.run.reads ?? []).map(r => r.tool),
                            ...(m.run.proposals ?? []).map(p => p.tool),
                          ].filter(Boolean)),
                        ].join(', ')}
                      </p>
                    )}
                  </div>
                )}
                {m.run?.error && !m.text && (
                  <div className="rounded-md border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-text" role="alert">
                    {errorText(m.run.error, locale)}
                  </div>
                )}
                {(() => {
                  const seen = new Set<string>();
                  const dedupedReads = (m.run?.reads ?? []).filter(r => {
                    if (m.text.trim() && !hasDisplayableReadData(r.tool, r.result)) return false;
                    const sig = `${r.tool}:${JSON.stringify(r.result)}`;
                    if (seen.has(sig)) return false;
                    seen.add(sig);
                    return true;
                  });
                  if (dedupedReads.length === 0) return null;

                  const narrativeOnlyTools = new Set([
                    'intelligence.get_action',
                    'intelligence.simulate_scenario',
                    'intelligence.assess_risk',
                    'intelligence.backtest',
                    'intelligence.price_elasticity',
                    'intelligence.list_data_gaps',
                    'business.daily_brief',
                  ]);
                  const inlineReads = dedupedReads.filter(
                    r => !m.text.trim() || !narrativeOnlyTools.has(r.tool)
                  );
                  const foldedReads = dedupedReads.filter(
                    r => Boolean(m.text.trim()) && narrativeOnlyTools.has(r.tool)
                  );

                  return (
                    <>
                      {inlineReads.map((r, i) => (
                        <ResultTable key={`${m.id}-read-${i}`} tool={r.tool} result={r.result} />
                      ))}
                      {foldedReads.length > 0 && (
                        <details className="rounded-md border border-border-default bg-surface-card px-3 py-2 text-xs">
                          <summary className="cursor-pointer font-medium text-text-muted hover:text-text-heading">
                            {locale === 'ar' ? 'عرض البيانات الداعمة' : 'Show supporting data'}
                          </summary>
                          <div className="mt-2 space-y-2">
                            {foldedReads.map((r, i) => (
                              <ResultTable key={`${m.id}-folded-${i}`} tool={r.tool} result={r.result} />
                            ))}
                          </div>
                        </details>
                      )}
                    </>
                  );
                })()}
                {(m.run?.executed ?? []).map((ex, i) => {
                  const tier = ex.risk_tier ?? 0;
                  if (tier > 1) return null;
                  const result = (ex.result ?? null) as Record<string, unknown> | null;
                  const message = String(result?.message ?? t('agent.executedOk'));
                  const recId = resultRecordId(result);
                  const path = viewPathFor(ex.tool, recId, currentUser?.role);
                  return (
                    <div
                      key={`${m.id}-exec-${i}`}
                      className="flex items-center gap-3 rounded-md border border-success/30 bg-success-bg p-3"
                    >
                      <CircleCheck className="size-5 shrink-0 text-success" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-success-text">{message}</div>
                        {recId && (
                          <div className="mt-0.5 flex items-center gap-1 text-xs text-success-text">
                            <FileText className="size-3 shrink-0" aria-hidden="true" />
                            {t('agent.recordId')}: <span className="ltr-isolate">{recId}</span>
                          </div>
                        )}
                      </div>
                      {path && (
                        <Button type="button" variant="outline" size="sm" onClick={() => navigate(path)}>
                          {t('agent.view')}
                          <ArrowRight className="size-3.5 rtl-flip" aria-hidden="true" />
                        </Button>
                      )}
                      {ex.undo_token && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => void undo(ex.proposal_id)}>
                          {t('agent.undo')}
                        </Button>
                      )}
                    </div>
                  );
                })}
                {mergeStatuses(m.run?.proposals ?? [], proposalOverlay).map((p, i) => {
                  const pid = String(p.id ?? p.proposal_id ?? i);
                  if (!needsApproval(p)) return null;
                  const executedHit = (m.run?.executed ?? []).find(x => x.proposal_id === pid);
                  const failedHit = (m.run?.execution_errors ?? []).find(x => x.proposal_id === pid);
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
                        onDecided={() => {
                          void refreshOverlay();
                          onProposalChange?.();
                        }}
                      />
                      {failedHit && (
                        <div className="rounded-md bg-danger-bg p-2 text-xs text-danger-text" role="alert">
                          {failedHit.code}: {failedHit.message}
                        </div>
                      )}
                    </div>
                  );
                })}
                {(m.run?.execution_errors ?? [])
                  .filter((err) => {
                    const prop = (m.run?.proposals ?? []).find(
                      (p) => String(p.id ?? p.proposal_id ?? '') === err.proposal_id,
                    );
                    return !prop || !needsApproval(prop);
                  })
                  .map((err, i) => (
                    <div
                      key={`${m.id}-execerr-${i}`}
                      className="rounded-md border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs text-danger-text"
                      role="alert"
                    >
                      {err.message}
                    </div>
                  ))}
                {msgIdx === messages.length - 1 &&
                  !sending &&
                  (m.run?.suggested_replies?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {m.run!.suggested_replies!.map((chip, chipIdx) => (
                        <button
                          key={`${m.id}-reply-${chipIdx}`}
                          type="button"
                          onClick={() => void send(chip.value)}
                          disabled={sending}
                          className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-brand-600/35 bg-surface-card px-3.5 py-1.5 text-xs font-semibold text-brand-600 transition-colors hover:border-brand-600 hover:bg-brand-600 hover:text-white disabled:opacity-60"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  )}
                <div className="text-xs text-text-subtle tabular-nums">{timeLabel(m.ts)}</div>
              </div>
            </div>
          ),
        )}

        {sending && (
          <div className="flex items-start gap-3" role="status" aria-label={t('agent.thinking')}>
            {agentMark}
            <div className="rounded-md bg-surface-muted/80 px-4 py-3 text-sm text-text-muted">
              {t('agent.thinking')}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border-default bg-surface-card px-4 py-3 sm:px-6">
        {activeTask && (activeTask.status === 'collecting' || activeTask.status === 'confirming') && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-600/25 bg-surface-muted px-3 py-2 text-xs text-text-body">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-brand-600">
                {locale === 'ar'
                  ? activeTask.kind === 'add_party'
                    ? 'مهمة جارية: إضافة شركة/طرف'
                    : activeTask.kind === 'purchase_invoice'
                      ? 'مهمة جارية: فاتورة شراء'
                      : activeTask.kind === 'sales_invoice'
                        ? 'مهمة جارية: فاتورة بيع'
                        : 'مهمة جارية: إضافة صنف'
                  : activeTask.kind === 'add_party'
                    ? 'Active task: Add company/party'
                    : activeTask.kind === 'purchase_invoice'
                      ? 'Active task: Purchase invoice'
                      : activeTask.kind === 'sales_invoice'
                        ? 'Active task: Sales invoice'
                        : 'Active task: Add product'}
              </span>
              {activeTask.party.name && (
                <span className="rounded-full border border-border-default bg-surface-card px-2 py-0.5 text-[11px] font-medium text-text-heading">
                  {activeTask.party.name}
                </span>
              )}
              {activeTask.items[0] && (
                <span className="rounded-full border border-border-default bg-surface-card px-2 py-0.5 text-[11px] text-text-body">
                  {activeTask.items[0].productName ?? activeTask.items[0].queryName}
                  {activeTask.items[0].quantity != null && (
                    <>
                      {' · '}
                      <span className="ltr-isolate">
                        {activeTask.items[0].quantity}
                        {activeTask.items[0].unitMode === 'cartons'
                          ? activeTask.items[0].piecesPerCarton
                            ? ` × ${activeTask.items[0].piecesPerCarton}`
                            : locale === 'ar'
                              ? ' كراتين'
                              : ' cartons'
                          : locale === 'ar'
                            ? ' قطعة'
                            : ' pcs'}
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void send(locale === 'ar' ? 'إلغاء' : 'Cancel')}
              disabled={sending}
              className="shrink-0 cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-text-muted hover:bg-surface-card hover:text-danger-text"
            >
              {locale === 'ar' ? 'إلغاء المهمة' : 'Cancel task'}
            </button>
          </div>
        )}
        {mention?.mentionedSection && (
          <div className="mb-2 flex items-start gap-2 rounded-md border border-border-input bg-surface-muted px-3 py-2 text-sm text-text-body">
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-text-heading">{t('intel.mentionPinned')}</span>
              <span className="mx-1 text-text-muted">·</span>
              <span>{mention.mentionedSection.title}</span>
            </span>
            <button
              type="button"
              onClick={() => mention.setMentionedSection(null)}
              className="min-h-11 shrink-0 cursor-pointer px-2 font-medium text-text-heading hover:text-text-muted"
            >
              {t('intel.mentionClear')}
            </button>
          </div>
        )}
        <form
          onSubmit={e => {
            e.preventDefault();
            void send();
          }}
          className="flex flex-col gap-2"
        >
          <div className="flex items-end gap-2 rounded-lg border border-border-input bg-surface-card p-2 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
            <textarea
              ref={taRef}
              value={input}
              rows={1}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={t('agent.placeholder')}
              aria-label={t('agent.placeholder')}
              disabled={sending}
              dir={input.trim() ? 'auto' : undefined}
              className="max-h-40 min-h-11 w-full flex-1 resize-none bg-transparent px-2 py-2.5 text-start text-[15px] leading-6 text-text-heading outline-none placeholder:text-text-muted disabled:opacity-60"
            />
            <Button
              type="submit"
              variant="dark"
              size="md"
              icon={<Send className="size-4 rtl-flip" />}
              disabled={sending || input.trim().length === 0}
              aria-label={t('agent.sendAria')}
              className="shrink-0"
            >
              {t('agent.send')}
            </Button>
          </div>
          <p className="px-1 text-start text-xs leading-5 text-text-subtle">
            {locale === 'ar' ? (
              <>
                <span className="ltr-isolate">Enter</span>
                {' للإرسال · '}
                <span className="ltr-isolate">Shift+Enter</span>
                {' لسطر جديد'}
              </>
            ) : (
              t('agent.newLineHint')
            )}
          </p>
        </form>
      </div>
    </div>
  );
};
