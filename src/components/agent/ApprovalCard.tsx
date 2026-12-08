/**
 * src/components/agent/ApprovalCard.tsx — interactive HITL confirmation card.
 *
 * Blueprint §12 contract:
 *  - summary + before/after impact snapshot (server-computed, displayed as-is),
 *  - risk badge Tier 1–3, expiry countdown, approve / reject actions,
 *  - Undo affordance for executed Tier-1 proposals (parent-owned),
 *  - NEVER computes totals client-side — only the server returns them,
 *  - UoM shown with every figure,
 *  - approve is DISABLED through Tier 3 until a change_ticket is entered,
 *  - every decision sends `nonce` + `payload_hash` (server-minted bindings).
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ProposalItem } from './client';
import { errorText, AgentApiError, approveProposal, rejectProposal } from './client';
import { formatDecimalText } from './ResultTable';
import { useLocale } from '../../context/LocaleContext';
import { METHOD_LABELS, paramLabel, toolLabel } from './approvalLabels';

const TIER_STYLES: Record<number, string> = {
  1: 'bg-emerald-100 text-emerald-800',
  2: 'bg-amber-100 text-amber-800',
  3: 'bg-rose-100 text-rose-800',
};

const TIER_NAME_KEYS: Record<number, string> = {
  1: 'agent.tier1',
  2: 'agent.tier2',
  3: 'agent.tier3',
};

const STATUS_KEYS: Record<string, string> = {
  pending_approval: 'agent.status.pending',
  approved: 'agent.status.approved',
  rejected: 'agent.status.rejected',
  expired: 'agent.status.expired',
  executed: 'agent.status.executed',
  failed: 'agent.status.failed',
  reversed: 'agent.status.reversed',
};

/** Remaining-millis formatter (display only). */
function expiryText(expiresAt: string | null | undefined, nowMs: number, t: (k: string, f?: string) => string): string {
  if (!expiresAt) return '';
  const ts = new Date(expiresAt).getTime();
  if (Number.isNaN(ts)) return '';
  const diff = ts - nowMs;
  if (diff <= 0) return t('agent.expiredNow');
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${t('agent.valid')} ${mins} ${t('agent.min')}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${t('agent.valid')} ${hours} ${t('agent.hour')}`;
  return `${t('agent.valid')} ${Math.floor(hours / 24)} ${t('agent.day')}`;
}

interface ApprovalCardProps {
  readonly item: ProposalItem;
  /** Called after a successful decision so the parent can refresh state. */
  readonly onDecided?: (proposalId: string, decision: 'approved' | 'rejected') => void;
  /** Rendered instead of the approve/reject buttons for non-pending items. */
  readonly footer?: React.ReactNode;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ item, onDecided, footer }) => {
  const { locale, t } = useLocale();
  const label = (tool: string) => toolLabel(tool, locale);
  const pLabel = (key: string) => paramLabel(key, locale);
  const methodLabels = METHOD_LABELS[locale] ?? METHOD_LABELS.ar;
  const id = item.id ?? item.proposal_id ?? '';
  const tier = item.risk_tier ?? 1;
  const isPending = (item.status ?? '') === 'pending_approval';
  const canDecide = isPending && Boolean(item.nonce && item.payload_hash);

  const [changeTicket, setChangeTicket] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<'approved' | 'rejected' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isPending) return;
    const t = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [isPending]);

  const expired = useMemo(() => {
    if (!item.expires_at) return false;
    const t = new Date(item.expires_at).getTime();
    return !Number.isNaN(t) && t <= nowMs;
  }, [item.expires_at, nowMs]);

  const params = item.params ?? {};
  const preview = item.preview ?? {};
  const impact = (preview.impact ?? preview) as Record<string, unknown>;
  const impactKind = String(impact.kind ?? '');

  async function decide(decision: 'approved' | 'rejected') {
    if (!canDecide || busy) return;
    setError(null);
    setBusy(decision);
    try {
      const payload = {
        nonce: String(item.nonce),
        payload_hash: String(item.payload_hash),
        ...(decision === 'approved' && changeTicket.trim() ? { change_ticket: changeTicket.trim() } : {}),
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      };
      const res =
        decision === 'approved'
          ? await approveProposal(id, payload)
          : await rejectProposal(id, payload);
      onDecided?.(id, decision);
      // Surface an execution failure that happened AFTER the decision was recorded.
      if (res.execution && res.execution.status !== 'executed') {
        setError(`${t('agent.decisionExecFailed')}: ${res.execution.error?.message ?? ''}`);
      }
    } catch (e) {
      setError(errorText(e instanceof AgentApiError ? e : e, locale));
    } finally {
      setBusy(null);
    }
  }

  const tier3NeedsTicket = tier >= 3 && changeTicket.trim().length === 0;
  const statusKey = STATUS_KEYS[item.status ?? ''];

  return (
    <div
      className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs"
      role="group"
      aria-label={`${t('agent.cardAria')}: ${label(item.tool)}`}
    >
      {/* Header: tool + tier + status + expiry */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-900">
          {label(item.tool)}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${TIER_STYLES[tier] ?? 'bg-slate-100 text-slate-700'}`}>
          {TIER_NAME_KEYS[tier] ? t(TIER_NAME_KEYS[tier]) : `${t('agent.tier')} ${tier}`}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            isPending
              ? 'bg-indigo-100 text-indigo-800'
              : item.status === 'executed'
                ? 'bg-emerald-100 text-emerald-800'
                : item.status === 'failed' || item.status === 'rejected'
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-slate-100 text-slate-700'
          }`}
        >
          {statusKey ? t(statusKey) : (item.status ?? '')}
        </span>
        {isPending && !expired && (
          <span className="text-[10px] text-slate-400">{expiryText(item.expires_at, nowMs, t)}</span>
        )}
        {isPending && expired && (
          <span className="text-[10px] font-bold text-rose-600">{t('agent.expiredNow')}</span>
        )}
      </div>

      {/* Requested parameters (server values, displayed as-is) */}
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {Object.entries(params).map(([key, value]) => {
          if (key === 'updates' && Array.isArray(value)) {
            return (
              <div key={key} className="flex gap-1">
                <dt className="font-medium text-slate-500">{pLabel(key)}:</dt>
                <dd className="text-slate-800">{value.length} {t('agent.itemsCount')}</dd>
              </div>
            );
          }
          const display =
            key === 'method'
              ? methodLabels[String(value)] ?? String(value)
              : key === 'delta' || /price|amount|cost/.test(key)
                ? formatDecimalText(value)
                : String(value ?? '—');
          return (
            <div key={key} className="flex gap-1">
              <dt className="font-medium text-slate-500">{pLabel(key)}:</dt>
              <dd className="break-all text-slate-800">{display}</dd>
            </div>
          );
        })}
      </dl>

      {/* Before/after impact snapshot — SERVER-computed, never recomputed here */}
      {impactKind === 'stock' && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">{t('agent.impactStock')}</div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            <div className="flex gap-1">
              <dt className="text-slate-500">{t('agent.currentBalance')}:</dt>
              <dd className="font-bold text-slate-900">
                {formatDecimalText(impact.expected_balance)} {String(impact.unit ?? '')}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">{t('agent.erpQty')}:</dt>
              <dd className="font-bold text-slate-900">
                {formatDecimalText(impact.erp_quantity)} {String(impact.unit ?? '')}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">{t('agent.costPrice')}:</dt>
              <dd className="font-bold text-slate-900">{formatDecimalText(impact.cost_price)}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">{t('agent.salePrice')}:</dt>
              <dd className="font-bold text-slate-900">{formatDecimalText(impact.sale_price)}</dd>
            </div>
          </dl>
        </div>
      )}
      {impactKind === 'payment' && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">{t('agent.party')}</div>
          <div className="text-slate-800">{String(impact.party_name ?? impact.party_record_id ?? '—')}</div>
        </div>
      )}
      {/*
        Line detail. A receipt with 12 lines used to show only the first line's
        balance, so an approver could not see WHAT they were approving. Every
        figure below is copied from the server snapshot.
      */}
      {impactKind === 'stock' && Array.isArray((impact as any).lines) && (impact as any).lines.length > 1 && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">
            {t('agent.linesLabel')} ({(impact as any).lines.length})
          </div>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {(impact as any).lines.slice(0, 40).map((line: Record<string, unknown>, i: number) => (
              <li key={String(line.item_id ?? i)} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200/70 py-1 last:border-b-0">
                <span className="min-w-0 truncate text-slate-800">
                  {String(line.item_name ?? line.item_id ?? '—')}
                </span>
                <span className="shrink-0 tabular-nums text-slate-600" dir="ltr">
                  {formatDecimalText(line.stock_before)} → {formatDecimalText(line.stock_after)}
                  {String(line.uom ?? '') ? ` ${String(line.uom)}` : ''}
                  {line.line_total != null ? ` · ${formatDecimalText(line.line_total)}` : ''}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 font-semibold text-slate-700">
            {impact.total_qty != null && (
              <span>{t('agent.totalQty')}: {formatDecimalText(impact.total_qty)}</span>
            )}
            {impact.total_value != null && (
              <span>{t('agent.totalValue')}: {formatDecimalText(impact.total_value)}</span>
            )}
          </div>
        </div>
      )}
      {impactKind === 'prices' && Array.isArray(impact.items) && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">{t('agent.affectedItems')} ({impact.items.length})</div>
          <ul className="max-h-32 space-y-1 overflow-y-auto">
            {(impact.items as Array<Record<string, unknown>>).slice(0, 20).map((it, i) => {
              // Join the server-provided CURRENT price with the REQUESTED price
              // from params.updates (both are server data — no client math).
              const updates = Array.isArray(params.updates)
                ? (params.updates as Array<Record<string, unknown>>)
                : [];
              const match = updates.find(
                (u) => String(u.item_record_id ?? '') === String(it.item_record_id ?? ''),
              );
              const requested = match
                ? match.sale_price ?? match.expected_sale_price ?? match.cost_price ?? match.expected_cost_price
                : undefined;
              return (
                <li key={String(it.item_record_id ?? i)} className="flex justify-between gap-2 text-slate-800">
                  <span className="break-all">{String(it.item_record_id ?? '—')}</span>
                  <span className="whitespace-nowrap">
                    {formatDecimalText(it.current_sale_price)} → {formatDecimalText(requested)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Four-Eyes notice for tier ≥ 2 */}
      {isPending && tier >= 2 && (
        <div className="mt-3 rounded-2xl bg-amber-50 p-2 text-[11px] text-amber-800">
          🛡️ {t('agent.fourEyes')}
          {tier >= 3 && ` ${t('agent.ticketRequired')}`}.
        </div>
      )}

      {/* Tier-3 change ticket gate */}
      {isPending && tier >= 3 && (
        <div className="mt-3">
          <label className="mb-1 block text-[11px] font-bold text-slate-600" htmlFor={`ticket-${id}`}>
            {t('agent.ticketLabel')}
          </label>
          <input
            id={`ticket-${id}`}
            value={changeTicket}
            onChange={(e) => setChangeTicket(e.target.value)}
            maxLength={120}
            placeholder={t('agent.ticketPh')}
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
          />
        </div>
      )}

      {/* Optional comment */}
      {isPending && (
        <div className="mt-2">
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            placeholder={t('agent.commentPh')}
            aria-label={t('agent.commentAria')}
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
          />
        </div>
      )}

      {error && (
        <div className="mt-2 rounded-xl bg-rose-50 p-2 text-[11px] text-rose-700" role="alert">
          {error}
        </div>
      )}

      {/* Actions */}
      {footer !== undefined ? (
        footer
      ) : isPending ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => decide('approved')}
            disabled={!canDecide || busy !== null || expired || tier3NeedsTicket}
            className="flex-1 cursor-pointer rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            title={tier3NeedsTicket ? t('agent.ticketLabel') : undefined}
          >
            {busy === 'approved' ? t('agent.running') : t('agent.approveRun')}
          </button>
          <button
            type="button"
            onClick={() => decide('rejected')}
            disabled={!canDecide || busy !== null}
            className="flex-1 cursor-pointer rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {busy === 'rejected' ? t('agent.rejecting') : t('agent.reject')}
          </button>
        </div>
      ) : item.status === 'executed' ? (
        <div className="mt-3 rounded-xl bg-emerald-50 p-2 text-[11px] font-bold text-emerald-700">
          ✓ {t('agent.executedAt')} {item.executed_at ? `${new Date(item.executed_at).toLocaleString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}` : ''}
          {item.result && (
            <span className="ms-2 font-normal text-success-text">
              {t('agent.balanceAfter')}: {formatDecimalText((item.result as Record<string, unknown>).balance_after)}{' '}
              {String((item.result as Record<string, unknown>).unit ?? '')}
            </span>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-xl bg-slate-50 p-2 text-[11px] text-slate-500">
          {item.failure_reason ? `${t('agent.failureReason')}: ${item.failure_reason}` : statusKey ? t(statusKey) : (item.status ?? '')}
        </div>
      )}
    </div>
  );
};