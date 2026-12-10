import React, { useMemo } from 'react';
import type { DashboardAnalyticsResponse } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { ChartCard } from './charts/ChartCard';
import { DashboardBarChart, type BarDatum, type BarSeriesDef } from './charts/DashboardBarChart';

export interface ProfitabilityAndOverviewSectionProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  isViewer: boolean;
  onNavigate: (path: string) => void;
}

function shortBucketLabel(bucket: string): string {
  // YYYY-MM-DD -> MM-DD; YYYY-MM -> YYYY-MM
  return bucket.length === 10 ? bucket.slice(5) : bucket;
}

export const ProfitabilityAndOverviewSection: React.FC<ProfitabilityAndOverviewSectionProps> = ({
  data,
  locale,
  copy,
  isViewer,
  onNavigate,
}) => {
  const cur = data.currency;
  const missingCosts = Boolean(data.profitability?.missingCosts);

  const periodData: BarDatum[] = useMemo(
    () =>
      data.periodSeries.map(pt => ({
        id: pt.bucket,
        label: shortBucketLabel(pt.bucket),
        tooltipTitle: pt.from === pt.to ? pt.from : `${pt.from} → ${pt.to}`,
        values: {
          netRevenue: pt.netRevenue,
          cogs: pt.cogs,
          grossProfit: pt.grossProfit,
          expenses: pt.expenses,
          operatingProfit: pt.operatingProfit,
          cashIn: pt.cashIn,
          cashOut: pt.cashOut,
          netCashMovement: pt.netCashMovement,
        },
      })),
    [data.periodSeries]
  );

  const monthlyData: BarDatum[] = useMemo(
    () =>
      data.monthlyOverview.map(m => ({
        id: m.month,
        label: m.month,
        tooltipTitle: m.month,
        values: {
          netRevenue: m.netRevenue,
          expenses: m.expenses,
          grossProfit: m.grossProfit,
          netCashMovement: m.netCashMovement,
        },
      })),
    [data.monthlyOverview]
  );

  const hasPeriodRevenue = data.periodSeries.some(p => p.netRevenue !== 0 || (p.cogs ?? 0) !== 0);
  const hasPeriodCash = data.periodSeries.some(p => p.cashIn !== 0 || p.cashOut !== 0);
  const hasMonthlyData = data.monthlyOverview.some(
    m => m.netRevenue !== 0 || m.expenses !== 0 || m.netCashMovement !== 0
  );

  const revCogsSeries: BarSeriesDef[] = useMemo(() => {
    const list: BarSeriesDef[] = [
      { key: 'netRevenue', label: copy.charts.series.netRevenue, color: 'navy' },
    ];
    if (!isViewer && !missingCosts) {
      list.push(
        { key: 'cogs', label: copy.charts.series.cogs, color: 'warning' },
        { key: 'grossProfit', label: copy.charts.series.grossProfit, color: 'success' }
      );
    }
    return list;
  }, [copy, isViewer, missingCosts]);

  const cashInOutSeries: BarSeriesDef[] = useMemo(
    () => [
      { key: 'cashIn', label: copy.charts.series.cashIn, color: 'success' },
      { key: 'cashOut', label: copy.charts.series.cashOut, color: 'danger' },
    ],
    [copy]
  );

  const netCashSeries: BarSeriesDef[] = useMemo(
    () => [{ key: 'netCashMovement', label: copy.charts.series.netCash, color: 'info' }],
    [copy]
  );

  const monthlySeries: BarSeriesDef[] = useMemo(() => {
    const list: BarSeriesDef[] = [
      { key: 'netRevenue', label: copy.charts.series.netRevenue, color: 'navy' },
      { key: 'expenses', label: copy.charts.series.expenses, color: 'warning' },
    ];
    if (!isViewer && data.monthlyOverview.some(m => m.grossProfit !== null && m.grossProfit !== undefined)) {
      list.push({ key: 'grossProfit', label: copy.charts.series.grossProfit, color: 'success' });
    }
    list.push({ key: 'netCashMovement', label: copy.charts.series.netCash, color: 'info' });
    return list;
  }, [copy, isViewer, data.monthlyOverview]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <ChartCard
        sectionId="chart-rev-cogs-profit"
        title={copy.charts.revCogsProfitTitle}
        subtitle={copy.charts.revCogsProfitSub}
        badge={
          !isViewer && missingCosts
            ? copy.kpis.missingCostsTag
            : isViewer
              ? copy.kpis.restrictedViewer
              : undefined
        }
        badgeVariant={!isViewer && missingCosts ? 'warning' : 'neutral'}
        legend={revCogsSeries}
        actionLabel={copy.charts.viewReport}
        onAction={() => onNavigate(isViewer ? '/sales/invoices' : '/finance/profit-loss')}
        empty={!hasPeriodRevenue}
        emptyMessage={copy.charts.emptyChart}
      >
        <DashboardBarChart
          data={periodData}
          series={revCogsSeries}
          locale={locale}
          unit={cur}
          ariaLabel={copy.charts.revCogsProfitTitle}
        />
      </ChartCard>

      <ChartCard
        sectionId="chart-cash-in-out"
        title={copy.charts.cashInOutTitle}
        subtitle={copy.charts.cashInOutSub}
        legend={cashInOutSeries}
        actionLabel={copy.charts.viewReport}
        onAction={() => onNavigate('/finance/treasury')}
        empty={!hasPeriodCash}
        emptyMessage={copy.charts.emptyChart}
      >
        <DashboardBarChart
          data={periodData}
          series={cashInOutSeries}
          locale={locale}
          unit={cur}
          ariaLabel={copy.charts.cashInOutTitle}
        />
      </ChartCard>

      <ChartCard
        sectionId="chart-net-cash"
        title={copy.charts.netCashTitle}
        subtitle={copy.charts.netCashSub}
        legend={[
          { key: 'pos', label: copy.ar ? 'صافي تدفق موجب' : 'Net Inflow (+)', color: 'success' },
          { key: 'neg', label: copy.ar ? 'صافي تدفق سالب' : 'Net Outflow (−)', color: 'danger' },
        ]}
        actionLabel={copy.charts.viewReport}
        onAction={() => onNavigate('/finance/treasury')}
        empty={!hasPeriodCash}
        emptyMessage={copy.charts.emptyChart}
      >
        <DashboardBarChart
          data={periodData}
          series={netCashSeries}
          locale={locale}
          unit={cur}
          mode="diverging"
          ariaLabel={copy.charts.netCashTitle}
        />
      </ChartCard>

      <ChartCard
        sectionId="chart-monthly-overview"
        title={copy.charts.monthlyOverviewTitle}
        subtitle={copy.charts.monthlyOverviewSub}
        legend={monthlySeries}
        actionLabel={copy.charts.viewReport}
        onAction={() => onNavigate('/finance/profit-loss')}
        empty={!hasMonthlyData}
        emptyMessage={copy.charts.emptyChart}
      >
        <DashboardBarChart
          data={monthlyData}
          series={monthlySeries}
          locale={locale}
          unit={cur}
          ariaLabel={copy.charts.monthlyOverviewTitle}
        />
      </ChartCard>
    </div>
  );
};
