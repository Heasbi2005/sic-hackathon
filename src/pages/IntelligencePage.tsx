/**
 * Inventory Planning — deterministic inventory decision workspace.
 * All numbers come from /api/intelligence; this page never computes business
 * decisions or calls an LLM.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  AtSign,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../services/api';
import { AgentChat } from '../components/agent/AgentChat';
import { ApprovalsInbox } from '../components/agent/ApprovalsInbox';
import { fetchApprovals, fetchKillSwitch } from '../components/agent/client';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  PageContainer,
  PageHeader,
  Skeleton,
} from '../components/ui';
import type {
  ActionType,
  ConditionType,
  InventoryPlan,
  InventoryPlanAction,
  PlanActionStatus,
  PlanListEntry,
  PriorityClass,
} from '../intelligence/types';
import { explainEmptyPlan } from '../intelligence/planEmptyState';
import { buildDecisionBrief } from '../intelligence/decisionBrief';
import { metricForAction, PRIMARY_METRIC_FOR_ACTION, summarizePlanMoney } from '../intelligence/metricDictionary';
import type { MetricKind, MoneySummary } from '../intelligence/metricDictionary';
import { buildRecommendationCopy } from '../intelligence/recommendationCopy';
import type { RecommendationCopy } from '../intelligence/recommendationCopy';
import { summarizeWarnings } from '../intelligence/warningGuide';
import { groupFixesByProduct, type ProductFixGroup } from '../intelligence/warningFix';
import { DataFixDialog } from '../components/intelligence/DataFixDialog';
import { BulkFixDialog } from '../components/intelligence/BulkFixDialog';
import { buildAuditBundle, auditBundleFilename } from '../intelligence/auditBundle';
import {
  buildCalculationSteps,
  buildWhyExplanation,
  EVIDENCE_GROUP_ORDER,
  EVIDENCE_GROUP_TITLES,
  evidenceGroup,
  formatEvidenceValue,
  translateEvidenceLabel,
} from '../intelligence/explain';
import { useOptionalAiMention } from '../context/AiMentionContext';

/**
 * Condition names are FILTER/CHIP labels only — a problem statement, never a
 * status. The bare noun «تكدس مخزون» was the spec's complaint: it names a
 * category, not what is wrong or what it costs. The card states the problem in
 * a sentence (`problemAr` from buildRecommendationCopy); these shortened forms
 * exist so the filter chips fit on one line.
 */
const CONDITION_LABELS: Record<ConditionType, string> = {
  expired_stock: 'منتهي الصلاحية',
  expiry_risk: 'قرب انتهاء الصلاحية',
  overstock: 'مخزون أعلى من المستهدف',
  slow_moving: 'حركة بيع أبطأ من المعتاد',
  dead_stock: 'مخزون بلا حركة',
  replenishment_shortage: 'مخزون أقل من حد الطلب',
  warehouse_imbalance: 'توزيع غير متوازن بين المخازن',
  margin_floor_breach: 'هامش ربح تحت الحد',
};

const PRIMARY_FILTER_CONDITIONS: ConditionType[] = [
  'expiry_risk',
  'overstock',
  'replenishment_shortage',
  'slow_moving',
];

const ACTION_LABELS: Record<ActionType, string> = {
  price_reduction: 'تخفيض سعر',
  supplier_return: 'مرتجع للمورد',
  warehouse_transfer: 'تحويل بين المخازن',
  replenish: 'إعادة تموين',
  stop_replenishment: 'إيقاف تموين',
  quarantine_disposal: 'حجر / إتلاف',
  promotion_review: 'مراجعة عرض ترويجي',
  margin_review: 'مراجعة تسعير',
  hold_review: 'مراجعة يدوية للصنف',
};

/**
 * The DECISION side of an action's lifecycle. Executed/failed live in
 * EXECUTION_STATUS_LABELS below: «مقبول» means the person approved it, which is
 * not the same as the system having done it.
 */
const STATUS_LABELS: Record<PlanActionStatus, string> = {
  proposed: 'ينتظر قرارك',
  awaiting_approval: 'ينتظر موافقة',
  accepted: 'وافقت عليه',
  approved: 'معتمد',
  rejected: 'رفضته',
  executed: 'تم التنفيذ',
  failed: 'فشل التنفيذ',
  expired: 'انتهت صلاحيته',
  stale: 'يحتاج إعادة حساب',
};

const EXECUTION_STATUS_LABELS: Partial<Record<PlanActionStatus, string>> = {
  executed: 'نُفِّذ على المخزون',
  failed: 'لم يُنفَّذ — يمكنك إعادة المحاولة',
};

/** The action's execution state, or null when it is still a decision. */
function executionStateLabel(status: PlanActionStatus, executionSupported: boolean): string | null {
  return EXECUTION_STATUS_LABELS[status] ?? (executionSupported ? null : 'يُنفَّذ يدوياً');
}

const PRIORITY_LABELS: Record<PriorityClass, string> = {
  critical: 'حرج',
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
};

const PRIORITY_ORDER: Record<PriorityClass, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const OPEN_STATUSES = new Set<PlanActionStatus>([
  'proposed',
  'awaiting_approval',
  'accepted',
  'approved',
]);

const NEEDS_DECISION_STATUSES = new Set<PlanActionStatus>(['proposed', 'awaiting_approval']);
const READY_TO_EXECUTE_STATUSES = new Set<PlanActionStatus>(['accepted', 'approved']);

function formatArabicDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    const year = Number(parts[0]);
    const monthIndex = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (
      Number.isFinite(year) &&
      Number.isFinite(day) &&
      monthIndex >= 0 &&
      monthIndex < 12
    ) {
      return `${day} ${ARABIC_MONTHS[monthIndex]} ${year}`;
    }
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return `${parsed.getDate()} ${ARABIC_MONTHS[parsed.getMonth()]} ${parsed.getFullYear()}`;
}

