/**
 * src/components/agent/AgentChat.tsx — the assistant conversation surface.
 *
 * Conversational AI layout (header lives in AgentPage):
 *  - Hero welcome card with quick-action chips when the transcript is empty
 *  - Message rows with avatars, bubbles, timestamps and read ticks
 *  - Approval cards only render when an operation genuinely needs approval
 *  - Direct-execution results (tier ≤ 1) confirm inline as success cards
 *    with an optional deep-link ("View") to the created record
 *  - Read results render as compact tables inline
 *  - Pill composer: attachment button, auto-growing textarea,
 *    Enter to send / Shift+Enter for a new line, circular send button
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  CheckCheck,
  CircleCheck,
  FileText,
  History,
  Package,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  ShoppingCart,
  Trash2,
  User,
} from 'lucide-react';
import {
  postRun,
  fetchApprovals,
  reverseProposal,
  errorText,
  AgentApiError,
  type ProposalItem,
} from './client';
import { AgentMessageContent } from './AgentMessageContent';
import { ResultTable, hasDisplayableReadData } from './ResultTable';
import { ApprovalCard } from './ApprovalCard';
import { buildConversationHistory, summarizeToolResults } from './history';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { useOptionalAiMention } from '../../context/AiMentionContext';
import { useAuth } from '../../context/AuthContext';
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

/** Deep-link target for an executed write, when the tool maps to a known page. */
function viewPathFor(tool: string, id: string | null): string | null {
  if (!id) return null;
  if (tool.startsWith('companies.')) return `/companies/${encodeURIComponent(id)}`;
  if (tool.startsWith('suppliers.')) return '/suppliers';
  if (tool.startsWith('customers.')) return '/accounts';
  if (tool.includes('invoice')) return '/invoices';
  if (tool.includes('product') || tool.includes('item') || tool.includes('stock')) {
    return `/products/${encodeURIComponent(id)}`;
  }
  if (tool.includes('audit')) return '/inventory-audit';
  return null;
}

const QUICK_CHIPS: ReadonlyArray<{ icon: React.ComponentType<{ className?: string }>; labelKey: string }> = [
  { icon: Package, labelKey: 'agent.chip.lowStock' },
  { icon: ShoppingCart, labelKey: 'agent.chip.addProduct' },
  { icon: BarChart3, labelKey: 'agent.chip.report' },
];

function tokensToRecord(tokens: Map<string, string>): Record<string, string> {
  return Object.fromEntries(tokens.entries());
}

function recordToTokens(record: Record<string, string> | undefined): Map<string, string> {
  return new Map(Object.entries(record || {}));
}

