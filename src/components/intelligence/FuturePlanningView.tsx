import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  AtSign,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  HelpCircle,
  PackagePlus,
  PauseCircle,
  Send,
  ShieldAlert,
  Sparkles,
  Tag,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type { InventoryPlan } from '../../intelligence/types';
import {
  buildFutureBusinessPlan,
  type BusinessPlanFocus,
  type BusinessPlanItem,
  type PlanHorizonDays,
  type TimelinePhase,
} from '../../intelligence/businessPlan';
import { summarizeWarnings } from '../../intelligence/warningGuide';
import type { ProductFixGroup } from '../../intelligence/warningFix';
import { intelligencePageCopy } from '../../i18n/intelligencePageCopy';
import { useLocale } from '../../context/LocaleContext';
import { formatDashboardInteger } from '../../utils/dashboardNumberFormat';
import { Button } from '../ui';

interface FuturePlanningViewProps {
  plan: InventoryPlan | null;
  fixGroups: ProductFixGroup[];
  isAdmin: boolean;
  isViewer: boolean;
  onReviewAction: (actionId: string) => void;
  onFixProduct: (group: ProductFixGroup) => void;
  onAskAdvisor: (prompt: string, context?: { title: string; summary: string }) => void;
}

type PillarFilter = 'all' | 'buy' | 'move' | 'reduce' | 'risks' | 'profit';

const HORIZON_OPTIONS: ReadonlyArray<{ value: PlanHorizonDays; key: 'intel.ws.planHorizon7' | 'intel.ws.planHorizon14' | 'intel.ws.planHorizon30' }> = [
  { value: 7, key: 'intel.ws.planHorizon7' },
  { value: 14, key: 'intel.ws.planHorizon14' },
  { value: 30, key: 'intel.ws.planHorizon30' },
];

const FOCUS_OPTIONS: ReadonlyArray<{
  value: BusinessPlanFocus;
  key: 'intel.ws.planFocusBalanced' | 'intel.ws.planFocusWaste' | 'intel.ws.planFocusCash' | 'intel.ws.planFocusSales';
}> = [
  { value: 'balanced', key: 'intel.ws.planFocusBalanced' },
  { value: 'reduce_waste', key: 'intel.ws.planFocusWaste' },
  { value: 'protect_cash', key: 'intel.ws.planFocusCash' },
  { value: 'boost_sales', key: 'intel.ws.planFocusSales' },
];

