import type { DashboardAnalyticsResponse } from '../../server/analytics/types';
import type { DashboardCopy } from '../i18n/dashboardCopy';

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildDashboardSummaryCsv(
  data: DashboardAnalyticsResponse,
  copy: DashboardCopy,
  isViewer: boolean
): string {
  const rows: Array<Array<string | number | null | undefined>> = [
    [copy.header.title, `${data.range.from} -> ${data.range.to}`, data.currency, data.timeZone],
    [],
    [copy.kpis.sectionTitle, copy.cols.amount, copy.header.periodLabel],
    [copy.kpis.netRevenue, data.executive.netRevenue.current, `${data.range.from}..${data.range.to}`],
    [copy.secondary.grossSales, data.executive.grossSales.current, `${data.range.from}..${data.range.to}`],
    [copy.secondary.customerReturns, data.executive.customerReturns.current, `${data.range.from}..${data.range.to}`],
    [copy.secondary.operatingExpenses, data.expenses.total, `${data.range.from}..${data.range.to}`],
    [copy.kpis.treasuryBalance, data.cashFlow.currentTreasuryBalance, copy.kpis.asOfNow],
    [copy.secondary.cashCollected, data.cashFlow.cashIn.current, `${data.range.from}..${data.range.to}`],
    [copy.secondary.cashPaid, data.cashFlow.cashOut.current, `${data.range.from}..${data.range.to}`],
    [copy.secondary.netCashMovement, data.cashFlow.netCashMovement.current, `${data.range.from}..${data.range.to}`],
    [copy.kpis.receivables, data.receivables.total, copy.kpis.asOfNow],
    [copy.kpis.payables, data.payables.total, copy.kpis.asOfNow],
  ];

  if (!isViewer) {
    rows.push(
      [copy.kpis.grossProfit, data.executive.grossProfit?.current ?? copy.kpis.unavailable, `${data.range.from}..${data.range.to}`],
      [copy.kpis.grossMargin, data.executive.grossMarginPct?.current ?? copy.kpis.unavailable, '%'],
      [copy.kpis.operatingProfit, data.executive.operatingProfit?.current ?? copy.kpis.unavailable, `${data.range.from}..${data.range.to}`],
      [copy.kpis.inventoryAtCost, data.inventoryAnalytics.valueAtCost ?? '', copy.kpis.asOfNow]
    );
  }

  rows.push(
    [],
    [
      copy.cols.date,
      copy.charts.series.netRevenue,
      copy.charts.series.purchases,
      copy.charts.series.expenses,
      copy.charts.series.cashIn,
      copy.charts.series.cashOut,
      copy.charts.series.netCash,
      ...(!isViewer ? [copy.charts.series.cogs, copy.charts.series.grossProfit, copy.charts.series.operatingProfit] : []),
    ]
  );

  for (const pt of data.periodSeries) {
    rows.push([
      pt.bucket,
      pt.netRevenue,
      pt.purchases,
      pt.expenses,
      pt.cashIn,
      pt.cashOut,
      pt.netCashMovement,
      ...(!isViewer ? [pt.cogs ?? '', pt.grossProfit ?? '', pt.operatingProfit ?? ''] : []),
    ]);
  }

  // UTF-8 BOM ensures Excel opens Arabic cleanly
  return '\uFEFF' + rows.map(r => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadDashboardSummaryCsv(
  data: DashboardAnalyticsResponse,
  copy: DashboardCopy,
  isViewer: boolean
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const csv = buildDashboardSummaryCsv(data, copy, isViewer);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `owner-dashboard-${data.range.from}-to-${data.range.to}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
