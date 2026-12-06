/**
 * src/pages/AgentPage.tsx — the AI agent surface (routes /agent and
 * /agent/approvals). Header bar with live status + approval inbox shortcut
 * (pending badge), the conversation (AgentChat) or the HITL inbox
 * (ApprovalsInbox, its own router path per blueprint §12), and the tenant
 * kill-switch banner when writes are suspended.
 */

import React, { useEffect, useState } from 'react';
import { Bell, MessageSquare, Settings, ShieldAlert, Sparkles } from 'lucide-react';
import { useRouter } from '../router/Router';
import { useLocale } from '../context/LocaleContext';
import { AgentChat } from '../components/agent/AgentChat';
import { ApprovalsInbox } from '../components/agent/ApprovalsInbox';
import { fetchApprovals, fetchKillSwitch } from '../components/agent/client';

interface AgentPageProps {
  readonly initialApprovals?: boolean;
}

export const AgentPage: React.FC<AgentPageProps> = ({ initialApprovals = false }) => {
  const { path, navigate } = useRouter();
  const { t } = useLocale();
  const [tab, setTab] = useState<'chat' | 'approvals'>(initialApprovals ? 'approvals' : 'chat');
  const [killScope, setKillScope] = useState<string>('none');
  const [inboxKey, setInboxKey] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);

  // Keep the tab in sync with the router path (/agent vs /agent/approvals).
  useEffect(() => {
    if (path === '/agent/approvals') setTab('approvals');
    else if (path === '/agent') setTab('chat');
  }, [path]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const ks = await fetchKillSwitch();
        if (alive) setKillScope(ks.effective_scope);
      } catch {
        /* banner is best-effort */
      }
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // Pending-approval badge for the inbox shortcut in the header.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetchApprovals('pending_approval');
        if (alive) setPendingCount((res.items ?? []).length);
      } catch {
        /* badge is best-effort */
      }
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [inboxKey]);

  function switchTab(next: 'chat' | 'approvals') {
    setTab(next);
    navigate(next === 'chat' ? '/agent' : '/agent/approvals');
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-3 p-3 sm:p-4">
      {/* Header bar */}
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
          <Sparkles className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold text-slate-900">{t('agent.title')}</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            {t('agent.online')}
          </p>
        </div>
        <div className="ms-auto flex items-center gap-2">
          {tab === 'chat' ? (
            <button
              type="button"
              onClick={() => switchTab('approvals')}
              className="relative flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Bell className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('agent.inbox')}</span>
              {pendingCount > 0 && (
                <span className="absolute -top-1.5 -end-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ltr-isolate">
                  {pendingCount > 99 ? '99+' : pendingCount}
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchTab('chat')}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <MessageSquare className="size-3.5" aria-hidden="true" />
              {t('agent.chatTab')}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label={t('agent.settingsAria')}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100"
          >
            <Settings className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Kill-switch banner */}
      {killScope !== 'none' && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800" role="status">
          <ShieldAlert className="size-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            <b>{t('agent.killPrefix')}</b> {t('agent.killWrites')}
            {killScope === 'all' ? ` (${t('agent.killScopeAll')})` : killScope === 'writes' ? ` (${t('agent.killScopeWrites')})` : ` (${t('agent.killScopeTool')})`}.
            {' '}{t('agent.killReads')}
          </span>
        </div>
      )}

      {/* Tab content */}
      <div className="min-h-0 flex-1" role="tablist" aria-label={t('agent.sectionsAria')}>
        {tab === 'chat' ? (
          <AgentChat onProposalChange={() => setInboxKey((k) => k + 1)} />
        ) : (
          <ApprovalsInbox refreshKey={inboxKey} />
        )}
      </div>
    </div>
  );
};