export const FuturePlanningView: React.FC<FuturePlanningViewProps> = ({
  plan,
  fixGroups,
  isAdmin,
  isViewer,
  onReviewAction,
  onFixProduct,
  onAskAdvisor,
}) => {
  const { locale, t } = useLocale();
  const isAr = locale === 'ar';
  const ic = useMemo(() => intelligencePageCopy(locale), [locale]);

  const [horizonDays, setHorizonDays] = useState<PlanHorizonDays>(7);
  const [focus, setFocus] = useState<BusinessPlanFocus>('balanced');
  const [activePillar, setActivePillar] = useState<PillarFilter>('all');
  const [customRequest, setCustomRequest] = useState('');

  const businessPlan = useMemo(
    () => (plan ? buildFutureBusinessPlan(plan, { horizonDays, focus }) : null),
    [plan, horizonDays, focus],
  );

  const warningSummary = useMemo(() => summarizeWarnings(plan?.dataQuality), [plan]);

  const planContextSummary = useMemo(() => {
    if (!businessPlan) return 'No active store plan yet.';
    return [
      `Plan ${businessPlan.planId} (${businessPlan.analysisDate}), horizon: ${horizonDays} days, focus: ${focus}.`,
      `Buy: ${businessPlan.counts.toBuy}, Move: ${businessPlan.counts.toMove}, Reduce/hold: ${businessPlan.counts.toReduce}, Already expired (quarantine only): ${businessPlan.counts.expired}, Expiring soon: ${businessPlan.counts.expiringSoon}, Profit opportunities: ${businessPlan.counts.profitOpportunities}, Data gaps: ${businessPlan.counts.dataBlockers}.`,
    ].join(' ');
  }, [businessPlan, horizonDays, focus]);

  const submitCustomPlanRequest = (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    onAskAdvisor(trimmed, {
      title: t('intel.ws.planningHeading'),
      summary: planContextSummary,
    });
    setCustomRequest('');
  };

  const askAboutItem = (item: BusinessPlanItem) => {
    const userPrompt = isAr
      ? `اشرحلي ليه «${item.productName}» موجود في الخطة دي، وإيه أفضل خطوة أعملها معاه دلوقتي؟`
      : `Explain why "${item.productName}" is in this plan and what the best next step is right now.`;

    const details = [
      `Product: ${item.productName} (${item.sku}, id=${item.productId}), actionId=${item.actionId}, type=${item.actionType}, condition=${item.condition}, priority=${item.priority}.`,
      item.quantityUnits != null ? `Role=${item.quantityRole}, quantity=${item.quantityUnits} units.` : '',
      item.discountPct != null ? `Suggested discount=${item.discountPct}% (basis=${item.benefitBasis}).` : '',
      `Book value at cost=${ic.formatMoney(item.bookValueAtRiskCents)}.`,
      `Horizon=${horizonDays}d, Focus=${focus}.`,
    ]
      .filter(Boolean)
      .join(' ');

    onAskAdvisor(userPrompt, {
      title: `${t('intel.ws.planningHeading')} — ${item.productName}`,
      summary: details,
    });
  };

  const priorityBadgeClass = (priority: TimelinePhase['priority']): string => {
    if (priority === 'urgent') return 'border-danger/30 bg-danger-bg text-danger-text';
    if (priority === 'high') return 'border-warning/30 bg-warning-bg text-warning-text';
    if (priority === 'medium') return 'border-border-default bg-surface-muted text-text-heading';
    return 'border-success/30 bg-success-bg text-success-text';
  };

  const priorityLabel = (priority: TimelinePhase['priority']): string => {
    if (priority === 'urgent') return t('intel.ws.planPriorityUrgent');
    if (priority === 'high') return t('intel.ws.planPriorityHigh');
    if (priority === 'medium') return t('intel.ws.planPriorityMedium');
    return t('intel.ws.planPriorityFollowup');
  };

  const topAdviceToneClass = (tone: 'danger' | 'warning' | 'success' | 'neutral'): string => {
    if (tone === 'danger') return 'border-danger/30 bg-danger-bg text-danger-text';
    if (tone === 'warning') return 'border-warning/30 bg-warning-bg text-warning-text';
    if (tone === 'success') return 'border-success/30 bg-success-bg text-success-text';
    return 'border-border-default bg-surface-muted text-text-heading';
  };

  const renderPlanItemCard = (
    item: BusinessPlanItem,
    variant: 'buy' | 'move' | 'reduce' | 'expired' | 'expiringSoon' | 'profit',
  ) => {
    const qtyLabel =
      item.quantityRole === 'buy'
        ? t('intel.ws.planQtyBuy')
        : item.quantityRole === 'quarantine'
          ? t('intel.ws.planQtyQuarantine')
          : t('intel.ws.planQtyMove');

    const cardBorder =
      variant === 'expired'
        ? 'border-danger/35 bg-danger-bg/40'
        : variant === 'expiringSoon'
          ? 'border-warning/35 bg-surface-page'
          : 'border-border-default bg-surface-page';

    const checklist = isAr ? item.checklistAr : item.checklistEn;
    const reason = isAr ? item.reasonAr : item.reasonEn;
    const impact = isAr ? item.impactAr : item.impactEn;

    return (
      <li
        key={`${variant}-${item.actionId}`}
        className={`rounded-xl border p-4 transition-colors ${cardBorder}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Identity + badges */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-text-heading">{item.productName}</span>
              <span className="text-xs text-text-muted ltr-isolate">({item.sku})</span>
              {variant === 'expired' ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-bg px-2.5 py-0.5 text-[11px] font-semibold text-danger-text">
                  <Ban className="size-3" aria-hidden="true" />
                  {t('intel.ws.planExpiredBadge')}
                </span>
              ) : (
                <span className="rounded-full border border-border-default bg-surface-card px-2 py-0.5 text-[11px] font-medium text-text-muted">
                  {ic.priorityLabels[item.priority]}
                </span>
              )}
              {variant !== 'expired' && item.discountPct != null && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    item.benefitBasis === 'modeled'
                      ? 'border-success/30 bg-success-bg text-success-text'
                      : 'border-warning/30 bg-warning-bg text-warning-text'
                  }`}
                >
                  {item.discountPct}% ·{' '}
                  {item.benefitBasis === 'modeled'
                    ? t('intel.ws.planDiscountModeled')
                    : t('intel.ws.planDiscountAssumption')}
                </span>
              )}
            </div>

            {/* Key factual chips */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
              {item.currentStockLabel && (
                <span>
                  {t('intel.ws.planCurrentStock')}:{' '}
                  <strong className="font-medium text-text-body ltr-isolate">
                    {item.currentStockLabel}
                  </strong>
                </span>
              )}
              {item.reorderPointLabel && (
                <span>
                  {t('intel.ws.planReorderPoint')}:{' '}
                  <strong className="font-medium text-text-body ltr-isolate">
                    {item.reorderPointLabel}
                  </strong>
                </span>
              )}
              {item.expiryLabel && (
                <span>
                  {t('intel.ws.planExpiryDate')}:{' '}
                  <strong className="font-medium text-text-body ltr-isolate">
                    {item.expiryLabel}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Primary numeric callout (clearly labeled by role) */}
          <div className="flex shrink-0 flex-wrap items-center gap-4">
            {item.quantityUnits !== null && (
              <div className="text-end">
                <div className="text-base font-bold tabular-nums text-text-heading ltr-isolate">
                  {formatDashboardInteger(item.quantityUnits, locale)}{' '}
                  <span className="text-xs font-normal text-text-muted">
                    {t('intel.ws.planUnitsLabel')}
                  </span>
                </div>
                <div className="text-[11px] text-text-muted">{qtyLabel}</div>
              </div>
            )}
            {(variant === 'expired' || variant === 'expiringSoon' || item.bookValueAtRiskCents > 0) && (
              <div className="text-end">
                <div className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                  {ic.formatMoney(item.bookValueAtRiskCents)}
                </div>
                <div className="text-[11px] text-text-muted">{t('intel.ws.planningValueAtRisk')}</div>
              </div>
            )}
          </div>
        </div>

        {/* Reason */}
        <div className="mt-3 rounded-lg border border-border-default/70 bg-surface-card px-3 py-2.5">
          <div className="text-[11px] font-semibold text-text-muted">{t('intel.ws.planWhyHeading')}</div>
          <p className="mt-0.5 text-xs leading-5 text-text-body">{reason}</p>
        </div>

        {/* Pre-action checklist */}
        {checklist.length > 0 && (
          <div className="mt-3">
            <div className="text-[11px] font-semibold text-text-heading">
              {t('intel.ws.planBeforeActHeading')}
            </div>
            <ul className="mt-1 space-y-1">
              {checklist.map((line, i) => (
                <li key={i} className="flex items-start gap-2 text-xs leading-5 text-text-muted">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-text-muted/60" aria-hidden="true" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Footer: expected impact + explicit actions */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border-default/70 pt-3">
          <p className="text-xs text-text-muted">
            <span className="font-semibold text-text-body">{t('intel.ws.planImpactHeading')} </span>
            {impact}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={<HelpCircle className="size-3.5" />}
              onClick={() => askAboutItem(item)}
            >
              {t('intel.ws.planAskWhy')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => onReviewAction(item.actionId)}>
              {t('intel.ws.planReviewApprove')}
            </Button>
          </div>
        </div>
      </li>
    );
  };

  const quickPlanChips: ReadonlyArray<{ label: string; prompt: string }> = [
    {
      label: t('intel.ws.planChipTop3Today'),
      prompt: isAr
        ? 'إيه أهم 3 حاجات لازم أعملها النهارده في المحل بناءً على الخطة الحالية؟'
        : 'What are the top 3 things I should do in the store today based on the current plan?',
    },
    {
      label: t('intel.ws.planChipNoDiscounts'),
      prompt: isAr
        ? 'اعمل لي خطة للأسبوع الجاي بدون خصومات على الأسعار، وقولي البدائل العملية لتحريك البضاعة.'
        : 'Give me a plan for the next week without price discounts, with practical alternatives to move slow stock.',
    },
    {
      label: t('intel.ws.planChipFocusWaste'),
      prompt: isAr
        ? 'رتّب لي خطة تركّز على تقليل الهالك والمنتجات القريبة من انتهاء الصلاحية الأول.'
        : 'Prioritize a plan focused first on reducing waste and near-expiry products.',
    },
    {
      label: t('intel.ws.planChipLowCash'),
      prompt: isAr
        ? 'لو السيولة المتاحة للشراء محدودة الأسبوع ده، إيه أولى الأصناف اللي أشتريها وإيه اللي أقدر أأجله؟'
        : 'If my purchasing budget is tight this week, which items must I buy first and which can wait?',
    },
  ];

  const showPillar = (key: Exclude<PillarFilter, 'all'>) =>
    activePillar === 'all' || activePillar === key;

  const totalRisks = (businessPlan?.counts.expired ?? 0) + (businessPlan?.counts.expiringSoon ?? 0);
  const totalMoveOrHold = (businessPlan?.counts.toMove ?? 0) + (businessPlan?.counts.toReduce ?? 0);

  return (
    <div className="space-y-6">
      {/* 1. Plan Overview Header + Horizon & Focus Controls + Summary Stats + Top Advice */}
      <section className="rounded-2xl border border-border-default bg-surface-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-5 text-brand-600" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-text-heading">
                {t('intel.ws.planningHeading')}
              </h2>
            </div>
            <p className="mt-1 text-sm leading-6 text-text-muted">{t('intel.ws.planningSub')}</p>
          </div>
          {plan && (
            <span className="rounded-full border border-border-default bg-surface-muted px-3 py-1 text-xs font-medium text-text-muted ltr-isolate">
              {ic.formatPlanDate(plan.analysisDate)}
            </span>
          )}
        </div>

        {/* Horizon & Owner Focus selectors */}
        <div className="mt-5 grid gap-4 border-t border-border-default/70 pt-4 lg:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-semibold text-text-muted">
              {t('intel.ws.planHorizonLabel')}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('intel.ws.planHorizonLabel')}>
              {HORIZON_OPTIONS.map(opt => {
                const active = horizonDays === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setHorizonDays(opt.value)}
                    aria-pressed={active}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-border-default bg-surface-page text-text-body hover:bg-surface-muted'
                    }`}
                  >
                    {t(opt.key)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold text-text-muted">
              {t('intel.ws.planFocusLabel')}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('intel.ws.planFocusLabel')}>
              {FOCUS_OPTIONS.map(opt => {
                const active = focus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFocus(opt.value)}
                    aria-pressed={active}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-border-default bg-surface-page text-text-body hover:bg-surface-muted'
                    }`}
                  >
                    {t(opt.key)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4 Summary Metric Tiles */}
        {businessPlan && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setActivePillar('buy')}
              className="rounded-xl border border-border-default bg-surface-page p-3.5 text-start transition-colors hover:bg-surface-muted"
            >
              <div className="text-2xl font-bold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(businessPlan.counts.toBuy, locale)}
              </div>
              <div className="mt-1 text-xs text-text-muted">{t('intel.ws.planStatBuy')}</div>
            </button>

            <button
              type="button"
              onClick={() => setActivePillar('move')}
              className="rounded-xl border border-border-default bg-surface-page p-3.5 text-start transition-colors hover:bg-surface-muted"
            >
              <div className="text-2xl font-bold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(totalMoveOrHold, locale)}
              </div>
              <div className="mt-1 text-xs text-text-muted">{t('intel.ws.planStatMove')}</div>
            </button>

            <button
              type="button"
              onClick={() => setActivePillar('risks')}
              className="rounded-xl border border-border-default bg-surface-page p-3.5 text-start transition-colors hover:bg-surface-muted"
            >
              <div className="text-2xl font-bold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(totalRisks, locale)}
              </div>
              <div className="mt-1 text-xs text-text-muted">{t('intel.ws.planStatRisks')}</div>
            </button>

            <button
              type="button"
              onClick={() => setActivePillar('all')}
              className="rounded-xl border border-border-default bg-surface-page p-3.5 text-start transition-colors hover:bg-surface-muted"
            >
              <div className="text-2xl font-bold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(businessPlan.counts.totalTasks, locale)}
              </div>
              <div className="mt-1 text-xs text-text-muted">{t('intel.ws.planStatTasks')}</div>
            </button>
          </div>
        )}

        {/* Top Priority Recommendation Banner */}
        {businessPlan && (
          <div className={`mt-4 rounded-xl border p-4 ${topAdviceToneClass(businessPlan.topAdvice.tone)}`}>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-90">
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>{t('intel.ws.planTopAdviceLabel')}</span>
            </div>
            <div className="mt-1 text-sm font-semibold">
              {isAr ? businessPlan.topAdvice.titleAr : businessPlan.topAdvice.titleEn}
            </div>
            <p className="mt-1 text-xs leading-5 opacity-95">
              {isAr ? businessPlan.topAdvice.bodyAr : businessPlan.topAdvice.bodyEn}
            </p>
          </div>
        )}

        {/* Honesty note */}
        <p className="mt-3 text-xs leading-5 text-text-muted">
          {t('intel.ws.planningHonestyNote')} {t('intel.ws.planNoAutoExecutionNote')}
        </p>
      </section>

      {/* 2. Step-by-Step Execution Schedule */}
      {businessPlan && businessPlan.timeline.length > 0 && (
        <section className="rounded-2xl border border-border-default bg-surface-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-brand-600" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-heading">
                  {t('intel.ws.planTimelineHeading')}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planTimelineSub')}</p>
            </div>
          </div>

          <ol className="mt-4 grid gap-3 md:grid-cols-2">
            {businessPlan.timeline.map(phase => (
              <li
                key={phase.id}
                className="flex flex-col justify-between rounded-xl border border-border-default bg-surface-page p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand-600">
                      {isAr ? phase.whenAr : phase.whenEn}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${priorityBadgeClass(
                        phase.priority,
                      )}`}
                    >
                      {priorityLabel(phase.priority)}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-sm font-semibold text-text-heading">
                    {isAr ? phase.titleAr : phase.titleEn}
                  </h4>
                  <ul className="mt-2 space-y-1.5">
                    {(isAr ? phase.tasksAr : phase.tasksEn).map((task, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs leading-5 text-text-body">
                        <span
                          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-600/70"
                          aria-hidden="true"
                        />
                        <span>{task}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {phase.relatedActionIds.length > 0 && (
                  <div className="mt-3 pt-2 border-t border-border-default/60">
                    <button
                      type="button"
                      onClick={() => onReviewAction(phase.relatedActionIds[0])}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                    >
                      <span>{t('intel.ws.planJumpDecisions')}</span>
                      <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 3. Tailor Your Plan with Hesabi (Conversational Front Door + Stress-test Tools) */}
      <section className="rounded-2xl border border-border-default bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <AtSign className="size-4 text-brand-600" aria-hidden="true" />
              <h3 className="text-base font-semibold text-text-heading">
                {t('intel.ws.planAskHeading')}
              </h3>
            </div>
            <p className="mt-0.5 text-xs leading-5 text-text-muted">{t('intel.ws.planAskSub')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onAskAdvisor(
                  isAr
                    ? 'قيّم مخاطر خطة المخزون لو الطلب قل أو زاد الفترة الجاية، واشرحلي ده يعني إيه لمتجري ببساطة.'
                    : 'Test how sensitive the current plan is if demand is lower or higher, and explain what that means for my store plainly.',
                  {
                    title: t('intel.ws.planningHeading'),
                    summary: planContextSummary,
                  },
                )
              }
            >
              {t('intel.ws.planningCheckRisk')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onAskAdvisor(
                  isAr
                    ? 'راجع دقة توصيات خطة المخزون على مبيعاتي السابقة واشرحلي إيه اللي نقدر نعتمد عليه وإيه اللي لسه ناقص.'
                    : 'Review past accuracy (backtest) on my store history and explain what is reliable and what data is still missing.',
                  {
                    title: t('intel.ws.planningHeading'),
                    summary: planContextSummary,
                  },
                )
              }
            >
              {t('intel.ws.planningCheckBacktest')}
            </Button>
          </div>
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            submitCustomPlanRequest(customRequest);
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={customRequest}
            onChange={e => setCustomRequest(e.target.value)}
            placeholder={t('intel.ws.planAskPlaceholder')}
            aria-label={t('intel.ws.planAskHeading')}
            className="min-w-[220px] flex-1 rounded-xl border border-border-default bg-surface-page px-3.5 py-2 text-sm text-text-heading placeholder:text-text-muted focus:border-brand-600 focus:outline-none"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!customRequest.trim()}
            icon={<Send className="size-3.5" />}
          >
            {t('intel.ws.planAskSend')}
          </Button>
        </form>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {quickPlanChips.map(chip => (
            <button
              key={chip.label}
              type="button"
              onClick={() => submitCustomPlanRequest(chip.prompt)}
              className="rounded-full border border-border-default bg-surface-page px-3 py-1 text-xs font-medium text-text-body transition-colors hover:border-brand-600/50 hover:bg-surface-muted"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </section>

      {/* 4. Action Plan Pillar Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t('intel.ws.planningHeading')}>
        {(
          [
            { id: 'all', label: t('intel.ws.planPillarAll'), count: null },
            { id: 'buy', label: t('intel.ws.planPillarBuy'), count: businessPlan?.counts.toBuy ?? 0 },
            { id: 'risks', label: t('intel.ws.planPillarRisks'), count: totalRisks },
            { id: 'move', label: t('intel.ws.planPillarMove'), count: businessPlan?.counts.toMove ?? 0 },
            { id: 'reduce', label: t('intel.ws.planPillarReduce'), count: businessPlan?.counts.toReduce ?? 0 },
            {
              id: 'profit',
              label: t('intel.ws.planPillarProfit'),
              count: businessPlan?.counts.profitOpportunities ?? 0,
            },
          ] as const
        ).map(tab => {
          const active = activePillar === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActivePillar(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-border-default bg-surface-card text-text-body hover:bg-surface-muted'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ltr-isolate ${
                    active ? 'bg-white/20 text-white' : 'bg-surface-muted text-text-muted'
                  }`}
                >
                  {formatDashboardInteger(tab.count, locale)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Pillar A: Expiry Risks — STRICTLY split between ALREADY EXPIRED vs EXPIRING SOON */}
      {showPillar('risks') && businessPlan && (
        <div className="space-y-4">
          {businessPlan.expiredRisks.length > 0 && (
            <section className="rounded-2xl border border-danger/35 bg-surface-card p-5">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <AlertOctagon className="size-4 text-danger" aria-hidden="true" />
                    <h3 className="text-base font-semibold text-danger-text">
                      {t('intel.ws.planExpiredTitle')}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planExpiredSub')}</p>
                </div>
                <span className="rounded-full bg-danger-bg px-2.5 py-0.5 text-xs font-semibold tabular-nums text-danger-text ltr-isolate">
                  {formatDashboardInteger(businessPlan.expiredRisks.length, locale)}
                </span>
              </div>
              <ul className="space-y-3">
                {businessPlan.expiredRisks.map(item => renderPlanItemCard(item, 'expired'))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-border-default bg-surface-card p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-text-heading">
                    {t('intel.ws.planExpiringSoonTitle')}
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planExpiringSoonSub')}</p>
              </div>
              <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(businessPlan.expiringSoonRisks.length, locale)}
              </span>
            </div>
            {businessPlan.expiringSoonRisks.length === 0 ? (
              <p className="text-sm text-text-muted">{t('intel.ws.planningEmptyExpiry')}</p>
            ) : (
              <ul className="space-y-3">
                {businessPlan.expiringSoonRisks.map(item => renderPlanItemCard(item, 'expiringSoon'))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Pillar B: What to Buy */}
      {showPillar('buy') && businessPlan && (
        <section className="rounded-2xl border border-border-default bg-surface-card p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <PackagePlus className="size-4 text-brand-600" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-heading">
                  {t('intel.ws.planBuyTitle')}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planBuySub')}</p>
            </div>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
              {formatDashboardInteger(businessPlan.toBuy.length, locale)}
            </span>
          </div>
          {businessPlan.toBuy.length === 0 ? (
            <p className="text-sm text-text-muted">{t('intel.ws.planningEmptyNeeds')}</p>
          ) : (
            <ul className="space-y-3">
              {businessPlan.toBuy.map(item => renderPlanItemCard(item, 'buy'))}
            </ul>
          )}
        </section>
      )}

      {/* Pillar C: What to Move / Clear (strictly non-expired) */}
      {showPillar('move') && businessPlan && (
        <section className="rounded-2xl border border-border-default bg-surface-card p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Tag className="size-4 text-warning" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-heading">
                  {t('intel.ws.planMoveTitle')}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planMoveSub')}</p>
            </div>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
              {formatDashboardInteger(businessPlan.toMove.length, locale)}
            </span>
          </div>
          {businessPlan.toMove.length === 0 ? (
            <p className="text-sm text-text-muted">{t('intel.ws.planMoveEmpty')}</p>
          ) : (
            <ul className="space-y-3">
              {businessPlan.toMove.map(item => renderPlanItemCard(item, 'move'))}
            </ul>
          )}
        </section>
      )}

      {/* Pillar D: What to Reduce / Pause Reordering */}
      {showPillar('reduce') && businessPlan && (
        <section className="rounded-2xl border border-border-default bg-surface-card p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <PauseCircle className="size-4 text-text-heading" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-heading">
                  {t('intel.ws.planReduceTitle')}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planReduceSub')}</p>
            </div>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
              {formatDashboardInteger(businessPlan.toReduce.length, locale)}
            </span>
          </div>
          {businessPlan.toReduce.length === 0 ? (
            <p className="text-sm text-text-muted">{t('intel.ws.planReduceEmpty')}</p>
          ) : (
            <ul className="space-y-3">
              {businessPlan.toReduce.map(item => renderPlanItemCard(item, 'reduce'))}
            </ul>
          )}
        </section>
      )}

      {/* Pillar E: Profit & Margin Opportunities */}
      {showPillar('profit') && businessPlan && (
        <section className="rounded-2xl border border-border-default bg-surface-card p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="size-4 text-success" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-heading">
                  {t('intel.ws.planProfitTitle')}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-text-muted">{t('intel.ws.planProfitSub')}</p>
            </div>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
              {formatDashboardInteger(businessPlan.profitOpportunities.length, locale)}
            </span>
          </div>
          {businessPlan.profitOpportunities.length === 0 ? (
            <p className="text-sm text-text-muted">{t('intel.ws.planProfitEmpty')}</p>
          ) : (
            <ul className="space-y-3">
              {businessPlan.profitOpportunities.map(item => renderPlanItemCard(item, 'profit'))}
            </ul>
          )}
        </section>
      )}

      {/* 5. Items Needing More Information (Data Gaps with direct fix buttons) */}
      <section className="rounded-2xl border border-border-default bg-surface-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {warningSummary.actionableCount > 0 ? (
              <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
            )}
            <h3 className="text-base font-semibold text-text-heading">
              {t('intel.ws.planningMissingInfo')}
            </h3>
          </div>
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
            {formatDashboardInteger(warningSummary.actionableCount, locale)}
          </span>
        </div>

        {warningSummary.dataGroups.length === 0 ? (
          <p className="text-sm text-text-muted">{t('intel.ws.planningEmptyGaps')}</p>
        ) : (
          <ul className="space-y-2">
            {warningSummary.dataGroups.map(group => {
              const target =
                fixGroups.find(
                  candidate =>
                    candidate.codes.includes(group.code) &&
                    candidate.productId === group.productIds[0],
                ) ?? fixGroups.find(candidate => candidate.codes.includes(group.code));

              return (
                <li
                  key={group.code}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-bg px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-warning-text">
                      {group.title}{' '}
                      {group.productIds.length > 0 && (
                        <span className="text-xs font-normal tabular-nums ltr-isolate">
                          ({group.productIds.length})
                        </span>
                      )}
                    </div>
                    {group.fix && (
                      <div className="mt-0.5 text-xs text-warning-text/90">{group.fix}</div>
                    )}
                  </div>
                  {target && isAdmin && !isViewer && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Wrench className="size-3.5" />}
                      onClick={() => onFixProduct(target)}
                    >
                      {ic.ui.completeData}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
