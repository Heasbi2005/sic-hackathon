/**
 * src/pages/AgentPage.tsx — the AI agent surface (routes /agent and
 * /agent/approvals). Two tabs: the conversation (AgentChat) and the HITL
 * inbox (ApprovalsInbox, its own router path per blueprint §12). Shows the
 * tenant kill-switch banner when writes are suspended.
 */

import React, { useEffect, useState } from 'react';
import { useRouter } from '../router/Router';
import { AgentChat } from '../components/agent/AgentChat';
import { ApprovalsInbox } from '../components/agent/ApprovalsInbox';
import { fetchKillSwitch } from '../components/agent/client';

interface AgentPageProps {
  readonly initialApprovals?: boolean;
}

export const AgentPage: React.FC<AgentPageProps> = ({ initialApprovals = false }) => {
  const { path, navigate } = useRouter();
  const [tab, setTab] = useState<'chat' | 'approvals'>(initialApprovals ? 'approvals' : 'chat');
  const [killScope, setKillScope] = useState<string>('none');
  const [inboxKey, setInboxKey] = useState(0);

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

  function switchTab(next: 'chat' | 'approvals') {
    setTab(next);
    navigate(next === 'chat' ? '/agent' : '/agent/approvals');
  }

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col gap-3 p-3 sm:p-4" dir="rtl">
      {/* Header + tabs */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-lg text-white shadow-xs">
            🤖
          </span>
          <div>
            <h1 className="text-base font-bold text-slate-900">المساعد الذكي</h1>
            <p className="text-[11px] text-slate-400">
              يقترح ولا ينفذ — كل عملية كتابة تمر بمعاينة وموافقة
            </p>
          </div>
        </div>
        <div className="mr-auto flex gap-1.5" role="tablist" aria-label="أقسام المساعد">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chat'}
            onClick={() => switchTab('chat')}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
              tab === 'chat'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            💬 المحادثة
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'approvals'}
            onClick={() => switchTab('approvals')}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
              tab === 'approvals'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            ✅ صناديق الموافقات
          </button>
        </div>
      </div>

      {/* Kill-switch banner */}
      {killScope !== 'none' && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800" role="status">
          ⛔ <b>مفتاح الإيقاف مفعّل:</b> عمليات الكتابة عبر الوكيل موقوفة مؤقتاً
          {killScope === 'all' ? '(نطاق كامل)' : killScope === 'writes' ? '(كل الكتابات)' : '(أداة محددة)'}.
          القراءة ما زالت متاحة. تواصل مع مسؤول النظام.
        </div>
      )}

      {/* Tab content */}
      <div className="min-h-0 flex-1">
        {tab === 'chat' ? (
          <AgentChat onProposalChange={() => setInboxKey((k) => k + 1)} />
        ) : (
          <ApprovalsInbox refreshKey={inboxKey} />
        )}
      </div>
    </div>
  );
};