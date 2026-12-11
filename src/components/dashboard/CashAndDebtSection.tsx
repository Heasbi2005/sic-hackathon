import React, { useMemo } from 'react';
import type { DashboardAnalyticsResponse, PartyBalanceRow } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { formatDashboardInteger, formatDashboardNumber } from '../../utils/dashboardNumberFormat';
import { Badge } from '../ui';
import { ChartCard } from './charts/ChartCard';
import { DashboardBarChart, type BarDatum } from './charts/DashboardBarChart';
import { DashboardHorizontalBarChart } from './charts/DashboardHorizontalBarChart';

export interface CashAndDebtSectionProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  onNavigate: (path: string) => void;
}

const PartyAgingTable: React.FC<{
  title: string;
  rows: PartyBalanceRow[];
  currency: string;
  locale: Locale;
  copy: DashboardCopy;
  emptyText: string;
  onRowClick: (row: PartyBalanceRow) => void;
  onViewAll: () => void;
}> = ({ title, rows, currency, locale, copy, emptyText, onRowClick, onViewAll }) => {
  const fmt = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);

  return (
    <section className="overflow-hidden rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b-2 border-border-dash-divider px-5 py-3.5">
        <h3 className="text-base font-semibold text-text-heading">{title}</h3>
        <button
          type="button"
          onClick={onViewAll}
          className="min-h-9 cursor-pointer text-xs font-semibold text-text-body hover:text-text-heading"
        >
          {copy.charts.viewReport}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-text-muted">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-start text-sm">
            <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
              <tr>
                <th className="px-4 py-2.5 text-start font-medium">{copy.cols.party}</th>
                <th className="px-3 py-2.5 text-end font-medium">{copy.cols.remaining}</th>
                <th className="px-3 py-2.5 text-end font-medium">0–30{copy.cols.daysUnit}</th>
                <th className="px-3 py-2.5 text-end font-medium">31–60{copy.cols.daysUnit}</th>
                <th className="px-3 py-2.5 text-end font-medium">61–90{copy.cols.daysUnit}</th>
                <th className="px-3 py-2.5 text-end font-medium">90+{copy.cols.daysUnit}</th>
                <th className="px-4 py-2.5 text-end font-medium">{copy.cols.oldest}</th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-border-dash-divider">
              {rows.map(row => (
                <tr
                  key={row.key}
                  onClick={() => onRowClick(row)}
                  className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                >
                  <td className="px-4 py-3 font-medium text-text-heading">
                    <span className="block max-w-52 truncate" title={row.partyName}>
                      {copy.partyLabel(row.partyName)}
                    </span>
                    <span className="text-xs text-text-muted">
                      {fmtInt(row.openInvoicesCount)} {copy.sections.openInvoices}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-end font-semibold text-text-heading tabular-nums ltr-isolate">
                    {fmt(row.remaining)} {currency}
                  </td>
                  <td className="px-3 py-3 text-end text-text-body tabular-nums ltr-isolate">
                    {fmt(row.bucket0to30)}
                  </td>
                  <td className="px-3 py-3 text-end text-warning-text tabular-nums ltr-isolate">
                    {row.bucket31to60 > 0 ? fmt(row.bucket31to60) : '—'}
                  </td>
                  <td className="px-3 py-3 text-end text-danger-text tabular-nums ltr-isolate">
                    {row.bucket61to90 > 0 ? fmt(row.bucket61to90) : '—'}
                  </td>
                  <td className="px-3 py-3 text-end font-semibold text-danger-text tabular-nums ltr-isolate">
                    {row.bucket90Plus > 0 ? fmt(row.bucket90Plus) : '—'}
                  </td>
                  <td className="px-4 py-3 text-end text-text-muted tabular-nums ltr-isolate">
                    {fmtInt(row.oldestInvoiceAgeDays)} {copy.cols.daysUnit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export const CashAndDebtSection: React.FC<CashAndDebtSectionProps> = ({
  data,
  locale,
  copy,
  onNavigate,
}) => {
  const cur = data.currency;
  const fmt = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);

  const periodData: BarDatum[] = useMemo(
    () =>
      data.periodSeries.map(pt => ({
        id: pt.bucket,
        label: pt.bucket.length === 10 ? pt.bucket.slice(5) : pt.bucket,
        tooltipTitle: pt.from === pt.to ? pt.from : `${pt.from} → ${pt.to}`,
        values: {
          cashIn: pt.cashIn,
          cashOut: pt.cashOut,
          netCashMovement: pt.netCashMovement,
        },
      })),
    [data.periodSeries]
  );

  const arApData: BarDatum[] = useMemo(
    () => [
      {
        id: 'ar',
        label: copy.charts.series.receivables,
        values: {
          current: data.receivables.current0to30,
          overdue: data.receivables.overdueOver30,
        },
      },
      {
        id: 'ap',
        label: copy.charts.series.payables,
        values: {
          current: data.payables.current0to30,
          overdue: data.payables.overdueOver30,
        },
      },
    ],
    [copy, data.receivables, data.payables]
  );

  const hasCashMovements = data.periodSeries.some(p => p.cashIn !== 0 || p.cashOut !== 0);
  const hasArOrAp = data.receivables.total > 0 || data.payables.total > 0;

  return (
    <div className="space-y-6">
      {/* Treasury Cash Bridge */}
      <section className="rounded-lg border-2 border-border-dash-section bg-surface-card p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b-2 border-border-dash-divider pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text-heading">{copy.sections.cashBridgeTitle}</h2>
            {!data.cashFlow.openingBalanceConfigured && (
              <Badge variant="warning">{copy.kpis.noOpeningBalanceTag}</Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/finance/treasury')}
            className="min-h-9 cursor-pointer text-xs font-semibold text-text-body hover:text-text-heading"
          >
            {copy.charts.viewReport}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: copy.sections.openingCash, value: data.cashFlow.periodOpeningCash, tone: 'text-text-heading' },
            { label: copy.secondary.cashCollected, value: data.cashFlow.cashIn.current, tone: 'text-success-text', prefix: '+' },
            { label: copy.secondary.cashPaid, value: data.cashFlow.cashOut.current, tone: 'text-danger-text', prefix: '−' },
            {
              label: copy.secondary.netCashMovement,
              value: data.cashFlow.netCashMovement.current,
              tone: data.cashFlow.netCashMovement.current >= 0 ? 'text-success-text' : 'text-danger-text',
              prefix: data.cashFlow.netCashMovement.current > 0 ? '+' : '',
            },
            { label: copy.sections.closingCashPeriod, value: data.cashFlow.periodClosingCash, tone: 'text-text-heading' },
            {
              label: copy.sections.currentCash,
              value: data.cashFlow.currentTreasuryBalance,
              tone: data.cashFlow.currentTreasuryBalance < 0 ? 'text-danger-text' : 'text-info-text',
            },
          ].map(card => (
            <div key={card.label} className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
              <div className="text-xs text-text-muted">{card.label}</div>
              <div className={`mt-1 text-base font-bold tabular-nums ltr-isolate ${card.tone}`}>
                {card.prefix || ''}
                {fmt(card.value)} <span className="text-xs font-normal text-text-muted">{cur}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Cash Flow Bar Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.cashInOutTitle}
          subtitle={copy.charts.cashInOutSub}
          legend={[
            { key: 'in', label: copy.charts.series.cashIn, color: 'success' },
            { key: 'out', label: copy.charts.series.cashOut, color: 'danger' },
          ]}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/treasury')}
          empty={!hasCashMovements}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={periodData}
            series={[
              { key: 'cashIn', label: copy.charts.series.cashIn, color: 'success' },
              { key: 'cashOut', label: copy.charts.series.cashOut, color: 'danger' },
            ]}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.cashInOutTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.netCashTitle}
          subtitle={copy.charts.netCashSub}
          legend={[
            { key: 'pos', label: copy.ar ? 'صافي تدفق موجب' : 'Net Inflow (+)', color: 'success' },
            { key: 'neg', label: copy.ar ? 'صافي تدفق سالب' : 'Net Outflow (−)', color: 'danger' },
          ]}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/treasury')}
          empty={!hasCashMovements}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={periodData}
            series={[{ key: 'netCashMovement', label: copy.charts.series.netCash, color: 'info' }]}
            locale={locale}
            unit={cur}
            mode="diverging"
            ariaLabel={copy.charts.netCashTitle}
          />
        </ChartCard>
      </div>

      {/* Receipts / Disbursements by Source & Payment Methods */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ChartCard
          title={copy.sections.receiptsBySource}
          empty={data.cashFlow.receiptsBySource.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.cashFlow.receiptsBySource.map(r => ({
              id: r.key,
              label: copy.cashSourceLabel(r.key),
              value: r.amount,
              secondaryText: `${fmtInt(r.count)}`,
              color: 'success',
              onClick: () => onNavigate('/finance/treasury'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.sections.receiptsBySource}
          />
        </ChartCard>

        <ChartCard
          title={copy.sections.paymentsBySource}
          empty={data.cashFlow.paymentsBySource.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.cashFlow.paymentsBySource.map(r => ({
              id: r.key,
              label: copy.cashSourceLabel(r.key),
              value: r.amount,
              secondaryText: `${fmtInt(r.count)}`,
              color: 'danger',
              onClick: () => onNavigate('/finance/treasury'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.sections.paymentsBySource}
          />
        </ChartCard>

        <ChartCard
          title={copy.sections.byPaymentMethod}
          empty={data.cashFlow.byPaymentMethod.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.cashFlow.byPaymentMethod.map(r => ({
              id: r.key,
              label: copy.paymentMethodLabel(r.key),
              value: r.amount,
              secondaryText: `${fmtInt(r.count)}`,
              color: 'navy',
              onClick: () => onNavigate('/finance/treasury'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.sections.byPaymentMethod}
          />
        </ChartCard>
      </div>

      {/* AR vs AP Snapshot + Separate Credits/Advances Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.arVsApTitle}
          subtitle={copy.charts.arVsApSub}
          badge={copy.kpis.asOfNow}
          legend={[
            { key: 'current', label: copy.sections.current0_30, color: 'navy' },
            { key: 'overdue', label: copy.sections.overdue30, color: 'danger' },
          ]}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/treasury?tab=receivables')}
          empty={!hasArOrAp}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardBarChart
            data={arApData}
            series={[
              { key: 'current', label: copy.sections.current0_30, color: 'navy' },
              { key: 'overdue', label: copy.sections.overdue30, color: 'danger' },
            ]}
            locale={locale}
            unit={cur}
            mode="stacked"
            ariaLabel={copy.charts.arVsApTitle}
          />
        </ChartCard>

        <section className="flex flex-col justify-between gap-4 rounded-lg border-2 border-border-dash-section bg-surface-card p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b-2 border-border-dash-divider pb-3">
            <h3 className="text-base font-semibold text-text-heading">
              {copy.ar ? 'ملخص الذمم والأرصدة المنفصلة' : 'Receivables, Payables & Credits Summary'}
            </h3>
            <Badge variant="neutral">{copy.kpis.asOfNow}</Badge>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3.5">
              <div className="text-xs text-text-muted">{copy.sections.receivablesPanel}</div>
              <div className="mt-1 text-lg font-bold text-text-heading tabular-nums ltr-isolate">
                {fmt(data.receivables.total)} {cur}
              </div>
              <div className="mt-1 text-xs text-text-muted">
                {copy.sections.overdue30}:{' '}
                <strong className="text-danger-text ltr-isolate">{fmt(data.receivables.overdueOver30)} {cur}</strong>
              </div>
              <div className="mt-0.5 text-xs text-text-muted">
                {copy.sections.customerCredits}:{' '}
                <span className="ltr-isolate">{fmt(data.receivables.customerCredits)} {cur}</span>
              </div>
            </div>

            <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3.5">
              <div className="text-xs text-text-muted">{copy.sections.payablesPanel}</div>
              <div className="mt-1 text-lg font-bold text-text-heading tabular-nums ltr-isolate">
                {fmt(data.payables.total)} {cur}
              </div>
              <div className="mt-1 text-xs text-text-muted">
                {copy.sections.overdue30}:{' '}
                <strong className="text-danger-text ltr-isolate">{fmt(data.payables.overdueOver30)} {cur}</strong>
              </div>
              <div className="mt-0.5 text-xs text-text-muted">
                {copy.sections.supplierAdvances}:{' '}
                <span className="ltr-isolate">{fmt(data.payables.supplierAdvances)} {cur}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-border-dash-divider pt-3 text-xs text-text-muted">
            <span>
              {copy.secondary.collectionRate}:{' '}
              <strong className="text-text-heading ltr-isolate">
                {data.receivables.collectionRatePct !== null
                  ? `${formatDashboardNumber(data.receivables.collectionRatePct, locale, 1)}%`
                  : '—'}
              </strong>
            </span>
            <span>
              {copy.sections.oldestAge}:{' '}
              <strong className="text-text-heading ltr-isolate">
                {fmtInt(Math.max(data.receivables.oldestInvoiceAgeDays, data.payables.oldestInvoiceAgeDays))}{' '}
                {copy.cols.daysUnit}
              </strong>
            </span>
          </div>
        </section>
      </div>

      {/* Receivables Aging & Payables Aging Bar Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.receivablesAgingTitle}
          subtitle={copy.charts.receivablesAgingSub}
          badge={copy.kpis.asOfNow}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/treasury?tab=receivables')}
          empty={data.receivables.aging.every(b => b.amount === 0)}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.receivables.aging.map(b => ({
              id: b.key,
              label: copy.agingBucketLabel(b.key),
              value: b.amount,
              secondaryText: `${fmtInt(b.count)} ${copy.cols.invoices}`,
              color: b.key === '0_30' ? 'navy' : b.key === '31_60' ? 'warning' : 'danger',
              onClick: () => onNavigate('/finance/treasury?tab=receivables'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.receivablesAgingTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.payablesAgingTitle}
          subtitle={copy.charts.payablesAgingSub}
          badge={copy.kpis.asOfNow}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/finance/treasury?tab=payables')}
          empty={data.payables.aging.every(b => b.amount === 0)}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={data.payables.aging.map(b => ({
              id: b.key,
              label: copy.agingBucketLabel(b.key),
              value: b.amount,
              secondaryText: `${fmtInt(b.count)} ${copy.cols.invoices}`,
              color: b.key === '0_30' ? 'info' : b.key === '31_60' ? 'warning' : 'danger',
              onClick: () => onNavigate('/finance/treasury?tab=payables'),
            }))}
            locale={locale}
            unit={cur}
            ariaLabel={copy.charts.payablesAgingTitle}
          />
        </ChartCard>
      </div>

      {/* Top Debtors & Top Suppliers Aging Tables */}
      <div className="grid grid-cols-1 gap-6">
        <PartyAgingTable
          title={copy.sections.topDebtors}
          rows={data.receivables.topDebtors}
          currency={cur}
          locale={locale}
          copy={copy}
          emptyText={copy.ar ? 'لا توجد مستحقات مفتوحة لدى العملاء حالياً.' : 'No open customer receivables.'}
          onRowClick={row => onNavigate(`/customers?q=${encodeURIComponent(row.partyName)}`)}
          onViewAll={() => onNavigate('/finance/treasury?tab=receivables')}
        />

        <PartyAgingTable
          title={copy.sections.topSuppliers}
          rows={data.payables.topSuppliers}
          currency={cur}
          locale={locale}
          copy={copy}
          emptyText={copy.ar ? 'لا توجد التزامات مفتوحة للموردين حالياً.' : 'No open supplier payables.'}
          onRowClick={row => onNavigate(`/suppliers?q=${encodeURIComponent(row.partyName)}`)}
          onViewAll={() => onNavigate('/finance/treasury?tab=payables')}
        />
      </div>
    </div>
  );
};
