import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import {
  errorText,
  fetchApprovals,
  reverseProposal,
  type ProposalItem,
} from './client';
import { ApprovalCard } from './ApprovalCard';
import { executedPath, executedRecordId, toolLabel } from './approvalLabels';
import { useRouter } from '../../router/Router';
import { useLocale } from '../../context/LocaleContext';
import { Button, StatusDot } from '../ui';

const STATUS_KEYS: Record<string, string> = {
  pending_approval: 'agent.status.pending',
  approved: 'agent.status.approved',
  rejected: 'agent.status.rejected',
  expired: 'agent.status.expired',
  executed: 'agent.status.executed',
  failed: 'agent.status.failed',
  reversed: 'agent.status.reversed',
};

const STATUS_RANK: Record<string, number> = {
  pending_approval: 0,
  approved: 1,
  failed: 2,
  executed: 3,
  rejected: 4,
  expired: 5,
  reversed: 6,
};

function proposalId(item: ProposalItem, index: number): string {
  return String(item.id ?? item.proposal_id ?? index);
}

export const ApprovalsInbox: React.FC<{
  refreshKey?: number;
  /** Hide the empty placeholder when the parent already shows plan decisions. */
  quietEmpty?: boolean;
}> = ({ refreshKey, quietEmpty = false }) => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const [items, setItems] = useState<ProposalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [undoFor, setUndoFor] = useState<string | null>(null);
  const [undoReason, setUndoReason] = useState('');
  const [undoBusy, setUndoBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApprovals('all');
      const next = [...(res.items ?? [])].sort((a, b) => {
        const rank = (STATUS_RANK[a.status ?? ''] ?? 9) - (STATUS_RANK[b.status ?? ''] ?? 9);
        if (rank !== 0) return rank;
        return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
      });
      setItems(next);
    } catch (e) {
      setError(errorText(e, locale));
    } finally {
      setLoading(false);
    }
  }, [locale]);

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

  const { pending, settled } = useMemo(() => {
    const waiting: ProposalItem[] = [];
    const done: ProposalItem[] = [];
    for (const item of items) {
      if (item.status === 'pending_approval') waiting.push(item);
      else done.push(item);
    }
    return { pending: waiting, settled: done };
  }, [items]);

  if (items.length === 0 && !error && quietEmpty) return null;

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <div className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger-text" role="alert">
          {error}
        </div>
      )}

      {undoFor && (
        <div className="flex flex-col gap-2 rounded-lg border border-warning/35 bg-warning-bg px-3 py-3 sm:flex-row sm:items-center">
          <input
            value={undoReason}
            onChange={e => setUndoReason(e.target.value)}
            placeholder={t('agent.undoReasonPh')}
            maxLength={500}
            aria-label={t('agent.undoReasonAria')}
            className="min-h-11 flex-1 rounded-md border border-border-input bg-surface-card px-3 text-sm outline-none"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" disabled={!undoReason.trim() || undoBusy} onClick={() => void doUndo(undoFor)}>
              {t('agent.undoConfirm')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setUndoFor(null); setUndoReason(''); }}>
              {t('agent.undoCancel')}
            </Button>
          </div>
        </div>
      )}

      {loading && items.length === 0 ? (
        <p className="py-6 text-center text-sm text-text-muted" role="status">{t('agent.loading')}</p>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-border-default bg-surface-card px-4 py-10 text-center">
          <p className="text-[15px] font-semibold text-text-heading">{t('agent.inboxEmpty')}</p>
          <p className="mt-1 text-sm leading-6 text-text-muted">{t('agent.inboxEmptyDesc')}</p>
        </div>
      ) : (
        <>
          {pending.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-text-heading">
                  {locale === 'ar' ? 'المساعد ينتظر موافقتك' : 'Waiting for your sign-off'}
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />}
                  onClick={() => void reload()}
                  aria-label={t('agent.refreshAria')}
                >
                  {t('agent.refresh')}
                </Button>
              </div>
              {pending.map((item, index) => (
                <ApprovalCard
                  key={proposalId(item, index)}
                  item={item}
                  onDecided={() => {
                    void reload();
                  }}
                />
              ))}
            </div>
          )}

          {settled.length > 0 && (
            <details className="rounded-lg border border-border-default bg-surface-card">
              <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-text-heading">
                <span>{locale === 'ar' ? 'عمليات سابقة للمساعد' : 'Earlier assistant operations'}</span>
                <span className="tabular-nums text-text-muted ltr-isolate">{settled.length}</span>
              </summary>
              <ul className="border-t border-border-default">
                {settled.map((item, index) => {
                  const id = proposalId(item, index);
                  const st = item.status ?? '';
                  const tone =
                    st === 'executed' || st === 'approved'
                      ? 'success'
                      : st === 'failed' || st === 'rejected'
                        ? 'danger'
                        : 'neutral';
                  const canUndo =
                    st === 'executed' && (item.risk_tier ?? 0) <= 1 && !item.reverses_proposal_id;
                  const recordPath = st === 'executed' ? executedPath(item) : null;
                  return (
                    <li key={id} className="flex flex-wrap items-center gap-2 border-b border-border-default px-4 py-3 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-text-heading">
                          {toolLabel(item.tool, locale)}
                        </div>
                        {item.created_at && (
                          <div className="mt-0.5 text-xs text-text-muted tabular-nums ltr-isolate">
                            {new Date(item.created_at).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}
                          </div>
                        )}
                      </div>
                      <StatusDot tone={tone} label={t(STATUS_KEYS[st] ?? '') || st} />
                      {recordPath && executedRecordId(item) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          icon={<ExternalLink className="size-3.5" />}
                          onClick={() => navigate(recordPath)}
                          aria-label={t('agent.openRecord')}
                        />
                      )}
                      {canUndo && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          icon={<RotateCcw className="size-3.5" />}
                          onClick={() => setUndoFor(id)}
                        >
                          {t('agent.undoBtn')}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          {pending.length === 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />}
                onClick={() => void reload()}
                aria-label={t('agent.refreshAria')}
              >
                {t('agent.refresh')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
