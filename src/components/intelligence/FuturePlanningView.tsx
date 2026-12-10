import React, { useMemo } from 'react';
import {
  AlertTriangle,
  AtSign,
  CalendarClock,
  CheckCircle2,
  PackagePlus,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type { InventoryPlan, InventoryPlanAction } from '../../intelligence/types';
import { buildWhyExplanation } from '../../intelligence/explain';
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

const OPEN_STATUSES = new Set(['proposed', 'awaiting_approval', 'accepted', 'approved']);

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
  const ic = useMemo(() => intelligencePageCopy(locale), [locale]);

  const { stockNeeds, expiryWatch, warningSummary } = useMemo(() => {
    const open = (plan?.actions ?? []).filter(a => OPEN_STATUSES.has(a.status));
    return {
      stockNeeds: open.filter(
        a => a.actionType === 'replenish' || a.condition === 'replenishment_shortage'
      ),
      expiryWatch: open.filter(
        a => a.condition === 'expired_stock' || a.condition === 'expiry_risk'
      ),
      warningSummary: summarizeWarnings(plan?.dataQuality),
    };
  }, [plan]);

  const renderPlanningRow = (action: InventoryPlanAction, kind: 'replenish' | 'expiry') => {
    const why = buildWhyExplanation(action);
    const suggestedUnits =
      action.proposedQuantityMilli !== null
        ? Math.round(action.proposedQuantityMilli / 1000)
        : null;

    return (
      <li
        key={action.id}
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-page p-3.5"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-text-heading">{action.productName}</span>
            <span className="text-xs text-text-muted ltr-isolate">({action.sku})</span>
            <span className="rounded-full border border-border-default bg-surface-card px-2 py-0.5 text-[11px] text-text-muted">
              {ic.priorityLabels[action.priority.class]}
            </span>
          </div>
          <p className="text-xs leading-5 text-text-muted">{why}</p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {kind === 'replenish' && suggestedUnits !== null && (
            <div className="text-end">
              <div className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                {formatDashboardInteger(suggestedUnits, locale)}
              </div>
              <div className="text-[11px] text-text-muted">{t('intel.ws.planningSuggestedOrder')}</div>
            </div>
          )}
          {kind === 'expiry' && (
            <div className="text-end">
              <div className="text-sm font-semibold tabular-nums text-text-heading ltr-isolate">
                {ic.formatMoney(action.financial.inventoryValueAtRiskCents)}
              </div>
              <div className="text-[11px] text-text-muted">{t('intel.ws.planningValueAtRisk')}</div>
            </div>
          )}
          <Button variant="outline" size="sm" onClick={() => onReviewAction(action.id)}>
            {t('intel.ws.reviewDecision')}
          </Button>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Honesty Banner */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-5 text-brand-600" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-text-heading">
                {t('intel.ws.planningHeading')}
              </h2>
            </div>
            <p className="mt-1 text-sm leading-6 text-text-muted">
              {t('intel.ws.planningSub')}
            </p>
          </div>
          {plan && (
            <span className="rounded-full border border-border-default bg-surface-muted px-3 py-1 text-xs font-medium text-text-muted ltr-isolate">
              {ic.formatPlanDate(plan.analysisDate)}
            </span>
          )}
        </div>

        <p className="mt-4 rounded-lg border border-warning/30 bg-warning-bg px-3.5 py-2.5 text-xs leading-5 text-warning-text">
          {t('intel.ws.planningHonestyNote')}
        </p>

        {/* Contextual OR stress-test triggers wired to real agent tools */}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={<AtSign className="size-3.5" />}
            onClick={() =>
              onAskAdvisor(
                locale === 'ar'
                  ? 'قيّم مخاطر خطة المخزون الحالية لو الطلب قل أو زاد (تحليل سيناريوهات الطلب منخفض/عادي/مرتفع)'
                  : 'Assess how sensitive the current plan is under low, base, and high demand regimes',
                {
                  title: t('intel.ws.tabPlanning'),
                  summary: `Plan ${plan?.id ?? 'current'} (${plan?.analysisDate ?? ''}): ${stockNeeds.length} replenishment needs, ${expiryWatch.length} expiry risks.`,
                }
              )
            }
          >
            {t('intel.ws.planningCheckRisk')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon={<AtSign className="size-3.5" />}
            onClick={() =>
              onAskAdvisor(
                locale === 'ar'
                  ? 'راجع دقة توصيات خطة المخزون على بياناتي السابقة (Backtest) واشرح النتائج والقيود بوضوح'
                  : 'Run a walk-forward backtest on my store history and explain accuracy metrics and caveats plainly',
                {
                  title: t('intel.ws.tabPlanning'),
                  summary: `Backtest request for plan ${plan?.id ?? 'current'}.`,
                }
              )
            }
          >
            {t('intel.ws.planningCheckBacktest')}
          </Button>
        </div>
      </section>

      {/* 1. Upcoming Stock Needs */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PackagePlus className="size-4 text-text-heading" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text-heading">
              {t('intel.ws.planningStockNeeds')}
            </h3>
          </div>
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
            {formatDashboardInteger(stockNeeds.length, locale)}
          </span>
        </div>
        {stockNeeds.length === 0 ? (
          <p className="text-sm text-text-muted">{t('intel.ws.planningEmptyNeeds')}</p>
        ) : (
          <ul className="space-y-2.5">{stockNeeds.map(a => renderPlanningRow(a, 'replenish'))}</ul>
        )}
      </section>

      {/* 2. Upcoming Expiry Watch */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
            <h3 className="text-base font-semibold text-text-heading">
              {t('intel.ws.planningExpiryWatch')}
            </h3>
          </div>
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-text-heading ltr-isolate">
            {formatDashboardInteger(expiryWatch.length, locale)}
          </span>
        </div>
        {expiryWatch.length === 0 ? (
          <p className="text-sm text-text-muted">{t('intel.ws.planningEmptyExpiry')}</p>
        ) : (
          <ul className="space-y-2.5">{expiryWatch.map(a => renderPlanningRow(a, 'expiry'))}</ul>
        )}
      </section>

      {/* 3. Items Needing More Information (Data Gaps) */}
      <section className="rounded-xl border border-border-default bg-surface-card p-5">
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
                    candidate.productId === group.productIds[0]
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
