import React, { useMemo } from 'react';
import type { DashboardAnalyticsResponse } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { formatDashboardInteger, formatDashboardNumber } from '../../utils/dashboardNumberFormat';
import { Badge } from '../ui';
import { ChartCard } from './charts/ChartCard';
import { DashboardBarChart, type BarDatum, type BarSeriesDef } from './charts/DashboardBarChart';
import { DashboardHorizontalBarChart } from './charts/DashboardHorizontalBarChart';

export interface ExpensesAndActivitySectionProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  isViewer: boolean;
  onNavigate: (path: string) => void;
}

export const ExpensesAndActivitySection: React.FC<ExpensesAndActivitySectionProps> = ({
  data,
  locale,
  copy,
  isViewer,
  onNavigate,
}) => {
  const cur = data.currency;
  const fmt = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);
  const missingCosts = Boolean(data.profitability?.missingCosts);

  const periodData: BarDatum[] = useMemo(
    () =>
      data.periodSeries.map(pt => ({
        id: pt.bucket,
        label: pt.bucket.length === 10 ? pt.bucket.slice(5) : pt.bucket,
        tooltipTitle: pt.from === pt.to ? pt.from : `${pt.from} → ${pt.to}`,
        values: {
          netRevenue: pt.netRevenue,
          expenses: pt.expenses,
          operatingProfit: pt.operatingProfit,
        },
      })),
    [data.periodSeries]
  );

  const revExpSeries: BarSeriesDef[] = useMemo(() => {
    const list: BarSeriesDef[] = [
      { key: 'netRevenue', label: copy.charts.series.netRevenue, color: 'navy' },
      { key: 'expenses', label: copy.charts.series.expenses, color: 'warning' },
    ];
    if (!isViewer && !missingCosts) {
      list.push({ key: 'operatingProfit', label: copy.charts.series.operatingProfit, color: 'success' });
    }
    return list;
  }, [copy, isViewer, missingCosts]);

  const hasRevOrExp = data.periodSeries.some(p => p.netRevenue !== 0 || p.expenses !== 0);

  return (
    <div className="space-y-6">
      {/* Row 1: Revenue vs Expenses vs Operating Profit + Expenses by Category */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.revExpOpProfitTitle}
          subtitle={copy.charts.revExpOpProfitSub}
          badge={
            !isViewer && missingCosts
              ? copy.kpis.missingCostsTag
              : isViewer
                ? copy.kpis.restrictedViewer
                : undefined
          }
          badgeVariant={!isViewer && missingCosts ? 'warning' : 'neutral'}
          legend={revExpSeries}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/profit-loss')}
          empty={!hasRevOrExp}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={periodData}
            series={revExpSeries}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.revExpOpProfitTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.expensesByCatTitle}
          subtitle={copy.charts.expensesByCatSub}
          badge={
            data.expenses.uncategorizedCount > 0
              ? copy.ar
                ? `${fmtInt(data.expenses.uncategorizedCount)} غير مصنف`
                : `${fmtInt(data.expenses.uncategorizedCount)} uncategorized`
              : undefined
          }
          badgeVariant="warning"
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/expenses')}
          empty={data.expenses.byCategory.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.expenses.byCategory.slice(0, 8).map(c => ({
              id: c.key,
              label: copy.categoryLabel(c.label),
              value: c.amount,
              secondaryText: `${fmtInt(c.count)}`,
              color: c.key.startsWith('__') ? 'muted' : 'warning',
              onClick: () => onNavigate('/finance/expenses'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.expensesByCatTitle}
          />
        </ChartCard>
      </div>

      {/* Row 2: Recent Financial & Operational Activity */}
      <section className="overflow-hidden rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs">
        <div className="flex items-center justify-between gap-3 border-b-2 border-border-dash-divider px-5 py-4">
          <h3 className="text-base font-semibold text-text-heading">{copy.sections.recentActivityTitle}</h3>
          <button
            type="button"
            onClick={() => onNavigate('/finance/treasury')}
            className="min-h-9 cursor-pointer text-xs font-semibold text-text-body hover:text-text-heading"
          >
            {copy.charts.viewReport}
          </button>
        </div>

        {data.recentActivity.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.charts.emptyChart}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] text-start text-sm">
              <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                <tr>
                  <th className="px-4 py-2.5 text-start font-medium">{copy.cols.date}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{copy.cols.type}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{copy.cols.doc}</th>
                  <th className="px-3 py-2.5 text-start font-medium">{copy.cols.party}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{copy.cols.amount}</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-border-dash-divider">
                {data.recentActivity.map(row => {
                  const badgeTone =
                    row.kind === 'sale' || row.kind === 'voucher_in'
                      ? 'success'
                      : row.kind === 'expense' || row.kind === 'customer_return'
                        ? 'danger'
                        : 'neutral';
                  return (
                    <tr
                      key={row.id}
                      onClick={() => onNavigate(row.href)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 text-xs text-text-muted ltr-isolate">
                        {row.date ? row.date.slice(0, 10) : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={badgeTone}>{copy.activityKindLabel(row.kind)}</Badge>
                      </td>
                      <td className="px-3 py-3 font-medium text-text-heading ltr-isolate">
                        {row.docNumber}
                      </td>
                      <td className="px-3 py-3 text-text-body">
                        <span className="block max-w-48 truncate">{copy.partyLabel(row.partyName)}</span>
                      </td>
                      <td className="px-4 py-3 text-end font-semibold text-text-heading tabular-nums ltr-isolate">
                        {fmt(row.amount)} {cur}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
