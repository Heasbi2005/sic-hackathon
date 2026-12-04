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
import { arabicErrorText, AgentApiError, approveProposal, rejectProposal } from './client';
import { formatDecimalText } from './ResultTable';

const TOOL_LABELS: Record<string, string> = {
  'inventory.stock_adjustment': 'تسوية مخزون',
  'inventory.stock_write_off': 'إعدام مخزون (هالك)',
  'sales.record_payment': 'تسجيل سداد',
  'inventory.bulk_price_change': 'تغيير أسعار جماعي',
};

const PARAM_LABELS: Record<string, string> = {
  item_record_id: 'الصنف',
  item_record_ids: 'الأصناف',
  delta: 'الكمية المعدَّلة',
  reason: 'السبب',
  amount: 'المبلغ',
  method: 'طريقة الدفع',
  direction: 'الاتجاه',
  party_record_id: 'كود الطرف',
  updates: 'عدد التعديلات',
  warehouse_id: 'المستودع',
  period_key: 'الفترة المحاسبية',
};

const METHOD_LABELS: Record<string, string> = {
  cash: 'نقدي',
  wallet: 'محفظة إلكترونية',
  bank_transfer: 'تحويل بنكي',
  cheque: 'شيك',
  credit: 'آجل',
};

const TIER_STYLES: Record<number, string> = {
  1: 'bg-emerald-100 text-emerald-800',
  2: 'bg-amber-100 text-amber-800',
  3: 'bg-rose-100 text-rose-800',
};

const TIER_NAMES: Record<number, string> = {
  1: 'طبقة ١ — منخفضة الخطورة',
  2: 'طبقة ٢ — عملية مالية',
  3: 'طبقة ٣ — جماعي/أسعار',
};

const STATUS_LABELS: Record<string, string> = {
  pending_approval: 'بانتظار الموافقة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  expired: 'منتهي الصلاحية',
  executed: 'منفَّذ',
  failed: 'فشل التنفيذ',
  reversed: 'تم التراجع',
};

