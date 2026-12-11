import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { DashboardAnalyticsResponse } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { formatDashboardInteger, formatDashboardNumber } from '../../utils/dashboardNumberFormat';
import { Button } from '../ui';
import { KpiCard } from './KpiCard';

export interface FinancialKpiGridProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  isViewer: boolean;
  onNavigate: (path: string) => void;
}

export const FinancialKpiGrid: React.FC<FinancialKpiGridProps> = ({
  data,
  locale,
  copy,
  isViewer,
  onNavigate,
}) => {
  const [showSecondary, setShowSecondary] = useState(false);

  const cur = data.currency;
  const fmtMoney = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);
  const compLabel = data.comparison === 'none' ? undefined : copy.comparisonLabels[data.comparison];

  const grossProfit = data.executive.grossProfit;
  const grossMargin = data.executive.grossMarginPct;
  const opProfit = data.executive.operatingProfit;
  const invCostVal = data.inventoryAnalytics.valueAtCost;

  const expiredNearValue =
    !isViewer &&
    data.inventoryAnalytics.expiredValueAtCost !== undefined &&
    data.inventoryAnalytics.nearExpiryValueAtCost !== undefined
      ? data.inventoryAnalytics.expiredValueAtCost + data.inventoryAnalytics.nearExpiryValueAtCost
      : null;

  return (
    <section
      data-ai-section="kpis"
      data-ai-title={copy.kpis.sectionTitle}
      className="space-y-4"
    >
      {/* Primary Executive KPI Grid: 4 cols desktop, 2 tablet, 1 mobile */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={copy.kpis.netRevenue}
          value={fmtMoney(data.executive.netRevenue.current)}
          unit={cur}
          basisLabel={copy.kpis.periodBasis}
          formulaTooltip={copy.kpis.netRevenueFormula}
          deltaPct={data.executive.netRevenue.deltaPct}
          comparisonLabel={compLabel}
          subtext={`${fmtInt(data.salesActivity.invoicesCount.current)} ${copy.cols.invoices}`}
          onClick={() => onNavigate('/sales/invoices')}
        />

        <KpiCard
          label={copy.kpis.grossProfit}
          value={
            isViewer
              ? '—'
              : grossProfit?.current !== null && grossProfit?.current !== undefined
                ? fmtMoney(grossProfit.current)
                : copy.kpis.unavailable
          }
          unit={!isViewer && grossProfit?.current !== null && grossProfit?.current !== undefined ? cur : undefined}
          basisLabel={copy.kpis.periodBasis}
          formulaTooltip={copy.kpis.grossProfitFormula}
          deltaPct={!isViewer ? grossProfit?.deltaPct : null}
          comparisonLabel={compLabel}
          tone={
            !isViewer && grossProfit?.current !== null && grossProfit?.current !== undefined
              ? grossProfit.current < 0
                ? 'danger'
                : 'default'
              : 'default'
          }
          coverageBadge={
            isViewer
              ? copy.kpis.restrictedViewer
              : grossProfit?.missingCosts
                ? copy.kpis.missingCostsTag
                : undefined
          }
          coverageVariant={isViewer ? 'neutral' : 'warning'}
          onClick={isViewer ? undefined : () => onNavigate('/finance/profit-loss')}
        />

        <KpiCard
          label={copy.kpis.grossMargin}
          value={
            isViewer
              ? '—'
              : grossMargin?.current !== null && grossMargin?.current !== undefined && grossMargin.available
                ? `${formatDashboardNumber(grossMargin.current, locale, 1)}%`
                : copy.kpis.unavailable
          }
          basisLabel={copy.kpis.periodBasis}
          formulaTooltip={copy.kpis.grossMarginFormula}
          deltaPts={!isViewer ? grossMargin?.deltaPts : null}
          deltaUnit={copy.kpis.ptsUnit}
          comparisonLabel={compLabel}
          coverageBadge={
            isViewer
              ? copy.kpis.restrictedViewer
              : grossMargin?.missingCosts
                ? copy.kpis.missingCostsTag
                : undefined
          }
          coverageVariant={isViewer ? 'neutral' : 'warning'}
          onClick={isViewer ? undefined : () => onNavigate('/finance/profit-loss')}
        />

        <KpiCard
          label={copy.kpis.operatingProfit}
          value={
            isViewer
              ? '—'
              : opProfit?.current !== null && opProfit?.current !== undefined
                ? fmtMoney(opProfit.current)
                : copy.kpis.unavailable
          }
          unit={!isViewer && opProfit?.current !== null && opProfit?.current !== undefined ? cur : undefined}
          basisLabel={copy.kpis.periodBasis}
          formulaTooltip={copy.kpis.operatingProfitFormula}
          deltaPct={!isViewer ? opProfit?.deltaPct : null}
          comparisonLabel={compLabel}
          tone={
            !isViewer && opProfit?.current !== null && opProfit?.current !== undefined
              ? opProfit.current < 0
                ? 'danger'
                : 'success'
              : 'default'
          }
          coverageBadge={
            isViewer
              ? copy.kpis.restrictedViewer
              : opProfit?.missingCosts
                ? copy.kpis.missingCostsTag
                : undefined
          }
          coverageVariant={isViewer ? 'neutral' : 'warning'}
          onClick={isViewer ? undefined : () => onNavigate('/finance/profit-loss')}
        />

        <KpiCard
          label={copy.kpis.treasuryBalance}
          value={fmtMoney(data.cashFlow.currentTreasuryBalance)}
          unit={cur}
          basisLabel={copy.kpis.asOfNow}
          formulaTooltip={copy.kpis.treasuryFormula}
          tone={data.cashFlow.currentTreasuryBalance < 0 ? 'danger' : 'default'}
          coverageBadge={!data.cashFlow.openingBalanceConfigured ? copy.kpis.noOpeningBalanceTag : undefined}
          coverageVariant="warning"
          subtext={`${copy.secondary.netCashMovement}: ${data.cashFlow.netCashMovement.current >= 0 ? '+' : ''}${fmtMoney(data.cashFlow.netCashMovement.current)} ${cur}`}
          onClick={() => onNavigate('/finance/treasury')}
        />

        <KpiCard
          label={copy.kpis.receivables}
          value={fmtMoney(data.receivables.total)}
          unit={cur}
          basisLabel={copy.kpis.asOfNow}
          formulaTooltip={copy.kpis.receivablesFormula}
          tone={data.receivables.overdueOver30 > 0 ? 'warning' : 'default'}
          subtext={
            data.receivables.overdueOver30 > 0
              ? `${copy.sections.overdue30}: ${fmtMoney(data.receivables.overdueOver30)} ${cur}`
              : `${fmtInt(data.receivables.openInvoicesCount)} ${copy.sections.openInvoices}`
          }
          onClick={() => onNavigate('/finance/treasury?tab=receivables')}
        />

        <KpiCard
          label={copy.kpis.payables}
          value={fmtMoney(data.payables.total)}
          unit={cur}
          basisLabel={copy.kpis.asOfNow}
          formulaTooltip={copy.kpis.payablesFormula}
          tone={data.payables.overdueOver30 > 0 ? 'danger' : 'default'}
          subtext={
            data.payables.overdueOver30 > 0
              ? `${copy.sections.overdue30}: ${fmtMoney(data.payables.overdueOver30)} ${cur}`
              : `${fmtInt(data.payables.openInvoicesCount)} ${copy.sections.openInvoices}`
          }
          onClick={() => onNavigate('/finance/treasury?tab=payables')}
        />

        <KpiCard
          label={copy.kpis.inventoryAtCost}
          value={isViewer ? '—' : invCostVal !== undefined ? fmtMoney(invCostVal) : '—'}
          unit={!isViewer && invCostVal !== undefined ? cur : undefined}
          basisLabel={copy.kpis.asOfNow}
          formulaTooltip={copy.kpis.inventoryAtCostFormula}
          coverageBadge={isViewer ? copy.kpis.restrictedViewer : undefined}
          coverageVariant="neutral"
          subtext={`${fmtInt(data.inventoryAnalytics.skuCount)} ${copy.charts.series.skus} · ${fmtInt(data.inventoryAnalytics.unitsOnHand)} ${copy.charts.series.units}`}
          onClick={() => onNavigate('/inventory/items')}
        />
      </div>

      {/* Progressive Disclosure: Compact Secondary Operational Strip */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowSecondary(prev => !prev)}
            icon={showSecondary ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          >
            {showSecondary
              ? copy.ar
                ? 'إخفاء المؤشرات التشغيلية التفصيلية'
                : 'Hide secondary metrics'
              : copy.ar
                ? 'عرض المؤشرات التشغيلية التفصيلية (12 مؤشراً)'
                : 'Show secondary operational metrics (12)'}
          </Button>
        </div>

        {showSecondary && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: copy.secondary.grossSales,
                value: `${fmtMoney(data.executive.grossSales.current)} ${cur}`,
                href: '/sales/invoices',
              },
              {
                label: copy.secondary.customerReturns,
                value: `${fmtMoney(data.executive.customerReturns.current)} ${cur}`,
                sub: data.executive.returnRateByValuePct !== null ? `${data.executive.returnRateByValuePct}%` : undefined,
                href: '/sales/returns',
              },
              {
                label: copy.secondary.invoicesCount,
                value: fmtInt(data.salesActivity.invoicesCount.current),
                sub: `${fmtInt(data.executive.unitsSold.current)} ${copy.charts.series.units}`,
                href: '/sales/invoices',
              },
              {
                label: copy.secondary.aov,
                value:
                  data.executive.averageOrderValue.current !== null
                    ? `${fmtMoney(data.executive.averageOrderValue.current)} ${cur}`
                    : '—',
                href: '/sales/invoices',
              },
              {
                label: copy.secondary.purchases,
                value: `${fmtMoney(data.purchasesSummary.totalValue.current)} ${cur}`,
                sub: `${fmtInt(data.purchasesSummary.invoicesCount.current)} ${copy.cols.invoices}`,
                href: '/purchases/invoices',
              },
              {
                label: copy.secondary.operatingExpenses,
                value: `${fmtMoney(data.expenses.total)} ${cur}`,
                sub:
                  data.expenses.expenseToRevenuePct !== null
                    ? `${data.expenses.expenseToRevenuePct}% ${copy.ar ? 'من الإيراد' : 'of rev.'}`
                    : undefined,
                href: '/finance/expenses',
              },
              {
                label: copy.secondary.cashCollected,
                value: `${fmtMoney(data.cashFlow.cashIn.current)} ${cur}`,
                href: '/finance/treasury',
              },
              {
                label: copy.secondary.cashPaid,
                value: `${fmtMoney(data.cashFlow.cashOut.current)} ${cur}`,
                href: '/finance/treasury',
              },
              {
                label: copy.secondary.netCashMovement,
                value: `${data.cashFlow.netCashMovement.current >= 0 ? '+' : ''}${fmtMoney(data.cashFlow.netCashMovement.current)} ${cur}`,
                href: '/finance/treasury',
              },
              {
                label: copy.secondary.collectionRate,
                value:
                  data.receivables.collectionRatePct !== null
                    ? `${formatDashboardNumber(data.receivables.collectionRatePct, locale, 1)}%`
                    : '—',
                href: '/finance/treasury?tab=receivables',
              },
              {
                label: copy.secondary.lowOutSkus,
                value: `${fmtInt(data.inventoryAnalytics.lowStockCount)} / ${fmtInt(data.inventoryAnalytics.outOfStockCount)}`,
                href: '/inventory/items?status=low',
              },
              {
                label: copy.secondary.expiryRiskVal,
                value:
                  isViewer
                    ? `${fmtInt(data.inventoryAnalytics.expiredBatchCount + data.inventoryAnalytics.nearExpiryBatchCount)}`
                    : expiredNearValue !== null
                      ? `${fmtMoney(expiredNearValue)} ${cur}`
                      : '—',
                href: '/inventory/items?status=expiring',
              },
            ].map(item => (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.href)}
                className="flex cursor-pointer flex-col justify-between gap-1 rounded-lg border-2 border-border-dash-inner bg-surface-card p-3 text-start shadow-xs transition-colors duration-150 hover:border-border-dash-hover hover:bg-surface-muted/40"
              >
                <span className="truncate text-xs text-text-muted" title={item.label}>
                  {item.label}
                </span>
                <span className="text-sm font-semibold text-text-heading tabular-nums ltr-isolate">
                  {item.value}
                </span>
                {item.sub && <span className="text-xs text-text-muted ltr-isolate">{item.sub}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