export const AgentChat: React.FC<{ onProposalChange?: () => void }> = ({ onProposalChange }) => {
  const { locale, isRtl, t } = useLocale();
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
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [proposalOverlay, setProposalOverlay] = useState<Map<string, ProposalItem>>(new Map());
  const [undoTokens, setUndoTokens] = useState<Map<string, string>>(
    () => recordToTokens(initialActive?.undoTokens),
  );
  const [resumedRun, setResumedRun] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const persistTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  // Auto-grow the composer textarea (capped).
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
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
    };
    const existing = loadArchive(ownerId);
    saveArchive(ownerId, upsertConversation(existing, current));
  }, [activeId, messages, ownerId, t, undoTokens]);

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
      const run = await postRun(outbound, history);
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

  const agentAvatar = (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-indigo-200 bg-indigo-100 text-indigo-600" aria-hidden="true">
      <Bot className="size-4" />
    </span>
  );
  const userAvatar = (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white" aria-hidden="true">
      <User className="size-4" />
    </span>
  );

  const currentTitle = titleFromMessages(messages, t('agent.untitledChat'));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface-card">
      <div className="flex shrink-0 items-center gap-2 border-b border-border-default px-3 py-2">
        <button
          type="button"
          onClick={() => setArchiveOpen(open => !open)}
          aria-expanded={archiveOpen}
          aria-label={t('agent.archiveTitle')}
          className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
            archiveOpen
              ? 'bg-brand-50 text-brand-700'
              : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
          }`}
        >
          <History className="size-4" aria-hidden="true" />
          <span>{t('agent.archive')}</span>
        </button>
        <p className="min-w-0 flex-1 truncate text-xs font-medium text-text-heading">{currentTitle}</p>
        <button
          type="button"
          onClick={startNewChat}
          aria-label={t('agent.newChatAria')}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-text-body transition-colors hover:bg-surface-muted hover:text-text-heading"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{t('agent.newChat')}</span>
        </button>
      </div>

      {archiveOpen && (
        <div className="max-h-56 shrink-0 overflow-y-auto border-b border-border-default bg-surface-muted/40">
          {archived.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-text-muted">{t('agent.archiveEmpty')}</p>
          ) : (
            <ul className="divide-y divide-border-default">
              {archived.map(item => {
                const active = item.id === activeId;
                return (
                  <li key={item.id} className={`flex items-center gap-1 ${active ? 'bg-brand-50' : ''}`}>
                    <button
                      type="button"
                      onClick={() => applyConversation(item)}
                      className="min-w-0 flex-1 cursor-pointer px-4 py-2.5 text-start"
                    >
                      <span className="block truncate text-sm font-medium text-text-heading">{item.title}</span>
                      <span className="mt-0.5 block text-[11px] text-text-muted tabular-nums ltr-isolate">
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
                      className="me-2 inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-danger-bg hover:text-danger-text"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Transcript */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-6">
        {resumedRun && messages.length === 0 && (
          <div className="flex items-center justify-center gap-1.5 rounded-md bg-surface-muted px-3 py-1.5 text-center text-[11px] text-text-muted" role="status">
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('agent.resumed')} ({resumedRun.slice(0, 8)}…). {t('agent.resumedHint')}
            </span>
          </div>
        )}

        {messages.length === 0 && (
          <div className="flex flex-col items-start gap-2.5 border-b border-border-default pb-3">
            <p className="text-xs text-text-muted">
              <span className="font-semibold text-text-heading">{t('agent.hello')}</span> — {t('agent.heroDesc')}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.labelKey}
                  type="button"
                  onClick={() => void send(t(chip.labelKey))}
                  disabled={sending}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border-default bg-surface-muted/50 px-2.5 py-1 text-xs font-medium text-text-body transition-colors hover:border-border-strong hover:text-text-heading disabled:opacity-60"
                >
                  <chip.icon className="size-3.5 text-brand-600" aria-hidden="true" />
                  {t(chip.labelKey)}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className={`flex items-end gap-2 ${isRtl ? 'justify-start' : 'justify-end'}`}>
              {isRtl ? userAvatar : null}
              <div className="max-w-[80%]">
                <div className="rounded-2xl rounded-ee-md bg-teal-700 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm">
                  {m.text}
                </div>
                <div className={`mt-1 flex items-center gap-1 text-[10px] text-slate-400 ${isRtl ? 'flex-row-reverse' : ''}`}>
                  <span>{timeLabel(m.ts)}</span>
                  <CheckCheck className="size-3 text-teal-600" aria-label="read" />
                </div>
              </div>
              {isRtl ? null : userAvatar}
            </div>
          ) : (
            <div key={m.id} className={`flex items-end gap-2 ${isRtl ? 'justify-end' : 'justify-start'}`}>
              {agentAvatar}
              <div className="w-full max-w-[90%] min-w-0 space-y-2">
                {m.error && (
                  <div className="rounded-2xl rounded-es-md border border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-700" role="alert">
                    {m.error}
                  </div>
                )}
                {m.text && (
                  <div className="w-fit max-w-full rounded-xl rounded-es-sm border border-border-default bg-surface-card px-3.5 py-2.5">
                    <AgentMessageContent text={m.text} />
                    {m.run && ((m.run.reads?.length ?? 0) > 0 || (m.run.proposals?.length ?? 0) > 0) && (
                      <p className="mt-1.5 border-t border-border-default pt-1 text-[10px] text-text-muted ltr-isolate">
                        {locale === 'ar' ? 'مبني على: ' : 'Based on: '}
                        {[...(m.run.reads ?? []).map(r => r.tool), ...(m.run.proposals ?? []).map(p => p.tool)]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    )}
                  </div>
                )}
                {m.run?.error && !m.text && (
                  <div className="rounded-2xl rounded-es-md border border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-700" role="alert">
                    {errorText(m.run.error, locale)}
                  </div>
                )}
                {(m.run?.reads ?? [])
                  .filter((r) => !m.text.trim() || hasDisplayableReadData(r.tool, r.result))
                  .map((r, i) => (
                    <ResultTable key={`${m.id}-read-${i}`} tool={r.tool} result={r.result} />
                  ))}
                {(m.run?.executed ?? []).map((ex, i) => {
                  const tier = ex.risk_tier ?? 0;
                  if (tier > 1) return null;
                  const result = (ex.result ?? null) as Record<string, unknown> | null;
                  const message = String(result?.message ?? t('agent.executedOk'));
                  const recId = resultRecordId(result);
                  const path = viewPathFor(ex.tool, recId);
                  return (
                    <div
                      key={`${m.id}-exec-${i}`}
                      className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white" aria-hidden="true">
                        <CircleCheck className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-emerald-900">{message}</div>
                        {recId && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-700">
                            <FileText className="size-3 shrink-0" aria-hidden="true" />
                            {t('agent.recordId')}: <span className="ltr-isolate">{recId}</span>
                          </div>
                        )}
                      </div>
                      {path && (
                        <button
                          type="button"
                          onClick={() => navigate(path)}
                          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-emerald-600 bg-white px-3 py-1 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100"
                        >
                          {t('agent.view')}
                          <ArrowRight className="size-3 rtl-flip" aria-hidden="true" />
                        </button>
                      )}
                      {ex.undo_token && (
                        <button
                          type="button"
                          onClick={() => void undo(ex.proposal_id)}
                          className="shrink-0 cursor-pointer rounded-full border border-emerald-300 px-2.5 py-1 text-[10px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100"
                        >
                          {t('agent.undo')}
                        </button>
                      )}
                    </div>
                  );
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
                        <div className="rounded-2xl bg-rose-50 p-2 text-[11px] text-rose-700" role="alert">
                          {failedHit.code}: {failedHit.message}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="text-[10px] text-slate-400">{timeLabel(m.ts)}</div>
              </div>
            </div>
          ),
        )}

        {sending && (
          <div className={`flex items-end gap-2 ${isRtl ? 'justify-end' : 'justify-start'}`}>
            {agentAvatar}
            <div className="flex items-center gap-1.5 rounded-2xl rounded-es-md border border-slate-200/80 bg-white px-4 py-3 shadow-xs" role="status" aria-label={t('agent.thinking')}>
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:0ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:150ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:300ms]" />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="p-3 sm:p-4">
        {mention?.mentionedSection && (
          <div className="mb-2 flex items-start gap-2 rounded-md border border-brand-600/30 bg-brand-50 px-3 py-2 text-xs text-brand-800">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{t('intel.mentionPinned')}</span>
              <span className="mx-1">·</span>
              <span>{mention.mentionedSection.title}</span>
            </span>
            <button
              type="button"
              onClick={() => mention.setMentionedSection(null)}
              className="shrink-0 cursor-pointer font-medium text-brand-700 hover:text-brand-900"
            >
              {t('intel.mentionClear')}
            </button>
          </div>
        )}
        <form
          className="flex items-end gap-1.5 rounded-full border border-slate-200 bg-white py-1.5 pe-1.5 ps-2 shadow-md transition-shadow focus-within:border-teal-500 focus-within:ring-4 focus-within:ring-teal-100"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <button
            type="button"
            aria-label={t('agent.attachAria')}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <Paperclip className="size-4" aria-hidden="true" />
          </button>
          <textarea
            ref={taRef}
            value={input}
            rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={t('agent.placeholder')}
            aria-label={t('agent.placeholder')}
            disabled={sending}
            className="max-h-32 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-slate-400 disabled:opacity-60"
          />
          <span className="hidden shrink-0 pb-2 text-[10px] whitespace-nowrap text-slate-400 lg:inline">
            {t('agent.newLineHint')}
          </span>
          <button
            type="submit"
            disabled={sending || input.trim().length === 0}
            aria-label={t('agent.sendAria')}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-teal-700 text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            <Send className="size-4 rtl-flip" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
};