function formatAmountNumber(cents: number | null): string {
  if (cents === null) return '—';
  return (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatMoneyEgp(cents: number | null): string {
  if (cents === null) return '—';
  return `${formatAmountNumber(cents)} ج.م`;
}

/** What a money figure MEASURES, spelled out under the number. */
const KIND_LABELS: Record<MetricKind, string> = {
  revenue: 'إيراد متوقع',
  cost: 'تكلفة',
  profit: 'ربح إجمالي',
  cash: 'نقدي',
  book_value: 'قيمة دفترية',
};

/**
 * The money cell for one action.
 *
 * It used to render `financial.potentialRecoveryCents` under the fixed heading
 * «استرداد متوقع» — so a purchase cost and a supplier refund appeared under the
 * same word. The metric dictionary names the figure; if it cannot be computed,
 * the cell says what is missing instead of showing zero.
 */
const PRICE_ACTION_TYPES = new Set<ActionType>(['price_reduction', 'margin_review']);

/**
 * Unit price sits in its own column, always two lines, so a markdown and a
 * replenishment line up. Currency lives in the column header, not on the figure.
 */
const ActionPriceCell: React.FC<{ action: InventoryPlanAction }> = ({ action }) => {
  const current = action.financial.currentPriceCents;
  const proposed = action.proposedPriceCents ?? action.financial.proposedPriceCents;
  const discount = action.financial.proposedDiscountPct;
  const showPair = PRICE_ACTION_TYPES.has(action.actionType) && (current !== null || proposed !== null);

  if (!showPair) {
    return (
      <div className="text-end">
        <div className="text-sm leading-5 tabular-nums text-text-muted">—</div>
        <div className="text-[11px] leading-4 text-transparent" aria-hidden="true">—</div>
      </div>
    );
  }

  return (
    <div className="text-end">
      <div className="flex items-baseline justify-end gap-1 text-sm leading-5 tabular-nums ltr-isolate">
        <span className="text-text-muted">{current === null ? '—' : formatAmountNumber(current)}</span>
        <span className="text-[11px] text-text-muted" aria-hidden="true">→</span>
        <span className="font-semibold text-text-heading">
          {proposed === null ? '—' : formatAmountNumber(proposed)}
        </span>
      </div>
      <div className="text-[11px] leading-4 tabular-nums text-text-muted ltr-isolate">
        {discount != null ? `−${discount}%` : 'للوحدة'}
      </div>
    </div>
  );
};

const ActionMoneyCell: React.FC<{ action: InventoryPlanAction }> = ({ action }) => {
  const metric = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);

  if (metric.cents === null) {
    return (
      <div className="text-end" title={metric.unavailableReasonAr ?? undefined}>
        <div className="text-sm leading-5 tabular-nums text-text-muted">—</div>
        <div className="truncate text-[11px] leading-4 text-text-muted">غير متاح</div>
      </div>
    );
  }

  return (
    <div className="text-end" title={metric.labelAr}>
      <div className="text-sm font-semibold leading-5 tabular-nums text-text-heading ltr-isolate">
        {formatAmountNumber(metric.cents)}
      </div>
      <div className="truncate text-[11px] leading-4 text-text-muted">{KIND_LABELS[metric.kind]}</div>
    </div>
  );
};

/**
 * Money for a set of actions, shown as one group per kind.
 *
 * There is no grand total by construction: `summarizeMoney` returns tallies, so
 * this component cannot print the mixed sum the old banner did.
 */
const MoneyGroups: React.FC<{ summary: MoneySummary; tone?: 'neutral' | 'success' | 'warning' }> = ({
  summary,
  tone = 'neutral',
}) => {
  const valueClass =
    tone === 'success' ? 'text-success-text' : tone === 'warning' ? 'text-warning-text' : 'text-text-heading';
  if (summary.tallies.length === 0 && summary.unavailable.length === 0) {
    return <p className="text-xs text-text-muted">لا يوجد مبلغ يمكن تقديره.</p>;
  }
  return (
    <div className="space-y-1">
      {summary.tallies.map(tally => (
        <div key={tally.metricKey} className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-text-muted">{tally.labelAr}</span>
          <span className={`shrink-0 text-sm font-semibold tabular-nums ltr-isolate ${valueClass}`}>
            {formatMoneyEgp(tally.cents)}
          </span>
        </div>
      ))}
      {summary.unavailable.length > 0 && (
        <div className="border-t border-border-default pt-1 text-[11px] leading-4 text-text-muted">
          {summary.unavailable.length} إجراء لا يمكن تقدير مبلغه — السبب ظاهر في صفّه.
        </div>
      )}
    </div>
  );
};

function qty(milli: number | null): string {
  if (milli === null) return '—';
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

/**
 * Arabic counts inflect by number: 1 توصية، 2 توصيتان، 3–10 توصيات، 11+ توصية.
 * "1 توصية" was printed for any count, and "2 توصية" is simply wrong.
 */
export function actionCountLabel(count: number): string {
  if (count === 0) return 'لا توجد توصيات';
  if (count === 1) return 'توصية واحدة';
  if (count === 2) return 'توصيتان';
  if (count >= 3 && count <= 10) return `${count} توصيات`;
  return `${count} توصية`;
}

function sanitizeArabicText(text: string): string {
  return text
    .replace(/\bday\(s\)\b/gi, 'يوم')
    .replace(/\/day\b/gi, '/يوم')
    .replace(/\bdays\b/gi, 'يوم')
    .replace(/\bday\b/gi, 'يوم');
}

function evidenceValue(action: InventoryPlanAction, label: string): string | null {
  const raw = action.evidence.find(item => item.label === label)?.value ?? null;
  return raw ? sanitizeArabicText(raw) : null;
}

function formatRecommendationSentence(action: InventoryPlanAction): string {
  const unitQty = action.proposedQuantityMilli !== null ? `${qty(action.proposedQuantityMilli)} وحدة` : null;
  const availableQty = evidenceValue(action, 'Available quantity');
  const remainingShelf = evidenceValue(action, 'Remaining shelf life');
  const daysOfCover = evidenceValue(action, 'Days of cover');
  const agingDays = evidenceValue(action, 'Age since last confirmed stock-in');

  switch (action.actionType) {
    case 'price_reduction': {
      const proposed = action.proposedPriceCents ?? action.financial.proposedPriceCents;
      const discount = action.financial.proposedDiscountPct;
      const priceBit =
        proposed !== null
          ? ` إلى ${formatMoneyEgp(proposed)}${discount != null ? ` (−${discount}%)` : ''}`
          : '';
      if (unitQty && remainingShelf) return `خفّض السعر على ${unitQty}${priceBit} · متبقي ${remainingShelf}`;
      if (unitQty) return `خفّض السعر على ${unitQty}${priceBit}`;
      return 'خفّض السعر لتسريع التصريف';
    }
    case 'supplier_return':
      return unitQty ? `أرجِع للمورد · ${unitQty}` : 'أرجِع الكمية الفائضة للمورد';
    case 'warehouse_transfer':
      return unitQty ? `حوّل بين المخازن · ${unitQty}` : 'حوّل الكمية بين المخازن';
    case 'replenish':
      return unitQty ? `اطلب تموين · ${unitQty} لتغطية العجز` : 'اطلب تمويناً لتغطية العجز';
    case 'stop_replenishment':
      return availableQty
        ? `أوقف التموين · المتاح ${availableQty} يتجاوز الحد الأقصى`
        : 'أوقف التموين مؤقتاً بسبب تكدس المخزون';
    case 'quarantine_disposal':
      return unitQty ? `اعزل أو أتلف · ${unitQty} منتهية الصلاحية` : 'اعزل أو أتلف الكمية منتهية الصلاحية';
    case 'promotion_review':
      return daysOfCover
        ? `راجع عرضاً ترويجياً · تغطية ${daysOfCover} يوم`
        : 'راجع عرضاً ترويجياً لتحريك المخزون';
    case 'margin_review':
      return 'راجع التسعير · سعر البيع أقل من الحد المسموح';
    case 'hold_review':
      if (agingDays) return `راجع بدون إجراء · بدون مبيعات منذ ${agingDays}`;
      return unitQty ? `راجع بدون إجراء · ${unitQty}` : 'راجع الصنف بدون إجراء فوري';
    default:
      return `${ACTION_LABELS[action.actionType]}${unitQty ? ` · ${unitQty}` : ''}`;
  }
}

function getStatusBadgeClasses(status: PlanActionStatus): string {
  if (NEEDS_DECISION_STATUSES.has(status)) {
    return 'bg-warning-bg text-warning-text border border-warning/30';
  }
  if (READY_TO_EXECUTE_STATUSES.has(status)) {
    return 'bg-transparent text-text-heading border border-text-heading';
  }
  if (status === 'executed') {
    return 'bg-success-bg text-success-text border border-success/30';
  }
  return 'bg-surface-muted text-text-muted border border-border-default';
}

function AskAboutRecommendation({
  action,
  compact = false,
}: {
  action: InventoryPlanAction;
  compact?: boolean;
}) {
  const mention = useOptionalAiMention();
  const { t } = useLocale();
  if (!mention) return null;

  return (
    <button
      type="button"
      data-ai-mention-ui="recommendation"
      aria-label={t('intel.askAboutAria')}
      title={t('intel.askAboutAria')}
      onClick={event => {
        event.stopPropagation();
        mention.openAssistant({
          title: `${action.productName}`,
          summary: [
            `الصنف: ${action.productName}`,
            `الكود: ${action.sku}`,
            `السبب الظاهر: ${CONDITION_LABELS[action.condition]}`,
            `التوصية: ${formatRecommendationSentence(action)}`,
            `التوضيح: ${buildWhyExplanation(action)}`,
          ].join('\n'),
          path: '/intelligence',
        });
      }}
      className={
        compact
          ? 'inline-flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading'
          : 'inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-text-body transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading'
      }
    >
      <AtSign className="size-4" aria-hidden="true" />
      {!compact && <span>{t('intel.askAbout')}</span>}
    </button>
  );
}

interface ActionDetailsPanelProps {
  action: InventoryPlanAction;
}

const ActionDetailsPanel: React.FC<ActionDetailsPanelProps> = ({ action }) => {
  const calc = buildCalculationSteps(action);
  const why = buildWhyExplanation(action);
  const copy = buildRecommendationCopy(action);
  const visibleEvidence = action.evidence.filter(
    ev => ev.label !== 'Allocated quantity after overlap check' || action.evidence.length <= 4
  );

  return (
    <div className="space-y-5 text-sm">
      {/*
        The four questions the screen never answered in one place: what is the
        action, what will change, can the system do it, and what happens next.
        Decision status and execution status are deliberately separate — being
        «مقبول» is not the same as having been executed.
      */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-border-default bg-surface-card p-3">
          <div className="text-xs font-medium text-text-muted">ما الذي سيتغيّر</div>
          <p className="mt-1 leading-6 text-text-body">{copy.resultAr || '—'}</p>
        </div>
        <div className="rounded-md border border-border-default bg-surface-card p-3">
          <div className="text-xs font-medium text-text-muted">التنفيذ</div>
          <p className="mt-1 leading-6 text-text-body">{copy.executionAr}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-full border border-border-default px-2 py-0.5 text-text-muted">
              قرار: {STATUS_LABELS[action.status]}
            </span>
            <span className="rounded-full border border-border-default px-2 py-0.5 text-text-muted">
              {action.executionSupported ? 'مسار آلي متاح' : 'تنفيذ يدوي'}
            </span>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-text-heading">لماذا هذه التوصية؟</div>
          <AskAboutRecommendation action={action} />
        </div>
        <p className="leading-7 text-text-body">{why}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="font-medium text-text-heading">الأرقام المستخدمة</span>
            <span className="text-xs text-text-muted">من اللقطة المخزنية المثبّتة</span>
          </div>
          {/*
            Grouped rather than flat: a reader needs to know which numbers
            describe the shelf, which describe demand, and which are settings.
            Order and values are the engine's; only the presentation is ours.
          */}
          <div className="space-y-2">
            {EVIDENCE_GROUP_ORDER.map(group => {
              const items = visibleEvidence.filter(ev => evidenceGroup(ev.label) === group);
              if (items.length === 0) return null;
              return (
                <div
                  key={group}
                  className="overflow-hidden rounded-md border border-border-default bg-surface-card"
                >
                  <div className="border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-xs font-semibold text-text-muted">
                    {EVIDENCE_GROUP_TITLES[group]}
                  </div>
                  <dl className="divide-y divide-border-default">
                    {items.map(ev => (
                      <div key={ev.label} className="flex items-baseline justify-between gap-3 px-3 py-2">
                        <dt className="min-w-0 text-text-muted">{translateEvidenceLabel(ev.label)}</dt>
                        <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                          {formatEvidenceValue(ev.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}

            <div className="overflow-hidden rounded-md border border-border-default bg-surface-card">
              <div className="border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-xs font-semibold text-text-muted">
                السعر والتكلفة
              </div>
              <dl className="divide-y divide-border-default">
                <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <dt className="text-text-muted">قيمة المخزون المعرّض</dt>
                  <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                    {formatMoneyEgp(action.financial.inventoryValueAtRiskCents)}
                  </dd>
                </div>
                {action.financial.unitCostCents !== null && (
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <dt className="text-text-muted">تكلفة الوحدة</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                      {formatMoneyEgp(action.financial.unitCostCents)}
                    </dd>
                  </div>
                )}
                {action.financial.minimumPriceCents !== null && (
                  <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <dt className="text-text-muted">أقل سعر مسموح</dt>
                    <dd className="shrink-0 font-semibold tabular-nums text-text-heading ltr-isolate">
                      {formatMoneyEgp(action.financial.minimumPriceCents)}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </div>

        <div>
          <div className="mb-2 font-medium text-text-heading">طريقة الحساب</div>
          <div className="rounded-md border border-border-default bg-surface-card p-3">
            <p className="text-text-muted">{calc.intro}</p>
            <ol className="mt-2 space-y-1.5 text-text-body">
              {calc.steps.map(step => (
                <li key={step} className="flex gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-600" />
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-border-default pt-2 font-medium text-text-heading">
              {calc.result}
            </p>
            <p className="mt-2 text-xs text-text-muted">
              الأولوية: {PRIORITY_LABELS[action.priority.class]}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export type IntelTab = 'plan' | 'assistant' | 'approvals';

interface IntelligencePageProps {
  /** Keeps tab changes inside the floating panel instead of navigating away. */
  embedded?: boolean;
  panelTab?: IntelTab;
  onPanelTabChange?: (tab: IntelTab) => void;
}

export const IntelligencePage: React.FC<IntelligencePageProps> = ({
  embedded = false,
  panelTab,
  onPanelTabChange,
}) => {
  const { currentUser } = useAuth();
  const { t } = useLocale();
  const { path, search, navigate } = useRouter();
  const { showToast } = useToast();
  const mention = useOptionalAiMention();
  const [embeddedTab, setEmbeddedTab] = useState<IntelTab>('assistant');

  // `/intelligence/approvals` is the sidebar's canonical approvals link; the
  // shell rewrites it to `?tab=approvals`, but resolve it here too so the first
  // paint is already correct and a deep link never flashes the plan tab.
  const requestedTab = new URLSearchParams(search).get('tab') as IntelTab | null;
  const routedTab: IntelTab = /^\/intelligence\/approvals\/?$/.test(path)
    ? 'approvals'
    : requestedTab === 'plan' || requestedTab === 'approvals'
      ? requestedTab
      : 'assistant';
  const activeTab: IntelTab = embedded ? (panelTab ?? embeddedTab) : routedTab;

  const changeTab = (tab: IntelTab) => {
    setInboxKey(k => k + 1);
    if (embedded) {
      onPanelTabChange?.(tab);
      setEmbeddedTab(tab);
      return;
    }
    navigate(tab === 'assistant' ? '/intelligence' : `/intelligence?tab=${tab}`);
  };

  useEffect(() => {
    if (!mention?.assistantOpenNonce) return;
    if (embedded) {
      setEmbeddedTab('assistant');
      onPanelTabChange?.('assistant');
      return;
    }
    if (routedTab !== 'assistant') {
      navigate('/intelligence');
    }
  }, [embedded, mention?.assistantOpenNonce, onPanelTabChange, routedTab, navigate]);

  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [killScope, setKillScope] = useState('none');
  const [inboxKey, setInboxKey] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [ks, app] = await Promise.all([
          fetchKillSwitch(),
          fetchApprovals('pending_approval'),
        ]);
        if (alive) {
          setKillScope(ks.effective_scope);
          setPendingApprovals((app.items ?? []).length);
        }
      } catch {
        // best-effort
      }
    })();
    return () => {
      alive = false;
    };
  }, [inboxKey]);

  const [, setPlans] = useState<PlanListEntry[]>([]);
  const [plan, setPlan] = useState<InventoryPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ConditionType>('all');
  const [queue, setQueue] = useState<'decision' | 'ready' | 'archive'>('decision');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [executeTarget, setExecuteTarget] = useState<InventoryPlanAction | null>(null);
  const [showPlanInfo, setShowPlanInfo] = useState(false);
  /** What the last run reused from earlier reviews, and what it could not. */
  const [warningsCollapsed, setWarningsCollapsed] = useState(false);
  const [fixTarget, setFixTarget] = useState<ProductFixGroup | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [carryInfo, setCarryInfo] = useState<{
    carried: Array<{ actionId: string; status: string; fromPlanId: string; reviewedBy?: string }>;
    notCarried: Array<{ actionId: string; previousStatus: string; reason: string }>;
  } | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const isViewer = currentUser?.role === 'viewer';

  const loadPlan = useCallback(
    async (planId: string) => {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(planId)}`,
        undefined,
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تحميل الخطة');
      const loaded = payload.plan as InventoryPlan;
      setPlan(loaded);
      setSelectedIds(new Set());
      // The plan carries its own explanation of what it reused. Reading it from
      // the record (not from the create response) is what makes the explanation
      // survive a reload.
      const storedCarry = loaded?.reviewCarry;
      setCarryInfo(
        storedCarry && (storedCarry.carried.length > 0 || storedCarry.notCarried.length > 0)
          ? { carried: storedCarry.carried as any, notCarried: storedCarry.notCarried as any }
          : null
      );
    },
    [currentUser?.id]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/intelligence/plans', undefined, currentUser?.id);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تحميل الخطط');
      const list = (payload.plans || []) as PlanListEntry[];
      setPlans(list);
      if (list[0]) await loadPlan(list[0].id);
      else setPlan(null);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الخطط');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, loadPlan]);

  useEffect(() => {
    void load();
  }, [load]);

  const startPlan = async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await apiFetch(
        '/api/intelligence/plans',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
        currentUser?.id
      ).catch(() => {
        throw new Error('تعذر الوصول إلى الخادم. تحقّق من الاتصال ثم أعد المحاولة.');
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || `تعذر إنشاء الخطة (${res.status})`);
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      setShowPlanInfo(false);
      // A regenerated plan reuses earlier decisions; say so, otherwise a plan
      // that already shows "executed" items looks like it did work by itself.
      const carried = Array.isArray(payload?.carriedDecisions) ? payload.carriedDecisions : [];
      const notCarried = Array.isArray(payload?.notCarriedDecisions) ? payload.notCarriedDecisions : [];
      setCarryInfo(carried.length || notCarried.length ? { carried, notCarried } : null);
      showToast(
        carried.length
          ? `تم إنشاء الخطة، واحتفظت بـ ${carried.length} قراراً من مراجعاتك السابقة`
          : 'تم إنشاء خطة العمل من بيانات المخزون الحالية',
        'success'
      );
    } catch (err: any) {
      // Set BOTH the inline error and a toast: the empty state is centred, so an
      // error rendered above the fold was easy to miss and looked like a dead
      // button. A refusal must never be silent.
      const message = err?.message || 'تعذر إنشاء الخطة';
      setError(message);
      showToast(message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const decide = async (action: InventoryPlanAction, decision: 'accept' | 'reject') => {
    if (!plan) return;
    setBusyAction(action.id);
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/actions/${encodeURIComponent(action.id)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تسجيل القرار');
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(action.id);
        return next;
      });
      showToast(decision === 'accept' ? 'تم قبول الإجراء' : 'تم رفض الإجراء', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر تسجيل القرار', 'error');
      if (String(err?.message || '').includes('تغيّر') || String(err?.message || '').includes('قديم')) {
        await load();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkApprove = async () => {
    if (!plan || selectedIds.size === 0 || bulkBusy || isViewer) return;
    setBulkBusy(true);
    let latestPlan = plan;
    let approved = 0;
    try {
      for (const actionId of selectedIds) {
        const res = await apiFetch(
          `/api/intelligence/plans/${encodeURIComponent(latestPlan.id)}/actions/${encodeURIComponent(actionId)}/decision`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ decision: 'accept' }),
          },
          currentUser?.id
        );
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload.plan) {
          latestPlan = payload.plan as InventoryPlan;
          approved++;
        }
      }
      setPlan(latestPlan);
      setSelectedIds(new Set());
      showToast(`تم قبول ${approved} إجراء`, 'success');
    } finally {
      setBulkBusy(false);
    }
  };

  const confirmExecute = async () => {
    if (!plan || !executeTarget) return;
    const action = executeTarget;
    setBusyAction(action.id);
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/actions/${encodeURIComponent(action.id)}/execute`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر تنفيذ الإجراء');
      setPlan(payload.plan as InventoryPlan);
      setExecuteTarget(null);
      showToast('تم تنفيذ الإجراء وتحديث المخزون', 'success');
    } catch (err: any) {
      showToast(err?.message || 'تعذر تنفيذ الإجراء', 'error');
      setExecuteTarget(null);
      await load();
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * Re-run the plan after a data fix, without the manual button's busy state (the
   * dialog is already closed). The data is saved either way, so a failed
   * recalculation must not read as a failed save.
   */
  const recalculateQuietly = async () => {
    if (!plan) return;
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/recalculate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id,
      );
      const payload = await res.json().catch(() => ({}));
      if (res.ok && payload?.plan) {
        setPlan(payload.plan as InventoryPlan);
        setSelectedIds(new Set());
        await load();
        showToast('تم حفظ البيانات وتحديث الخطة', 'success');
      } else {
        showToast('تم حفظ البيانات. تعذر تحديث الخطة — اضغط «إعادة حساب».', 'info');
      }
    } catch {
      showToast('تم حفظ البيانات. تعذر تحديث الخطة — اضغط «إعادة حساب».', 'info');
    }
  };

  const recalculate = async () => {
    if (!plan) return;
    setBusyAction('recalculate');
    try {
      const res = await apiFetch(
        `/api/intelligence/plans/${encodeURIComponent(plan.id)}/recalculate`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
        currentUser?.id
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || 'تعذر إعادة الحساب');
      setPlan(payload.plan as InventoryPlan);
      setSelectedIds(new Set());
      const carried = Array.isArray(payload?.carriedDecisions) ? payload.carriedDecisions : [];
      const notCarried = Array.isArray(payload?.notCarriedDecisions) ? payload.notCarriedDecisions : [];
      setCarryInfo(carried.length || notCarried.length ? { carried, notCarried } : null);
      await load();
      showToast(
        carried.length
          ? `خطة جديدة، احتفظت بـ ${carried.length} قراراً من مراجعاتك السابقة`
          : 'تم إنشاء خطة جديدة من الحالة الحالية',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'تعذر إعادة الحساب', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * The export is the audit record, so it carries more than the plan object: the
   * versions needed to reproduce the numbers, and the capability notes that are
   * deliberately kept OFF the screen. "No reservations" is true of every tenant on
   * every plan; leaving it under a warning icon on every plan teaches the reader
   * to skip the warning area, which is where the one fixable problem appears. It
   * must not be deleted, though — an auditor reviewing a price recommendation
   * needs to know the engine could not see reserved stock when it made it.
   */
  const exportPlan = () => {
    if (!plan) return;
    const bundle = buildAuditBundle(plan, new Date().toISOString());
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = auditBundleFilename(plan);
    anchor.click();
    URL.revokeObjectURL(url);
    showToast('تم تصدير الخطة للسجلات', 'success');
  };

  const filterChips = useMemo(() => {
    const counts = new Map<ConditionType, number>();
    for (const action of plan?.actions || []) {
      counts.set(action.condition, (counts.get(action.condition) ?? 0) + 1);
    }
    const extraConditions = [...counts.keys()].filter(
      c => !PRIMARY_FILTER_CONDITIONS.includes(c)
    );
    // Only conditions that actually have actions get a chip. A "0" chip is a
    // dead end: clicking it shows an empty screen, which reads as a bug.
    return [...PRIMARY_FILTER_CONDITIONS, ...extraConditions]
      .filter(condition => (counts.get(condition) ?? 0) > 0)
      .map(condition => ({
        condition,
        label: CONDITION_LABELS[condition],
        count: counts.get(condition) ?? 0,
      }));
  }, [plan]);

  const sortedVisibleActions = useMemo(() => {
    const filtered = (plan?.actions || []).filter(
      action => filter === 'all' || action.condition === filter
    );
    return [...filtered].sort((a, b) => {
      const priorityDiff =
        PRIORITY_ORDER[a.priority.class] - PRIORITY_ORDER[b.priority.class];
      if (priorityDiff !== 0) return priorityDiff;
      return b.financial.potentialRecoveryCents - a.financial.potentialRecoveryCents;
    });
  }, [plan, filter]);

  const groupedSections = useMemo(() => {
    const needsDecision: InventoryPlanAction[] = [];
    const readyToExecute: InventoryPlanAction[] = [];
    const archive: InventoryPlanAction[] = [];

    for (const action of sortedVisibleActions) {
      if (NEEDS_DECISION_STATUSES.has(action.status)) {
        needsDecision.push(action);
      } else if (READY_TO_EXECUTE_STATUSES.has(action.status)) {
        readyToExecute.push(action);
      } else {
        archive.push(action);
      }
    }

    return { needsDecision, readyToExecute, archive };
  }, [sortedVisibleActions]);

  // The synthesis the screen never did: what to do first, how much of the money
  // is actually actionable, and what is blocking the rest.
  const brief = useMemo(() => buildDecisionBrief(plan, 4), [plan]);
  // "7 تحذيرات" was 5 design notes and 2 fixable data gaps. Split them.
  const warningSummary = useMemo(() => summarizeWarnings(plan?.dataQuality), [plan?.dataQuality]);

  /**
   * The products whose missing price/cost is blocking pricing decisions.
   *
   * Names come from the plan's own actions, so the dialog says "كيك شوكولاتة"
   * rather than a product id — the plan already knows the name it used when it
   * decided to block.
   */
  const fixGroups = useMemo(() => {
    const names: Record<string, string> = {};
    for (const action of plan?.actions ?? []) {
      if (action.productId && action.productName) names[action.productId] = action.productName;
    }
    return groupFixesByProduct(warningSummary.data, names);
  }, [warningSummary.data, plan?.actions]);

  /**
   * Money for the open actions, grouped by metric.
   *
   * The subtitle used to end with «استرداد متوقع {total}», where `total` added
   * sales revenue to gross profit to a supplier refund. There is no such total
   * any more; the per-kind groups are shown in the brief below instead.
   */
  const planMoney = useMemo(() => summarizePlanMoney(plan?.actions ?? []), [plan?.actions]);

  /** The full action behind the brief's top entry, so its copy can be built. */
  const topActionSource = useMemo(() => {
    if (!plan || !brief?.topAction) return null;
    const id = brief.topAction.actionId;
    return plan.actions.find(action => action.id === id) ?? null;
  }, [plan, brief]);

  const planMetaSubtitle = useMemo(() => {
    if (activeTab !== 'plan' || !plan) return undefined;
    const awaiting = plan.actions.filter(action => NEEDS_DECISION_STATUSES.has(action.status)).length;
    const count = awaiting === 0
      ? 'لا شيء ينتظر قرارك'
      : awaiting === 1
        ? 'قرار واحد ينتظرك'
        : `${awaiting} قرارات تنتظرك`;
    return `خطة ${formatArabicDate(plan.analysisDate)} · ${actionCountLabel(plan.actions.length)} · ${count}`;
  }, [activeTab, plan]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderActionButtons = (action: InventoryPlanAction, fullWidth = false) => {
    const canDecide = !isViewer && NEEDS_DECISION_STATUSES.has(action.status);
    const canExecute = isAdmin && action.status === 'accepted' && action.executionSupported;

    if (!canDecide && !canExecute) return null;

    if (canDecide) {
      return (
        <div
          className={fullWidth ? 'flex flex-col gap-2 w-full' : 'inline-flex items-center gap-3'}
          onClick={e => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="dark"
            size="sm"
            className={`h-10 min-h-10 px-4 ${fullWidth ? 'w-full' : ''}`}
            disabled={busyAction === action.id}
            onClick={() => void decide(action, 'accept')}
          >
            قبول
          </Button>
          <button
            type="button"
            disabled={busyAction === action.id}
            onClick={() => void decide(action, 'reject')}
            className={`cursor-pointer text-sm font-medium text-text-muted transition-colors hover:text-text-heading disabled:opacity-50 ${
              fullWidth ? 'py-1.5 text-center' : ''
            }`}
          >
            رفض
          </button>
        </div>
      );
    }

    return (
      <div
        className={fullWidth ? 'w-full' : 'inline-flex items-center'}
        onClick={e => e.stopPropagation()}
      >
        <Button
          type="button"
          variant="dark"
          size="sm"
          className={`h-10 min-h-10 px-4 ${fullWidth ? 'w-full' : ''}`}
          disabled={busyAction === action.id}
          onClick={() => setExecuteTarget(action)}
        >
          تنفيذ
        </Button>
      </div>
    );
  };

  const renderSection = (
    items: InventoryPlanAction[],
    options: { isNeedsDecision?: boolean } = {}
  ) => {
    if (items.length === 0 || !plan) return null;

    return (
      <div className="overflow-x-auto rounded-md border border-border-default bg-surface-card">
        <div className="min-w-[40rem]">
          <div className="grid grid-cols-[minmax(12rem,1fr)_7.75rem_6.25rem_auto] items-center gap-2 border-b border-border-default bg-surface-muted/60 px-3 py-1.5 text-[11px] font-medium text-text-muted">
            <span className="flex items-center gap-2">
              {options.isNeedsDecision && !isViewer ? <span className="size-4 shrink-0" aria-hidden="true" /> : null}
              الصنف
            </span>
            <span className="text-end">السعر ج.م</span>
            <span className="text-end">الأثر ج.م</span>
            <span className="pe-1 text-end">الحالة</span>
          </div>
          <ul>
            {items.map(action => {
              const isOpen = expandedId === action.id;
              const isChecked = selectedIds.has(action.id);
              const toggle = () => setExpandedId(isOpen ? null : action.id);
              return (
                <li
                  key={action.id}
                  id={`action-${action.id}`}
                  className="scroll-mt-24 border-b border-border-default last:border-b-0"
                >
                  <div
                    onClick={toggle}
                    className="grid cursor-pointer grid-cols-[minmax(12rem,1fr)_7.75rem_6.25rem_auto] items-center gap-2 px-3 py-1.5 transition-colors duration-150 hover:bg-surface-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {options.isNeedsDecision && !isViewer && (
                        <div
                          onClick={event => event.stopPropagation()}
                          onKeyDown={event => event.stopPropagation()}
                        >
                          <Checkbox
                            aria-label={action.productName}
                            checked={isChecked}
                            onChange={() => toggleSelect(action.id)}
                          />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold leading-5 text-text-heading">
                          {action.productName}
                        </div>
                        <div className="truncate text-xs leading-4 text-text-muted">
                          <span className="ltr-isolate">{action.sku}</span>
                          <span> · {ACTION_LABELS[action.actionType]}</span>
                        </div>
                      </div>
                    </div>
                    <ActionPriceCell action={action} />
                    <ActionMoneyCell action={action} />
                    <div className="flex items-center justify-end gap-1">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${getStatusBadgeClasses(
                          action.status
                        )}`}
                      >
                        {STATUS_LABELS[action.status]}
                      </span>
                      <AskAboutRecommendation action={action} compact />
                      {renderActionButtons(action)}
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-label={isOpen ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}
                        onClick={event => {
                          event.stopPropagation();
                          toggle();
                        }}
                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted hover:bg-surface-muted hover:text-text-heading"
                      >
                        {isOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div
                      className="border-t border-border-default bg-surface-muted/25 px-4 py-3"
                      onClick={event => event.stopPropagation()}
                    >
                      <ActionDetailsPanel action={action} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  };

  const planActions = activeTab === 'plan' && (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="dark"
        size="md"
        onClick={() => void startPlan()}
        disabled={starting || isViewer}
      >
        {starting ? 'جاري التخطيط…' : 'إنشاء خطة جديدة'}
      </Button>
      {plan && (
        <>
          <Button
            variant="outline"
            size="md"
            onClick={() => void recalculate()}
            disabled={isViewer || busyAction === 'recalculate'}
          >
            إعادة حساب
          </Button>
          <Button variant="ghost" size="md" onClick={exportPlan}>
            تصدير
          </Button>
          <Button variant="ghost" size="md" onClick={() => setShowPlanInfo(true)}>
            معلومات الخطة
          </Button>
        </>
      )}
    </div>
  );

  const workspaceTabs = [
    { id: 'assistant', label: t('intel.tabAssistant') },
    { id: 'plan', label: t('intel.tabPlan') },
    {
      id: 'approvals',
      label: t('intel.tabApprovals'),
      count: pendingApprovals > 0 ? pendingApprovals : undefined,
    },
  ];

  return (
    <PageContainer flush={embedded} className={embedded ? 'h-full min-h-0' : 'gap-4'}>
      {embedded ? null : (
        <PageHeader
          title={t('nav.agent')}
          subtitle={
            activeTab === 'plan'
              ? planMetaSubtitle
              : activeTab === 'assistant'
                ? t('intel.launcherHint')
                : undefined
          }
          tabVariant="underline"
          tabs={workspaceTabs}
          activeTab={activeTab}
          onTabChange={next => changeTab(next as IntelTab)}
          primaryAction={activeTab === 'plan' ? planActions : undefined}
        />
      )}

      {killScope !== 'none' && activeTab !== 'plan' && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-bg px-4 py-3 text-sm font-semibold text-warning-text"
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>
            {t('agent.killPrefix')} ({killScope})
          </span>
        </div>
      )}

      <div
        className={
          activeTab === 'assistant'
            ? `flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-card ${
                embedded ? 'rounded-md border border-border-default' : 'min-h-[540px] rounded-lg border border-border-default'
              }`
            : 'hidden'
        }
      >
        <AgentChat onProposalChange={() => setInboxKey(k => k + 1)} />
      </div>

      <div
        className={
          activeTab === 'approvals'
            ? embedded
              ? 'min-h-0 flex-1 overflow-y-auto'
              : 'min-h-0'
            : 'hidden'
        }
      >
        <ApprovalsInbox refreshKey={inboxKey} layout={embedded ? 'panel' : 'page'} />
      </div>

      <div
        className={
          activeTab === 'plan'
            ? embedded
              ? 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto'
              : 'flex flex-col gap-4'
            : 'hidden'
        }
      >
      {embedded && activeTab === 'plan' ? <div className="shrink-0">{planActions}</div> : null}
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            {error}
          </span>
          <Button variant="outline" size="md" onClick={() => void load()}>
            إعادة المحاولة
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-3 rounded-lg border border-border-default bg-surface-card p-4" role="status">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !plan ? (
        <EmptyState
          title="لا توجد خطة بعد"
          description="أنشئ خطة عمل حتمية من قواعد الصلاحية والتكدس والبطء والتموين."
          action={
            <Button
              variant="dark"
              size="md"
              onClick={() => void startPlan()}
              disabled={isViewer}
            >
              إنشاء خطة جديدة
            </Button>
          }
        />
      ) : (
        <>
          {/* What the run reused from earlier reviews, and what it could not. */}
          {carryInfo && (carryInfo.carried.length > 0 || carryInfo.notCarried.length > 0) && (
            <div className="rounded-lg border border-border-default bg-surface-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-text-heading">
                  <RotateCcw className="size-4 text-info" aria-hidden="true" />
                  قرارات محفوظة من مراجعاتك السابقة
                  {carryInfo.carried.length > 0 && (
                    <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs tabular-nums text-text-body ltr-isolate">
                      {carryInfo.carried.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCarryInfo(null)}
                  className="cursor-pointer text-xs text-text-muted underline-offset-2 hover:text-text-heading hover:underline"
                >
                  إخفاء
                </button>
              </div>

              {carryInfo.carried.length > 0 && (
                <p className="mt-1 text-sm leading-6 text-text-muted">
                  هذه الإجراءات أُعيد حسابها بنفس الأرقام، فبقيت على القرار الذي اتخذته سابقاً بدلاً من
                  أن تُعرض عليك من جديد.
                </p>
              )}

              {carryInfo.notCarried.length > 0 && (
                <div className="mt-3 rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-text">
                  <div className="mb-1 font-semibold">
                    {carryInfo.notCarried.length} قراراً لم يُنقل — تغيّرت أرقامه
                  </div>
                  <p className="text-xs leading-6 opacity-90">
                    القرار السابق مرتبط بالمخزون والسعر والتشغيلة التي اتُّخذ عليها. تغيّرها يعني أن
                    المراجعة السابقة لم تعد صالحة، فأُعيد الإجراء إلى «بحاجة لقرارك».
                  </p>
                </div>
              )}
            </div>
          )}

          {/*
            The warnings, split by what the reader can do about them. Before this
            the page listed raw codes flat, so five permanent design notes looked
            like five faults in the tenant's own inventory and buried the two real
            data gaps. Fixable items get a route to the screen that fixes them.
          */}
          {warningSummary.totalCount > 0 && !warningsCollapsed && (
            <div className="rounded-lg border border-border-default bg-surface-card p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {warningSummary.actionableCount > 0 ? (
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  )}
                  <span className="text-sm font-medium text-text-heading">{warningSummary.headline}</span>
                </div>
                <div className="flex items-center gap-3">
                  {fixGroups.length > 0 && isAdmin && !isViewer && (
                    <button
                      type="button"
                      // One product is not a batch: open the focused dialog rather
                      // than a one-row table dressed up as bulk editing.
                      onClick={() => (fixGroups.length === 1 ? setFixTarget(fixGroups[0]) : setBulkOpen(true))}
                      className="cursor-pointer rounded-md border border-brand-600 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
                    >
                      {fixGroups.length === 1 ? 'استكمل البيانات' : `استكمل ${fixGroups.length} أصناف مرة واحدة`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setWarningsCollapsed(true)}
                    className="cursor-pointer text-xs text-text-muted underline-offset-2 hover:text-text-heading hover:underline"
                  >
                    إخفاء
                  </button>
                </div>
              </div>

              {warningSummary.dataGroups.length > 0 && (
                <ul className="mt-2.5 space-y-1.5">
                  {warningSummary.dataGroups.map(group => (
                    <li
                      key={group.code}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning-bg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-warning-text">
                          {group.title}
                          {group.productIds.length > 0 && (
                            <span className="ms-1.5 text-xs font-normal tabular-nums ltr-isolate">
                              ({group.productIds.length})
                            </span>
                          )}
                        </div>
                        {group.fix && (
                          <div className="mt-0.5 text-xs leading-5 text-warning-text/90">{group.fix}</div>
                        )}
                      </div>
                      {(() => {
                        // Fix it here when we know how, rather than sending the
                        // owner hunting for one product in the inventory screen.
                        const target = fixGroups.find(
                          candidate => candidate.codes.includes(group.code) && candidate.productId === group.productIds[0],
                        ) ?? fixGroups.find(candidate => candidate.codes.includes(group.code));
                        if (target && isAdmin && !isViewer) {
                          return (
                            <Button variant="outline" size="md" onClick={() => setFixTarget(target)}>
                              استكمل البيانات
                            </Button>
                          );
                        }
                        if (!group.route) return null;
                        return (
                          <Button variant="outline" size="md" onClick={() => navigate(group.route!.href)}>
                            {group.route.label}
                          </Button>
                        );
                      })()}
                    </li>
                  ))}
                </ul>
              )}

              {/*
                Capability notes are NOT listed here. "No reservations", "no
                warehouse dimension", "no price elasticity" are true of every
                tenant on every plan, so showing them under a warning icon every
                single time teaches the reader to skip the warning area — which is
                exactly where the one fixable problem appears. They still reach the
                audit trail through «تصدير».
              */}
              {warningSummary.design.length + warningSummary.info.length > 0 && warningSummary.data.length === 0 && (
                <p className="mt-2 text-xs leading-5 text-text-muted">
                  {warningSummary.design.length + warningSummary.info.length} ملاحظات على قدرات النظام مسجّلة في ملف
                  التصدير — لا شيء يحتاج إجراءً منك.
                </p>
              )}
            </div>
          )}

          {/*
            Filter Chips (single row).
            They look like tabs and act like filters, but nothing said so: a click
            narrowed the list with no announcement. Now the state is written out
            above them, and picking a category with no matches says "filtered"
            rather than showing the empty-plan screen.
          */}
          <div id="plan-actions" className="scroll-mt-24">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-muted">
                {filter === 'all'
                  ? `كل التوصيات (${plan.actions.length}) — اضغط على تصنيف للتصفية`
                  : `معروض ${sortedVisibleActions.length} من ${plan.actions.length} — ${CONDITION_LABELS[filter] || filter}`}
              </span>
              {filter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="cursor-pointer text-xs font-medium text-brand-600 underline-offset-2 hover:underline"
                >
                  إلغاء التصفية
                </button>
              )}
            </div>
            <div className={`flex items-center gap-2 overflow-x-auto pb-1 ${embedded ? 'sticky top-0 z-10 bg-surface-page' : ''}`}>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors duration-150 ${
                filter === 'all'
                  ? 'border-surface-dark bg-surface-dark font-semibold text-text-on-dark'
                  : 'border-border-default bg-surface-card font-medium text-text-body hover:border-border-strong hover:text-text-heading'
              }`}
            >
              <span>الكل</span>
              <span
                className={`tabular-nums ltr-isolate ${
                  filter === 'all' ? 'text-text-on-dark/75' : 'text-text-muted'
                }`}
              >
                {plan.actions.length}
              </span>
            </button>

            {filterChips.map(chip => {
              const isActive = filter === chip.condition;
              return (
                <button
                  key={chip.condition}
                  type="button"
                  onClick={() => setFilter(chip.condition)}
                  className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors duration-150 ${
                    isActive
                      ? 'border-surface-dark bg-surface-dark font-semibold text-text-on-dark'
                      : 'border-border-default bg-surface-card font-medium text-text-body hover:border-border-strong hover:text-text-heading'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span
                    className={`tabular-nums ltr-isolate ${
                      isActive ? 'text-text-on-dark/75' : 'text-text-muted'
                    }`}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
            </div>
          </div>

          {/*
            The brief. A plan with 15 recommendations, all equally prominent,
            never answered the three questions a shop owner actually has on
            opening it: what do I do first, how much of this money can I act on,
            and why can't I act on the rest. `buildDecisionBrief` derives that
            from facts already in the plan; this only presents it.
          */}
          {brief && (
            <div className="rounded-lg border border-border-default bg-surface-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-text-heading">{brief.headline}</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {/*
                    People try to click these counts. They now filter the list and
                    scroll to it, so the number and the rows it describes are never
                    out of sight of each other.
                  */}
                  {brief.byCondition.slice(0, 5).map(entry => {
                    const isActive = filter === entry.condition;
                    const label = CONDITION_LABELS[entry.condition as ConditionType] || entry.condition;
                    return (
                      <button
                        key={entry.condition}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          setFilter(isActive ? 'all' : (entry.condition as ConditionType));
                          document.getElementById('plan-actions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        title={isActive ? 'إلغاء التصفية' : `اعرض ${entry.count} ${label} فقط`}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors duration-150 ${
                          isActive
                            ? 'border-surface-dark bg-surface-dark font-semibold text-text-on-dark'
                            : 'border-transparent bg-surface-muted text-text-body hover:border-border-strong hover:text-text-heading'
                        }`}
                      >
                        {label}
                        <span className="font-semibold tabular-nums ltr-isolate">{entry.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 grid gap-4 border-t border-border-default pt-3 md:grid-cols-3">
                {/* 1. what to do first */}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-text-muted">ابدأ بهذا</div>
                  {brief.topAction && topActionSource ? (
                    <>
                      <div className="mt-1 line-clamp-2 text-xs leading-5 text-text-muted">
                        {brief.topAction.productName}
                      </div>
                      <div className="mt-1 line-clamp-1 text-sm font-semibold leading-5 text-text-heading">
                        {buildRecommendationCopy(topActionSource).titleAr}
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <span className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                          {brief.topAction.amountCents === null
                            ? 'غير متاح'
                            : formatMoneyEgp(brief.topAction.amountCents)}
                        </span>
                        <span className="text-xs text-text-muted">{brief.topAction.amountLabelAr}</span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => {
                          const actionId = brief.topAction!.actionId;
                          const target = plan.actions.find(item => item.id === actionId);
                          setFilter('all');
                          if (target && READY_TO_EXECUTE_STATUSES.has(target.status)) setQueue('ready');
                          else if (target && !NEEDS_DECISION_STATUSES.has(target.status)) setQueue('archive');
                          else setQueue('decision');
                          setExpandedId(actionId);
                          document.getElementById(`action-${actionId}`)?.scrollIntoView({
                            block: 'center',
                          });
                        }}
                      >
                        افتح القرار
                      </Button>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-text-muted">لا شيء ينتظر قرارك الآن.</p>
                  )}
                </div>

                {/*
                  2. The money, one group per metric.
                  This panel used to be headed «المال على الطاولة» and held a
                  single figure plus a split by actionability — three sums of a
                  field that means revenue for a markdown, cash for a supplier
                  return and profit for a replenishment. Numbers of different
                  kinds are not added here, and there is no total.
                */}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-text-muted">الأرقام المالية، كل نوع على حدة</div>
                  <div className="mt-1.5">
                    <MoneyGroups summary={brief.money} />
                    <p className="mt-1.5 text-[11px] leading-4 text-text-muted">
                      لا يوجد «إجمالي»: الإيراد المتوقع والربح الإجمالي والتكلفة النقدية وقيمة المخزون
                      الدفترية أرقام مختلفة، وجمعها يعطي رقماً لا معنى له.
                    </p>
                  </div>
                  <div className="mt-2 border-t border-border-default pt-1.5">
                    <div className="text-[11px] text-text-muted">منها قابل للتنفيذ عبر النظام الآن</div>
                    <MoneyGroups summary={brief.actionableMoney} tone="success" />
                  </div>
                  {brief.stuckMoney.tallies.length > 0 && (
                    <div className="mt-2 border-t border-border-default pt-1.5">
                      <div className="text-[11px] text-text-muted">
                        ومنها معلّق — يحتاج بيانات أو تنفيذاً يدوياً
                      </div>
                      <MoneyGroups summary={brief.stuckMoney} tone="warning" />
                    </div>
                  )}
                </div>

                {/* 3. why the rest is stuck */}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-text-muted">ما الذي يمنع تنفيذ الباقي</div>
                  {brief.blocked.length === 0 && brief.dataBlockers.length === 0 ? (
                    <p className="mt-1 text-sm text-success-text">لا يوجد مانع — كل الإجراءات قابلة للتنفيذ.</p>
                  ) : (
                    <>
                      {brief.blocked.length > 0 && (
                        <div className="mt-1 text-sm text-text-body">
                          <span className="font-semibold tabular-nums ltr-isolate">{brief.blocked.length}</span>{' '}
                          إجراء بلا مسار تنفيذ آلي — يُنفَّذ يدوياً بعد موافقتك.
                        </div>
                      )}
                      {warningSummary.dataGroups.length > 0 && (
                        <ul className="mt-1.5 space-y-1">
                          {warningSummary.dataGroups.slice(0, 3).map(group => (
                            <li key={group.code} className="text-xs leading-5 text-warning-text">
                              <span className="font-semibold">
                                {group.productIds.length > 0
                                  ? `${group.productIds.length} × ${group.title}`
                                  : group.title}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              </div>

            </div>
          )}

          {sortedVisibleActions.length === 0 ? (
            /*
              An empty plan is the most common first-run experience, and it used
              to say "no recommendations in this category" — a filter message —
              even when nothing had been filtered and the real answer was "we
              looked at your stock and every rule stayed quiet". The plan
              already carries what it analysed; show it.
            */
            (() => {
              const verdict = explainEmptyPlan(plan, plan.actions.length, sortedVisibleActions.length);
              return (
                <div className="rounded-lg border border-border-default bg-surface-card p-6">
                  <div className="flex flex-col items-center gap-2 text-center">
                    {verdict.kind === 'noInventory' ? (
                      <AlertTriangle className="size-8 text-warning" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
                    )}
                    <h3 className="text-lg font-semibold text-text-heading">{verdict.headline}</h3>
                    <p className="max-w-xl text-sm leading-6 text-text-muted">{verdict.detail}</p>
                  </div>

                  <dl className="mx-auto mt-5 grid max-w-lg grid-cols-3 gap-2">
                    {verdict.facts.map(fact => (
                      <div
                        key={fact.label}
                        className="rounded-md border border-border-default bg-surface-muted/40 px-3 py-2 text-center"
                      >
                        <dt className="text-[11px] text-text-muted">{fact.label}</dt>
                        <dd className="mt-0.5 text-base font-semibold tabular-nums text-text-heading ltr-isolate">
                          {fact.value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {verdict.blockers.length > 0 && (
                    <div className="mx-auto mt-4 max-w-lg rounded-md border border-warning/40 bg-warning-bg p-3 text-sm text-warning-text">
                      <div className="mb-1 font-semibold">بيانات ناقصة تمنع التوصية</div>
                      <ul className="space-y-1">
                        {verdict.blockers.slice(0, 5).map(blocker => (
                          <li key={blocker.code} className="flex gap-2">
                            <span className="font-mono text-xs opacity-70 ltr-isolate">{blocker.code}</span>
                            <span>{blocker.message}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {verdict.kind === 'noInventory' && (
                    <p className="mx-auto mt-3 max-w-lg text-center text-xs text-text-muted">
                      ابدأ بإضافة صنف من <span className="font-medium text-text-body">المخزون ← الأصناف</span>،
                      أو استلم بضاعة من <span className="font-medium text-text-body">المشتريات ← استلام بضاعة</span>.
                    </p>
                  )}

                  {verdict.kind === 'filterHidesRows' && (
                    <div className="mt-4 text-center">
                      <Button variant="outline" size="md" onClick={() => setFilter('all')}>
                        عرض كل التوصيات
                      </Button>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="space-y-2">
              <div
                role="tablist"
                aria-label="حالة التوصيات"
                className="inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-border-default bg-surface-muted p-0.5"
              >
                {(
                  [
                    ['decision', 'بانتظار القرار', groupedSections.needsDecision.length],
                    ['ready', 'جاهزة للتنفيذ', groupedSections.readyToExecute.length],
                    ['archive', 'السجل', groupedSections.archive.length],
                  ] as const
                ).map(([id, label, count]) => {
                  const active = queue === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setQueue(id)}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-2.5 text-xs transition-colors duration-150 ${
                        active
                          ? 'bg-surface-card font-semibold text-text-heading shadow-xs'
                          : 'font-medium text-text-muted hover:text-text-heading'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="tabular-nums ltr-isolate">{count}</span>
                    </button>
                  );
                })}
              </div>
              {queue === 'decision' &&
                renderSection(groupedSections.needsDecision, { isNeedsDecision: true })}
              {queue === 'ready' && renderSection(groupedSections.readyToExecute)}
              {queue === 'archive' && renderSection(groupedSections.archive)}
              {((queue === 'decision' && groupedSections.needsDecision.length === 0) ||
                (queue === 'ready' && groupedSections.readyToExecute.length === 0) ||
                (queue === 'archive' && groupedSections.archive.length === 0)) && (
                <p className="rounded-md border border-border-default bg-surface-card px-3 py-6 text-center text-sm text-text-muted">
                  لا توجد توصيات في هذا التبويب.
                </p>
              )}
            </div>
          )}

          {!isViewer && selectedIds.size > 0 && (
            <div className="sticky bottom-4 z-30 mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-4 py-3 shadow-lg">
              <span className="text-sm font-semibold tabular-nums text-text-heading">
                تم تحديد {selectedIds.size}
              </span>
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="dark"
                  size="sm"
                  isLoading={bulkBusy}
                  onClick={() => void handleBulkApprove()}
                >
                  قبول المحدد
                </Button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setSelectedIds(new Set())}
                  className="cursor-pointer text-sm font-medium text-text-muted transition-colors hover:text-text-heading disabled:opacity-50"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>
          )}
        </>
      )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(executeTarget)}
        title="تنفيذ الإجراء المخزني"
        description={
          executeTarget
            ? `سيتم تنفيذ «${ACTION_LABELS[executeTarget.actionType]}» على الصنف «${executeTarget.productName}» وتحديث البيانات.`
            : ''
        }
        confirmText="تنفيذ"
        tone="brand"
        isLoading={Boolean(executeTarget && busyAction === executeTarget.id)}
        onConfirm={() => void confirmExecute()}
        onClose={() => setExecuteTarget(null)}
      />

      <Dialog
        isOpen={showPlanInfo && Boolean(plan)}
        onClose={() => setShowPlanInfo(false)}
        title="معلومات الخطة"
      >
        {plan && (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">تاريخ التحليل</span>
              <span className="font-medium text-text-heading">
                {formatArabicDate(plan.analysisDate)}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">إصدار القواعد</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.rulesetVersion}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">إصدار الإعدادات</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.configurationVersion}
              </span>
            </div>
            <div className="flex justify-between gap-4 border-b border-border-default pb-2">
              <span className="text-text-muted">إصدار الخوارزمية</span>
              <span className="font-mono text-text-heading ltr-isolate">
                {plan.algorithmVersion}
              </span>
            </div>
            <div className="flex flex-col gap-1 border-b border-border-default pb-2">
              <span className="text-text-muted">بصمة الخطة (Plan Hash)</span>
              <span className="break-all font-mono text-xs text-text-heading ltr-isolate">
                {plan.planHash}
              </span>
            </div>
            <div className="flex flex-col gap-1 border-b border-border-default pb-2">
              <span className="text-text-muted">الأرقام المالية للخطة — كل نوع على حدة</span>
              <MoneyGroups summary={planMoney.all} />
              <span className="mt-1 text-[11px] leading-4 text-text-muted">
                لا يوجد «إجمالي» هنا: الإيراد المتوقع والربح الإجمالي والتكلفة النقدية وقيمة المخزون
                الدفترية أرقام مختلفة الطبيعة، وجمعها في رقم واحد يعطي رقماً لا معنى له.
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-text-muted">بصمة اللقطة (Snapshot Hash)</span>
              <span className="break-all font-mono text-xs text-text-heading ltr-isolate">
                {plan.snapshotHash}
              </span>
            </div>
          </div>
        )}
      </Dialog>

      {/*
        Inline fix for a blocked product field. On save we re-run the plan, because
        the whole point of filling the field is that the recommendations it blocked
        should now appear — leaving the plan stale would look like nothing happened.
      */}
      <BulkFixDialog
        isOpen={bulkOpen}
        groups={fixGroups}
        onClose={() => setBulkOpen(false)}
        userId={currentUser?.id}
        onSaved={async () => {
          setBulkOpen(false);
          await recalculateQuietly();
        }}
      />

      <DataFixDialog
        group={fixTarget}
        onClose={() => setFixTarget(null)}
        userId={currentUser?.id}
        onSaved={async () => {
          await recalculateQuietly();
        }}
      />
    </PageContainer>
  );
};