/** Remaining-millis formatter (display only). */
function expiryText(expiresAt: string | null | undefined, nowMs: number): string {
  if (!expiresAt) return '';
  const t = new Date(expiresAt).getTime();
  if (Number.isNaN(t)) return '';
  const diff = t - nowMs;
  if (diff <= 0) return 'انتهت الصلاحية';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `صالحة ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `صالحة ${hours} ساعة`;
  return `صالحة ${Math.floor(hours / 24)} يوم`;
}

interface ApprovalCardProps {
  readonly item: ProposalItem;
  /** Called after a successful decision so the parent can refresh state. */
  readonly onDecided?: (proposalId: string, decision: 'approved' | 'rejected') => void;
  /** Rendered instead of the approve/reject buttons for non-pending items. */
  readonly footer?: React.ReactNode;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ item, onDecided, footer }) => {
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
        setError(`سُجّل القرار لكن فشل التنفيذ: ${res.execution.error?.message ?? ''}`);
      }
    } catch (e) {
      setError(arabicErrorText(e instanceof AgentApiError ? e : e));
    } finally {
      setBusy(null);
    }
  }

  const tier3NeedsTicket = tier >= 3 && changeTicket.trim().length === 0;

  return (
    <div
      className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs"
      dir="rtl"
      role="group"
      aria-label={`بطاقة موافقة: ${TOOL_LABELS[item.tool] ?? item.tool}`}
    >
      {/* Header: tool + tier + status + expiry */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-900">
          {TOOL_LABELS[item.tool] ?? item.tool}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${TIER_STYLES[tier] ?? 'bg-slate-100 text-slate-700'}`}>
          {TIER_NAMES[tier] ?? `طبقة ${tier}`}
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
          {STATUS_LABELS[item.status ?? ''] ?? item.status}
        </span>
        {isPending && !expired && (
          <span className="text-[10px] text-slate-400">{expiryText(item.expires_at, nowMs)}</span>
        )}
        {isPending && expired && (
          <span className="text-[10px] font-bold text-rose-600">انتهت الصلاحية</span>
        )}
      </div>

      {/* Requested parameters (server values, displayed as-is) */}
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {Object.entries(params).map(([key, value]) => {
          if (key === 'updates' && Array.isArray(value)) {
            return (
              <div key={key} className="flex gap-1">
                <dt className="font-medium text-slate-500">{PARAM_LABELS[key] ?? key}:</dt>
                <dd className="text-slate-800">{value.length} صنف</dd>
              </div>
            );
          }
          const display =
            key === 'method'
              ? METHOD_LABELS[String(value)] ?? String(value)
              : key === 'delta' || /price|amount|cost/.test(key)
                ? formatDecimalText(value)
                : String(value ?? '—');
          return (
            <div key={key} className="flex gap-1">
              <dt className="font-medium text-slate-500">{PARAM_LABELS[key] ?? key}:</dt>
              <dd className="break-all text-slate-800">{display}</dd>
            </div>
          );
        })}
      </dl>

      {/* Before/after impact snapshot — SERVER-computed, never recomputed here */}
      {impactKind === 'stock' && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">الأثر على المخزون (كما حدده الخادم)</div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            <div className="flex gap-1">
              <dt className="text-slate-500">الرصيد الحالي:</dt>
              <dd className="font-bold text-slate-900">
                {formatDecimalText(impact.expected_balance)} {String(impact.unit ?? '')}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">كمية ERP:</dt>
              <dd className="font-bold text-slate-900">
                {formatDecimalText(impact.erp_quantity)} {String(impact.unit ?? '')}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">سعر التكلفة:</dt>
              <dd className="font-bold text-slate-900">{formatDecimalText(impact.cost_price)}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-slate-500">سعر البيع:</dt>
              <dd className="font-bold text-slate-900">{formatDecimalText(impact.sale_price)}</dd>
            </div>
          </dl>
        </div>
      )}
      {impactKind === 'payment' && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">الطرف</div>
          <div className="text-slate-800">{String(impact.party_name ?? impact.party_record_id ?? '—')}</div>
        </div>
      )}
      {impactKind === 'prices' && Array.isArray(impact.items) && (
        <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-600">الأصناف المتأثرة ({impact.items.length})</div>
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
          🛡️ هذه العملية تتطلب موافقة شخص <b>مختلف</b> عن مقدم الطلب (Four-Eyes)
          {tier >= 3 && '، ورقم أمر تغيير إلزامي'}.
        </div>
      )}

      {/* Tier-3 change ticket gate */}
      {isPending && tier >= 3 && (
        <div className="mt-3">
          <label className="mb-1 block text-[11px] font-bold text-slate-600" htmlFor={`ticket-${id}`}>
            رقم أمر التغيير (إلزامي للطبقة ٣)
          </label>
          <input
            id={`ticket-${id}`}
            value={changeTicket}
            onChange={(e) => setChangeTicket(e.target.value)}
            maxLength={120}
            placeholder="مثال: CHG-2026-0142"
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
            placeholder="تعليق (اختياري)…"
            aria-label="تعليق على الموافقة"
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
            title={tier3NeedsTicket ? 'أدخل رقم أمر التغيير أولاً' : undefined}
          >
            {busy === 'approved' ? 'جارٍ التنفيذ…' : 'موافقة وتنفيذ'}
          </button>
          <button
            type="button"
            onClick={() => decide('rejected')}
            disabled={!canDecide || busy !== null}
            className="flex-1 cursor-pointer rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {busy === 'rejected' ? 'جارٍ الرفض…' : 'رفض'}
          </button>
        </div>
      ) : item.status === 'executed' ? (
        <div className="mt-3 rounded-xl bg-emerald-50 p-2 text-[11px] font-bold text-emerald-700">
          ✓ نُفّذ الأمر {item.executed_at ? `بتاريخ ${new Date(item.executed_at).toLocaleString('ar-EG-u-nu-latn')}` : ''}
          {item.result && (
            <span className="ms-2 font-normal text-success-text">
              الرصيد بعد التنفيذ: {formatDecimalText((item.result as Record<string, unknown>).balance_after)}{' '}
              {String((item.result as Record<string, unknown>).unit ?? '')}
            </span>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-xl bg-slate-50 p-2 text-[11px] text-slate-500">
          {item.failure_reason ? `سبب الفشل: ${item.failure_reason}` : STATUS_LABELS[item.status ?? ''] ?? item.status}
        </div>
      )}
    </div>
  );
};