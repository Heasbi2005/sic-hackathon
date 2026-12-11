import React, { useMemo } from 'react';
import type { DashboardAnalyticsResponse } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { formatDashboardInteger, formatDashboardNumber } from '../../utils/dashboardNumberFormat';
import { Badge } from '../ui';
import { ChartCard } from './charts/ChartCard';
import { DashboardBarChart, type BarDatum } from './charts/DashboardBarChart';
import { DashboardHorizontalBarChart } from './charts/DashboardHorizontalBarChart';

export interface CommercialPerformanceSectionProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  isViewer: boolean;
  onNavigate: (path: string) => void;
}

export const CommercialPerformanceSection: React.FC<CommercialPerformanceSectionProps> = ({
  data,
  locale,
  copy,
  isViewer,
  onNavigate,
}) => {
  const cur = data.currency;
  const fmt = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);

  const salesVsPurchasesData: BarDatum[] = useMemo(
    () =>
      data.periodSeries.map(pt => ({
        id: pt.bucket,
        label: pt.bucket.length === 10 ? pt.bucket.slice(5) : pt.bucket,
        tooltipTitle: pt.from === pt.to ? pt.from : `${pt.from} → ${pt.to}`,
        values: {
          netRevenue: pt.netRevenue,
          purchases: pt.purchases,
        },
      })),
    [data.periodSeries]
  );

  const statusLabels: Record<string, string> = copy.ar
    ? { paid: 'مسدد', partial: 'جزئي', credit: 'آجل', overpaid: 'دفع زائد' }
    : { paid: 'Paid', partial: 'Partial', credit: 'Credit', overpaid: 'Overpaid' };

  const paymentStatusData: BarDatum[] = useMemo(
    () =>
      data.salesByPaymentStatus.map(row => ({
        id: row.status,
        label: `${statusLabels[row.status] || row.status} (${row.count})`,
        tooltipTitle: `${statusLabels[row.status] || row.status} · ${row.count} ${copy.cols.invoices}`,
        values: {
          collected: row.collected,
          outstanding: row.outstanding,
        },
      })),
    [data.salesByPaymentStatus, statusLabels, copy.cols.invoices]
  );

  const hasSalesOrPurchases = data.periodSeries.some(p => p.netRevenue !== 0 || p.purchases !== 0);
  const hasPaymentStatus = data.salesByPaymentStatus.some(r => r.count > 0);
  const profitCategories = useMemo(
    () =>
      data.salesByCategory.filter(
        c => !c.missingCosts && c.grossProfit !== null && c.grossProfit !== undefined
      ),
    [data.salesByCategory]
  );
  const topProductsProfit = data.productPerformance.byGrossProfit || [];

  return (
    <div className="space-y-6">
      {/* Row 1: Sales vs Purchases + Sales by Payment Status */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.salesVsPurchasesTitle}
          subtitle={copy.charts.salesVsPurchasesSub}
          legend={[
            { key: 'sales', label: copy.charts.series.netRevenue, color: 'navy' },
            { key: 'purchases', label: copy.charts.series.purchases, color: 'info' },
          ]}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/purchases/invoices')}
          empty={!hasSalesOrPurchases}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={salesVsPurchasesData}
            series={[
              { key: 'netRevenue', label: copy.charts.series.netRevenue, color: 'navy' },
              { key: 'purchases', label: copy.charts.series.purchases, color: 'info' },
            ]}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.salesVsPurchasesTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.paymentStatusTitle}
          subtitle={copy.charts.paymentStatusSub}
          legend={[
            { key: 'collected', label: copy.charts.series.collected, color: 'success' },
            { key: 'outstanding', label: copy.charts.series.outstanding, color: 'warning' },
          ]}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/reports?report=sales-by-payment-status')}
          empty={!hasPaymentStatus}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={paymentStatusData}
            series={[
              { key: 'collected', label: copy.charts.series.collected, color: 'success' },
              { key: 'outstanding', label: copy.charts.series.outstanding, color: 'warning' },
            ]}
            locale={locale}
            unit={cur}
            mode="stacked"
            ariaLabel={copy.charts.paymentStatusTitle}
            onBarClick={d => onNavigate(`/sales/invoices?status=${encodeURIComponent(d.id)}`)}
          />
        </ChartCard>
      </div>

      {/* Row 2: Sales by Category + Gross Profit by Category */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.salesByCategoryTitle}
          subtitle={copy.charts.salesByCategorySub}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/reports?report=sales-by-item')}
          empty={data.salesByCategory.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.salesByCategory.slice(0, 8).map(c => ({
              id: c.category,
              label: copy.categoryLabel(c.category),
              value: c.netRevenue,
              secondaryText: `${fmtInt(c.unitsSold)} ${copy.charts.series.units}`,
              color: 'navy',
              onClick: () => onNavigate('/finance/reports?report=sales-by-item'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.salesByCategoryTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.profitByCategoryTitle}
          subtitle={copy.charts.profitByCategorySub}
          badge={
            isViewer
              ? copy.kpis.restrictedViewer
              : data.salesByCategory.some(c => c.missingCosts)
                ? copy.kpis.missingCostsTag
                : undefined
          }
          badgeVariant={isViewer ? 'neutral' : 'warning'}
          actionLabel={isViewer ? undefined : copy.charts.viewReport}
          onAction={isViewer ? undefined : () => onNavigate('/finance/profit-loss')}
          empty={isViewer || profitCategories.length === 0}
          emptyMessage={
            isViewer
              ? copy.kpis.restrictedViewer
              : data.salesByCategory.some(c => c.missingCosts)
                ? copy.kpis.missingCostsTag
                : copy.charts.emptyChart
          }
        >
          <DashboardHorizontalBarChart
            items={[...profitCategories]
              .sort((a, b) => (b.grossProfit ?? 0) - (a.grossProfit ?? 0))
              .slice(0, 8)
              .map(c => ({
                id: c.category,
                label: copy.categoryLabel(c.category),
                value: c.grossProfit ?? 0,
                secondaryText:
                  c.marginPct !== null && c.marginPct !== undefined
                    ? `${formatDashboardNumber(c.marginPct, locale, 1)}%`
                    : undefined,
                color: 'success',
                onClick: () => onNavigate('/finance/profit-loss'),
              }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.profitByCategoryTitle}
          />
        </ChartCard>
      </div>

      {/* Row 3: Top Products by Revenue, Gross Profit & Units Sold */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ChartCard
          title={copy.charts.topProductsRevTitle}
          subtitle={copy.charts.topProductsRevSub}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/reports?report=sales-by-item')}
          empty={data.productPerformance.byRevenue.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.productPerformance.byRevenue.slice(0, 7).map(p => ({
              id: p.productId,
              label: p.productName,
              value: p.netRevenue,
              secondaryText: `${fmtInt(p.netQuantitySold)} ${copy.charts.series.units}`,
              color: 'navy',
              onClick: () => onNavigate(`/inventory/items/${encodeURIComponent(p.productId)}`),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.topProductsRevTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.topProductsProfitTitle}
          subtitle={copy.charts.topProductsProfitSub}
          badge={isViewer ? copy.kpis.restrictedViewer : undefined}
          actionLabel={isViewer ? undefined : copy.charts.viewReport}
          onAction={isViewer ? undefined : () => onNavigate('/finance/reports?report=sales-by-item')}
          empty={isViewer || topProductsProfit.length === 0}
          emptyMessage={isViewer ? copy.kpis.restrictedViewer : copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={topProductsProfit.slice(0, 7).map(p => ({
              id: p.productId,
              label: p.productName,
              value: p.grossProfit ?? 0,
              secondaryText:
                p.marginPct !== null && p.marginPct !== undefined
                  ? `${formatDashboardNumber(p.marginPct, locale, 1)}%`
                  : undefined,
              color: 'success',
              onClick: () => onNavigate(`/inventory/items/${encodeURIComponent(p.productId)}`),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.topProductsProfitTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.topProductsUnitsTitle}
          subtitle={copy.charts.topProductsUnitsSub}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/reports?report=sales-by-item')}
          empty={data.productPerformance.byUnits.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.productPerformance.byUnits.slice(0, 7).map(p => ({
              id: p.productId,
              label: p.productName,
              value: p.netQuantitySold,
              secondaryText: `${fmt(p.netRevenue)} ${cur}`,
              color: 'info',
              onClick: () => onNavigate(`/inventory/items/${encodeURIComponent(p.productId)}`),
            }))}
            locale={locale}
            unit={copy.charts.series.units}
            ariaLabel={copy.charts.topProductsUnitsTitle}
          />
        </ChartCard>
      </div>

      {/* Row 4: Customer Concentration & Repeat Mix */}
      <section className="overflow-hidden rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border-dash-divider px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-semibold text-text-heading">{copy.sections.customerMixTitle}</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="neutral">
                {copy.sections.activeCustomers}: <span className="ltr-isolate">{fmtInt(data.customerAnalytics.activeCustomersCount)}</span>
              </Badge>
              <Badge variant="info">
                {copy.sections.newCustomers}: <span className="ltr-isolate">{fmtInt(data.customerAnalytics.newCustomersCount)}</span>
              </Badge>
              <Badge variant="success">
                {copy.sections.repeatCustomers}: <span className="ltr-isolate">{fmtInt(data.customerAnalytics.repeatCustomersCount)}</span>
              </Badge>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/finance/reports?report=sales-by-customer')}
            className="min-h-9 cursor-pointer text-xs font-semibold text-text-body hover:text-text-heading"
          >
            {copy.charts.viewReport}
          </button>
        </div>

        {data.customerAnalytics.topCustomers.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.charts.emptyChart}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-start text-sm">
              <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                <tr>
                  <th className="px-5 py-2.5 text-start font-medium">{copy.cols.party}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{copy.cols.invoices}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{copy.cols.revenue}</th>
                  <th className="px-5 py-2.5 text-end font-medium">{copy.cols.share}</th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-border-dash-divider">
                {data.customerAnalytics.topCustomers.map(c => (
                  <tr
                    key={c.key}
                    onClick={() => onNavigate(`/customers?q=${encodeURIComponent(c.partyName)}`)}
                    className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                  >
                    <td className="px-5 py-3 font-medium text-text-heading">
                      <div className="flex items-center gap-2">
                        <span className="truncate">{copy.partyLabel(c.partyName)}</span>
                        <Badge variant={c.isRepeat ? 'success' : 'info'}>
                          {c.isRepeat ? copy.sections.repeatCustomers : copy.sections.newCustomers}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-end text-text-body tabular-nums ltr-isolate">
                      {fmtInt(c.invoiceCount)}
                    </td>
                    <td className="px-3 py-3 text-end font-semibold text-text-heading tabular-nums ltr-isolate">
                      {fmt(c.netRevenue)} {cur}
                    </td>
                    <td className="px-5 py-3 text-end text-text-muted tabular-nums ltr-isolate">
                      {formatDashboardNumber(c.sharePct, locale, 1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
