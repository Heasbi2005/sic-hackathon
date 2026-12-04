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
  arabicErrorText,
  type ProposalItem,
} from './client';
import { ApprovalCard } from './ApprovalCard';

const FILTERS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'pending_approval', label: 'بانتظار الموافقة' },
  { id: 'executed', label: 'منفَّذة' },
  { id: 'approved', label: 'معتمدة' },
  { id: 'rejected', label: 'مرفوضة' },
  { id: 'expired', label: 'منتهية' },
  { id: 'failed', label: 'فاشلة' },
  { id: 'reversed', label: 'تم التراجع' },
];

export const ApprovalsInbox: React.FC<{ refreshKey?: number }> = ({ refreshKey }) => {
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
      setError(arabicErrorText(e));
    } finally {
      setLoading(false);
    }
  }, [filter]);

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
      setError(arabicErrorText(e));
    } finally {
      setUndoBusy(false);
    }
  }

  const pendingCount = items.filter((i) => i.status === 'pending_approval').length;

  return (
    <div className="space-y-3" dir="rtl">
      {/* Filter tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="تصفية صناديق الموافقات">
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
            {f.label}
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
          aria-label="تحديث القائمة"
        >
          ⟳ تحديث
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-50 p-3 text-xs text-rose-700" role="alert">
          {error}
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-400">
          جارٍ التحميل…
        </div>
      )}

      {!loading && items.length === 0 && (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="text-2xl">📭</div>
          <div className="mt-2 text-sm font-bold text-slate-700">لا توجد طلبات في هذه القائمة</div>
          <div className="mt-1 text-xs text-slate-400">
            طلبات الموافقة تظهر هنا فور أن يقترح الوكيل عملية كتابة (طبقة ≥ 2).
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
                          ↩️ تراجع عن التنفيذ (Undo)
                        </button>
                      )}
                      {undoFor === id && (
                        <div className="flex gap-2">
                          <input
                            value={undoReason}
                            onChange={(e) => setUndoReason(e.target.value)}
                            placeholder="سبب التراجع (إلزامي)…"
                            maxLength={500}
                            aria-label="سبب التراجع"
                            className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
                          />
                          <button
                            type="button"
                            onClick={() => void doUndo(id)}
                            disabled={!undoReason.trim() || undoBusy}
                            className="cursor-pointer rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:bg-slate-300"
                          >
                            {undoBusy ? '…' : 'تأكيد التراجع'}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setUndoFor(null); setUndoReason(''); }}
                            className="cursor-pointer rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-500"
                          >
                            إلغاء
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