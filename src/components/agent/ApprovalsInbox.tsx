import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Eye, ExternalLink, RefreshCw, RotateCcw, X } from 'lucide-react';
import {
  approveProposal,
  errorText,
  fetchApprovals,
  rejectProposal,
  reverseProposal,
  type ProposalItem,
} from './client';
import { ApprovalCard } from './ApprovalCard';
import { executedPath, executedRecordId } from './approvalLabels';
import { useRouter } from '../../router/Router';
import { useLocale } from '../../context/LocaleContext';
import {
  Button,
  DataGrid,
  type DataGridColumn,
  StatusDot,
} from '../ui';
import { EntityDrawer } from '../patterns/EntityDrawer';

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

const STATUS_KEYS: Record<string, string> = {
  pending_approval: 'agent.status.pending',
  approved: 'agent.status.approved',
  rejected: 'agent.status.rejected',
  expired: 'agent.status.expired',
  executed: 'agent.status.executed',
  failed: 'agent.status.failed',
  reversed: 'agent.status.reversed',
};

export const ApprovalsInbox: React.FC<{ refreshKey?: number; layout?: 'page' | 'panel' }> = ({
  refreshKey,
  layout = 'page',
}) => {
  const { locale, t } = useLocale();
  const { navigate } = useRouter();
  const [items, setItems] = useState<ProposalItem[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inspected, setInspected] = useState<ProposalItem | null>(null);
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

  const handleQuickDecision = async (item: ProposalItem, decision: 'approved' | 'rejected') => {
    const id = String(item.id ?? item.proposal_id ?? '');
    if (!id || !item.nonce || !item.payload_hash || busyId) return;
    if (decision === 'approved' && (item.risk_tier ?? 1) >= 3) {
      setInspected(item);
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const payload = {
        nonce: String(item.nonce),
        payload_hash: String(item.payload_hash),
      };
      if (decision === 'approved') await approveProposal(id, payload);
      else await rejectProposal(id, payload);
      await reload();
    } catch (e) {
      setError(errorText(e, locale));
    } finally {
      setBusyId(null);
    }
  };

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

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      it =>
        it.tool.toLowerCase().includes(q) ||
        JSON.stringify(it.params ?? {}).toLowerCase().includes(q)
    );
  }, [items, search]);

  const columns = useMemo<Array<DataGridColumn<ProposalItem>>>(
    () => [
      {
        id: 'tool',
        header: locale === 'ar' ? 'الإجراء' : 'Action',
        width: 190,
        stickyStart: true,
        accessorFn: r => r.tool,
        cell: r => <span className="font-semibold text-text-heading ltr-isolate">{r.tool}</span>,
      },
      {
        id: 'summary',
        header: locale === 'ar' ? 'المعاملات' : 'Parameters',
        width: 260,
        accessorFn: r => JSON.stringify(r.params ?? {}),
        cell: r => (
          <span className="block max-w-[240px] truncate text-xs text-text-muted ltr-isolate">
            {Object.entries(r.params ?? {})
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.length : String(v)}`)
              .join(' · ') || '—'}
          </span>
        ),
      },
      {
        id: 'tier',
        header: t('agent.tier'),
        width: 90,
        numeric: true,
        accessorFn: r => r.risk_tier ?? 1,
        cell: r => <span className="tabular-nums ltr-isolate">T{r.risk_tier ?? 1}</span>,
      },
      {
        id: 'status',
        header: locale === 'ar' ? 'الحالة' : 'Status',
        width: 140,
        accessorFn: r => t(STATUS_KEYS[r.status ?? ''] ?? '') || r.status || '',
        cell: r => {
          const st = r.status ?? '';
          const tone =
            st === 'executed' || st === 'approved'
              ? 'success'
              : st === 'failed' || st === 'rejected'
                ? 'danger'
                : st === 'pending_approval'
                  ? 'warning'
                  : 'neutral';
          return <StatusDot tone={tone} label={t(STATUS_KEYS[st] ?? '') || st} />;
        },
      },
      {
        id: 'createdAt',
        header: locale === 'ar' ? 'التاريخ' : 'Created',
        width: 120,
        accessorFn: r => r.created_at ?? '',
        cell: r =>
          r.created_at ? (
            <span className="text-text-muted tabular-nums ltr-isolate">
              {new Date(r.created_at).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}
            </span>
          ) : (
            '—'
          ),
      },
    ],
    [locale, t]
  );

  const pendingCount = items.filter(i => i.status === 'pending_approval').length;

  if (layout === 'panel') {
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

        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('agent.filterResults')}
            aria-label={t('agent.filterResultsAria')}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-border-input bg-surface-card px-3 text-sm text-text-heading outline-none placeholder:text-text-muted"
          />
          <Button
            type="button"
            variant="outline"
            size="md"
            icon={<RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void reload()}
            aria-label={t('agent.refreshAria')}
          >
            {t('agent.refresh')}
          </Button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t('agent.filtersAria')}>
          {FILTERS.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3.5 text-sm transition-colors duration-150 ${
                filter === f.id
                  ? 'border-surface-dark bg-surface-dark font-semibold text-text-on-dark'
                  : 'border-border-default bg-surface-card font-medium text-text-body hover:border-border-strong hover:text-text-heading'
              }`}
            >
              <span>{t(f.labelKey)}</span>
              {f.id === 'pending_approval' && pendingCount > 0 && (
                <span className={`tabular-nums ltr-isolate ${filter === f.id ? 'text-text-on-dark/75' : 'text-text-muted'}`}>
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {loading && items.length === 0 ? (
          <p className="py-8 text-center text-sm text-text-muted" role="status">{t('agent.loading')}</p>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-lg border border-border-default bg-surface-card px-4 py-10 text-center">
            <p className="text-[15px] font-semibold text-text-heading">{t('agent.inboxEmpty')}</p>
            <p className="mt-1 text-sm leading-6 text-text-muted">{t('agent.inboxEmptyDesc')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item, index) => {
              const id = String(item.id ?? item.proposal_id ?? index);
              const canUndo =
                item.status === 'executed' && (item.risk_tier ?? 0) <= 1 && !item.reverses_proposal_id;
              return (
                <div key={id} className="space-y-2">
                  <ApprovalCard
                    item={item}
                    onDecided={() => {
                      void reload();
                    }}
                  />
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
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-xs text-danger-text" role="alert">
          {error}
        </div>
      )}

      {undoFor && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/35 bg-warning-bg px-3 py-2">
          <input
            value={undoReason}
            onChange={e => setUndoReason(e.target.value)}
            placeholder={t('agent.undoReasonPh')}
            maxLength={500}
            aria-label={t('agent.undoReasonAria')}
            className="h-8 flex-1 rounded-md border border-border-input bg-surface-card px-2.5 text-xs outline-none"
          />
          <Button size="sm" variant="primary" disabled={!undoReason.trim() || undoBusy} onClick={() => void doUndo(undoFor)}>
            {t('agent.undoConfirm')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => { setUndoFor(null); setUndoReason(''); }}>
            {t('agent.undoCancel')}
          </Button>
        </div>
      )}

      <DataGrid
        gridId="agent-approvals-inbox"
        rows={filteredItems}
        columns={columns}
        getRowId={(r, i) => String(r.id ?? r.proposal_id ?? i)}
        loading={loading && items.length === 0}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('agent.filterResults')}
        emptyMessage={t('agent.inboxEmpty')}
        toolbarTabs={
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={t('agent.filtersAria')}>
            {FILTERS.map(f => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`inline-flex h-[var(--density-control-height)] cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  filter === f.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted'
                }`}
              >
                <span>{t(f.labelKey)}</span>
                {f.id === 'pending_approval' && pendingCount > 0 && (
                  <span className="rounded bg-brand-600 px-1 text-[10px] text-text-on-brand ltr-isolate">
                    {pendingCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        }
        toolbarExtra={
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
        }
        rowActions={item => {
          const id = String(item.id ?? item.proposal_id ?? '');
          const isPending = item.status === 'pending_approval' && Boolean(item.nonce && item.payload_hash);
          const canUndo =
            item.status === 'executed' && (item.risk_tier ?? 0) <= 1 && !item.reverses_proposal_id;
          return (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<Eye className="size-3.5" />}
                onClick={() => setInspected(item)}
                aria-label={t('agent.cardAria')}
              />
              {/*
                A decided proposal used to be a dead end: the user could see that
                an invoice was created but not open it. The server returns the
                created record's id, so link straight to it.
              */}
              {item.status === 'executed' && executedRecordId(item) && executedPath(item) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={<ExternalLink className="size-3.5" />}
                  onClick={() => navigate(executedPath(item)!)}
                  aria-label={t('agent.openRecord')}
                />
              )}
              {isPending && (
                <>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={<Check className="size-3.5" />}
                    disabled={busyId === id}
                    onClick={() => void handleQuickDecision(item, 'approved')}
                  >
                    {t('agent.approveRun')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={<X className="size-3.5" />}
                    disabled={busyId === id}
                    onClick={() => void handleQuickDecision(item, 'rejected')}
                  >
                    {t('agent.reject')}
                  </Button>
                </>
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
            </div>
          );
        }}
      />

      <EntityDrawer
        open={Boolean(inspected)}
        onClose={() => setInspected(null)}
        title={inspected ? inspected.tool : ''}
        size="lg"
      >
        {inspected && (
          <ApprovalCard
            item={inspected}
            onDecided={() => {
              setInspected(null);
              void reload();
            }}
          />
        )}
      </EntityDrawer>
    </div>
  );
};
