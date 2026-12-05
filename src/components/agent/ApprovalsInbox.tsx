/**
 * src/components/agent/ApprovalsInbox.tsx — the HITL inbox (own router path
 * /agent/approvals, blueprint §12).
 *
 * Lists proposals by lifecycle state (pending / executed / approved /
 * rejected / expired / failed / reversed). Pending Tier ≥ 2 items show the
 * Four-Eyes manager review card; executed Tier-1 items offer Undo. Every
 * decision goes through the server (nonce + payload_hash) — the inbox holds
 * no logic of its own.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  fetchApprovals,
  reverseProposal,
  errorText,
  type ProposalItem,
} from './client';
import { ApprovalCard } from './ApprovalCard';
import { useLocale } from '../../context/LocaleContext';

const FILTERS: Array<{ id: string; labelKey: string }> = [
  { id: 'all', labelKey: 'agent.filter.all' },
  { id: 'pending_approval', labelKey: 'agent.filter.pending' },
  { id: 'executed', labelKey: 'agent.filter.executed' },
  { id: 'approved', labelKey: 'agent.filter.approved' },
  { id: 'rejected', labelKey: 'agent.filter.rejected' },
  { id: 'expired', labelKey: 'agent.filter.expired' },
  { id: 'failed', labelKey: 'agent.filter.failed' },
  { id: 'reversed', labelKey: 'agent.filter.reversed' },
];

export const ApprovalsInbox: React.FC<{ refreshKey?: number }> = ({ refreshKey }) => {
  const { locale, t } = useLocale();
  const [items, setItems] = useState<ProposalItem[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [undoFor, setUndoFor] = useState<string | null>(null);
  const [undoReason, setUndoReason] = useState('');
  const [undoBusy, setUndoBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApprovals(filter);
      setItems([...(res.items ?? [])]);
    } catch (e) {
      setError(errorText(e, locale));
    } finally {
      setLoading(false);
    }
  }, [filter, locale]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  async function doUndo(id: string) {
    if (!undoReason.trim() || undoBusy) return;
    setUndoBusy(true);
    setError(null);
    try {
      await reverseProposal(id, undoReason.trim());
      setUndoFor(null);
      setUndoReason('');
      await reload();
    } catch (e) {
      setError(errorText(e, locale));
    } finally {
      setUndoBusy(false);
    }
  }

  const pendingCount = items.filter((i) => i.status === 'pending_approval').length;

  return (
    <div className="space-y-3">
      {/* Filter tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('agent.filtersAria')}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
              filter === f.id
                ? 'bg-brand-600 text-text-on-brand shadow-xs'
                : 'bg-surface-card text-text-body hover:bg-surface-muted border border-border-default'
            }`}
          >
            {t(f.labelKey)}
            {f.id === 'pending_approval' && pendingCount > 0 && (
              <span className="ms-1 rounded-full bg-brand-500 px-1.5 text-[10px] text-text-on-brand ltr-isolate">
                {pendingCount}
              </span>
            )}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void reload()}
          className="ms-auto cursor-pointer rounded-full border border-border-default bg-surface-card px-3 py-1 text-[11px] font-bold text-text-body hover:bg-surface-muted"
          aria-label={t('agent.refreshAria')}
        >
          ⟳ {t('agent.refresh')}
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-50 p-3 text-xs text-rose-700" role="alert">
          {error}
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-400">
          {t('agent.loading')}
        </div>
      )}

      {!loading && items.length === 0 && (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="text-2xl">📭</div>
          <div className="mt-2 text-sm font-bold text-slate-700">{t('agent.inboxEmpty')}</div>
          <div className="mt-1 text-xs text-slate-400">
            {t('agent.inboxEmptyDesc')}
          </div>
        </div>
      )}

      <div className="space-y-3">
        {items.map((item, idx) => {
          const id = String(item.id ?? item.proposal_id ?? idx);
          const isPending = item.status === 'pending_approval';
          const canUndo =
            item.status === 'executed' && (item.risk_tier ?? 0) <= 1 && !item.reverses_proposal_id;
          return (
            <div key={id}>
              <ApprovalCard
                item={item}
                onDecided={() => void reload()}
                footer={
                  canUndo ? (
                    <div className="mt-3 space-y-2">
                      {undoFor !== id && (
                        <button
                          type="button"
                          onClick={() => setUndoFor(id)}
                          className="w-full cursor-pointer rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
                        >
                          ↩️ {t('agent.undoBtn')}
                        </button>
                      )}
                      {undoFor === id && (
                        <div className="flex gap-2">
                          <input
                            value={undoReason}
                            onChange={(e) => setUndoReason(e.target.value)}
                            placeholder={t('agent.undoReasonPh')}
                            maxLength={500}
                            aria-label={t('agent.undoReasonAria')}
                            className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
                          />
                          <button
                            type="button"
                            onClick={() => void doUndo(id)}
                            disabled={!undoReason.trim() || undoBusy}
                            className="cursor-pointer rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:bg-slate-300"
                          >
                            {undoBusy ? '…' : t('agent.undoConfirm')}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setUndoFor(null); setUndoReason(''); }}
                            className="cursor-pointer rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-500"
                          >
                            {t('agent.undoCancel')}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};