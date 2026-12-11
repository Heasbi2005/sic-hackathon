import React, { useState } from 'react';
import type { DashboardAnalyticsResponse } from '../../../server/analytics/types';
import type { Locale } from '../../i18n/dictionary';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { formatDashboardInteger, formatDashboardNumber } from '../../utils/dashboardNumberFormat';
import { Badge } from '../ui';
import { ChartCard } from './charts/ChartCard';
import { DashboardHorizontalBarChart } from './charts/DashboardHorizontalBarChart';

type InventoryTableTab = 'highest' | 'slow' | 'expiry' | 'reorder' | 'issues' | 'lowMargin';

export interface InventoryCapitalSectionProps {
  data: DashboardAnalyticsResponse;
  locale: Locale;
  copy: DashboardCopy;
  isViewer: boolean;
  onNavigate: (path: string) => void;
}

export const InventoryCapitalSection: React.FC<InventoryCapitalSectionProps> = ({
  data,
  locale,
  copy,
  isViewer,
  onNavigate,
}) => {
  const [tableTab, setTableTab] = useState<InventoryTableTab>('highest');
  const inv = data.inventoryAnalytics;
  const cur = data.currency;
  const fmt = (v: number) => formatDashboardNumber(v, locale, 0);
  const fmtInt = (v: number) => formatDashboardInteger(v, locale);

  const tabs: Array<{ id: InventoryTableTab; label: string; count: number; hidden?: boolean }> = [
    { id: 'highest', label: copy.sections.inventoryTables.highestValue, count: inv.highestValueItems.length },
    { id: 'slow', label: copy.sections.inventoryTables.slowMoving, count: inv.slowMovingItems.length },
    { id: 'expiry', label: copy.sections.inventoryTables.nearExpiry, count: inv.nearExpiryItems.length },
    { id: 'reorder', label: copy.sections.inventoryTables.reorder, count: data.reorderItems.length },
    { id: 'issues', label: copy.sections.inventoryTables.issues, count: inv.dataQualityIssues.length },
    {
      id: 'lowMargin',
      label: copy.sections.inventoryTables.lowMargin,
      count: inv.lowMarginHighSales.length,
      hidden: isViewer,
    },
  ];

  const healthColor = (key: (typeof inv.healthBreakdown)[number]['key']) => {
    if (key === 'healthy') return 'success' as const;
    if (key === 'low_stock') return 'warning' as const;
    if (key === 'out_of_stock') return 'danger' as const;
    if (key === 'damaged_quarantine') return 'brand' as const;
    return 'info' as const;
  };

  return (
    <div className="space-y-6">
      {/* Inventory Valuation & Working Capital Snapshot Cards */}
      <section className="rounded-lg border-2 border-border-dash-section bg-surface-card p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b-2 border-border-dash-divider pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text-heading">{copy.sections.inventoryValTitle}</h2>
            <Badge variant="neutral">{copy.kpis.asOfNow}</Badge>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/finance/reports?report=inventory-valuation')}
            className="min-h-9 cursor-pointer text-xs font-semibold text-text-body hover:text-text-heading"
          >
            {copy.charts.viewReport}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
            <div className="text-xs text-text-muted">{copy.kpis.inventoryAtCost}</div>
            <div className="mt-1 text-base font-bold text-text-heading tabular-nums ltr-isolate">
              {isViewer ? '—' : inv.valueAtCost !== undefined ? `${fmt(inv.valueAtCost)} ${cur}` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              {fmtInt(inv.skuCount)} {copy.charts.series.skus} · {fmtInt(inv.unitsOnHand)} {copy.charts.series.units}
            </div>
          </div>

          <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
            <div className="text-xs text-text-muted">{copy.sections.potentialRetail}</div>
            <div className="mt-1 text-base font-bold text-text-heading tabular-nums ltr-isolate">
              {isViewer ? '—' : inv.potentialRetailValue !== undefined ? `${fmt(inv.potentialRetailValue)} ${cur}` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              {copy.sections.unrealizedMargin}:{' '}
              <span className="ltr-isolate">
                {!isViewer && inv.potentialGrossProfit !== null && inv.potentialGrossProfit !== undefined
                  ? `${fmt(inv.potentialGrossProfit)} ${cur}`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
            <div className="text-xs text-text-muted">{copy.sections.damagedValue}</div>
            <div className="mt-1 text-base font-bold text-warning-text tabular-nums ltr-isolate">
              {isViewer ? `${fmtInt(inv.damagedUnits + inv.quarantinedUnits)} ${copy.charts.series.units}` : inv.damagedValueAtCost !== undefined ? `${fmt(inv.damagedValueAtCost)} ${cur}` : '—'}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              {fmtInt(inv.damagedUnits + inv.quarantinedUnits)} {copy.charts.series.units}
            </div>
          </div>

          <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
            <div className="text-xs text-text-muted">{copy.sections.expiredValue}</div>
            <div className="mt-1 text-base font-bold text-danger-text tabular-nums ltr-isolate">
              {isViewer
                ? `${fmtInt(inv.expiredBatchCount)} / ${fmtInt(inv.nearExpiryBatchCount)}`
                : inv.expiredValueAtCost !== undefined
                  ? `${fmt(inv.expiredValueAtCost)} ${cur}`
                  : '—'}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              {copy.sections.nearExpiryValue}:{' '}
              <span className="ltr-isolate">
                {!isViewer && inv.nearExpiryValueAtCost !== undefined ? `${fmt(inv.nearExpiryValueAtCost)} ${cur}` : fmtInt(inv.nearExpiryBatchCount)}
              </span>
            </div>
          </div>

          <div className="rounded-md border-2 border-border-dash-inner bg-surface-page p-3">
            <div className="text-xs text-text-muted">{copy.sections.stockTurnover}</div>
            <div className="mt-1 text-base font-bold text-info-text tabular-nums ltr-isolate">
              {!isViewer && inv.stockTurnoverAnnualized !== null && inv.stockTurnoverAnnualized !== undefined
                ? `${formatDashboardNumber(inv.stockTurnoverAnnualized, locale, 1)}×`
                : '—'}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              {copy.sections.daysOfInventory}:{' '}
              <span className="ltr-isolate">
                {!isViewer && inv.daysOfInventory !== null && inv.daysOfInventory !== undefined
                  ? `${fmtInt(inv.daysOfInventory)} ${copy.cols.daysUnit}`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Inventory Value by Category + Inventory Health Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ChartCard
          title={copy.charts.inventoryByCatTitle}
          subtitle={copy.charts.inventoryByCatSub}
          badge={copy.kpis.asOfNow}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/inventory/items')}
          empty={inv.byCategory.length === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={inv.byCategory.slice(0, 8).map(c => ({
              id: c.category,
              label: copy.categoryLabel(c.category),
              value: !isViewer && c.valueAtCost !== undefined ? c.valueAtCost : c.unitsOnHand,
              secondaryText: `${fmtInt(c.skuCount)} ${copy.charts.series.skus} · ${fmtInt(c.unitsOnHand)} ${copy.charts.series.units}`,
              color: 'navy',
              onClick: () => onNavigate('/inventory/items'),
            }))}
            locale={locale}
            unit={!isViewer ? cur : copy.charts.series.units}
            ariaLabel={copy.charts.inventoryByCatTitle}
          />
        </ChartCard>

        <ChartCard
          title={copy.charts.inventoryHealthTitle}
          subtitle={copy.charts.inventoryHealthSub}
          badge={copy.kpis.asOfNow}
          actionLabel={copy.charts.viewReport}
          onAction={() => onNavigate('/inventory/items')}
          empty={inv.skuCount === 0}
          emptyMessage={copy.charts.emptyChart}
        >
          <DashboardHorizontalBarChart
            items={inv.healthBreakdown.map(b => ({
              id: b.key,
              label: copy.healthBucketLabel(b.key),
              value: b.skuCount,
              formattedValue: `${fmtInt(b.skuCount)} ${copy.charts.series.skus}`,
              secondaryText:
                !isViewer && b.valueAtCost !== undefined && b.valueAtCost > 0
                  ? `${fmt(b.valueAtCost)} ${cur}`
                  : `${fmtInt(b.units)} ${copy.charts.series.units}`,
              color: healthColor(b.key),
              onClick: () => {
                const statusMap: Record<string, string> = {
                  healthy: '/inventory/items?status=available',
                  low_stock: '/inventory/items?status=low',
                  out_of_stock: '/inventory/items?status=out',
                  damaged_quarantine: '/inventory/items?status=damaged',
                  expired_near_expiry: '/inventory/items?status=expiring',
                };
                onNavigate(statusMap[b.key] || '/inventory/items');
              },
            }))}
            locale={locale}
            ariaLabel={copy.charts.inventoryHealthTitle}
          />
        </ChartCard>
      </div>

      {/* Actionable Inventory Tables (Progressive Disclosure via Sub-tabs) */}
      <section className="overflow-hidden rounded-lg border-2 border-border-dash-section bg-surface-card shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5 border-b-2 border-border-dash-divider px-4 py-3" role="tablist">
          {tabs
            .filter(t => !t.hidden)
            .map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={tableTab === tab.id}
                onClick={() => setTableTab(tab.id)}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                  tableTab === tab.id
                    ? 'bg-brand-50 font-semibold text-brand-700'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums ltr-isolate">({fmtInt(tab.count)})</span>
              </button>
            ))}
        </div>

        <div className="overflow-x-auto">
          {(tableTab === 'highest' || tableTab === 'slow') && (() => {
            const rows = tableTab === 'highest' ? inv.highestValueItems : inv.slowMovingItems;
            if (rows.length === 0) {
              return <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.charts.emptyChart}</p>;
            }
            return (
              <table className="w-full min-w-[600px] text-start text-sm">
                <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{copy.cols.item}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{copy.cols.category}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.stock}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.sold90d}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.daysCover}</th>
                    {!isViewer && <th className="px-4 py-2.5 text-end font-medium">{copy.cols.costVal}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-border-dash-divider">
                  {rows.map(r => (
                    <tr
                      key={r.productId}
                      onClick={() => onNavigate(`/inventory/items/${encodeURIComponent(r.productId)}`)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 font-medium text-text-heading">{r.productName}</td>
                      <td className="px-3 py-3 text-text-muted">{copy.categoryLabel(r.category)}</td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">{fmtInt(r.unitsOnHand)}</td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">{fmtInt(r.unitsSold90d)}</td>
                      <td className="px-3 py-3 text-end text-text-muted tabular-nums ltr-isolate">
                        {r.daysOfCover !== null ? `${fmtInt(r.daysOfCover)} ${copy.cols.daysUnit}` : '∞'}
                      </td>
                      {!isViewer && (
                        <td className="px-4 py-3 text-end font-semibold text-text-heading tabular-nums ltr-isolate">
                          {r.valueAtCost !== undefined ? `${fmt(r.valueAtCost)} ${cur}` : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}

          {tableTab === 'expiry' && (
            inv.nearExpiryItems.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.sections.alertsEmpty}</p>
            ) : (
              <table className="w-full min-w-[600px] text-start text-sm">
                <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{copy.cols.item}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{copy.cols.batch}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{copy.cols.expiry}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.units}</th>
                    {!isViewer && <th className="px-4 py-2.5 text-end font-medium">{copy.cols.costVal}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-border-dash-divider">
                  {inv.nearExpiryItems.map(item => (
                    <tr
                      key={item.id}
                      onClick={() => onNavigate(`/inventory/items/${encodeURIComponent(item.productId)}`)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 font-medium text-text-heading">
                        <div className="flex items-center gap-2">
                          <span>{item.productName}</span>
                          <Badge variant={item.status === 'expired' ? 'danger' : 'warning'}>
                            {item.status === 'expired'
                              ? copy.ar ? 'منتهي' : 'Expired'
                              : `${fmtInt(item.daysRemaining)} ${copy.cols.daysUnit}`}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-text-muted ltr-isolate">{item.batchNumber || '—'}</td>
                      <td className="px-3 py-3 text-text-body ltr-isolate">{item.expiryDate}</td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">{fmtInt(item.quantity)}</td>
                      {!isViewer && (
                        <td className="px-4 py-3 text-end font-semibold text-text-heading tabular-nums ltr-isolate">
                          {item.valueAtCost !== undefined ? `${fmt(item.valueAtCost)} ${cur}` : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tableTab === 'reorder' && (
            data.reorderItems.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.sections.alertsEmpty}</p>
            ) : (
              <table className="w-full min-w-[520px] text-start text-sm">
                <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{copy.cols.item}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.stock}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.reorderAt}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{copy.cols.deficit}</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-border-dash-divider">
                  {data.reorderItems.map(item => (
                    <tr
                      key={item.productId}
                      onClick={() => onNavigate(`/inventory/items/${encodeURIComponent(item.productId)}`)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 font-medium text-text-heading">{item.productName}</td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">
                        <span className={item.available === 0 ? 'font-semibold text-danger-text' : ''}>
                          {fmtInt(item.available)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-end text-text-muted tabular-nums ltr-isolate">
                        {fmtInt(item.reorderLevel)}
                      </td>
                      <td className="px-4 py-3 text-end font-semibold text-warning-text tabular-nums ltr-isolate">
                        {fmtInt(item.deficit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tableTab === 'issues' && (
            inv.dataQualityIssues.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.sections.alertsEmpty}</p>
            ) : (
              <table className="w-full min-w-[500px] text-start text-sm">
                <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{copy.cols.item}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{copy.cols.issue}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{copy.cols.stock}</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-border-dash-divider">
                  {inv.dataQualityIssues.map((iss, idx) => (
                    <tr
                      key={`${iss.productId}-${iss.issue}-${idx}`}
                      onClick={() => onNavigate(`/inventory/items/${encodeURIComponent(iss.productId)}`)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 font-medium text-text-heading">{iss.productName}</td>
                      <td className="px-3 py-3">
                        <Badge variant={iss.issue === 'negative_stock' ? 'danger' : 'warning'}>
                          {copy.issueLabels[iss.issue] || iss.issue}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-end tabular-nums ltr-isolate">{fmtInt(iss.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {tableTab === 'lowMargin' && !isViewer && (
            inv.lowMarginHighSales.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-text-muted">{copy.sections.alertsEmpty}</p>
            ) : (
              <table className="w-full min-w-[560px] text-start text-sm">
                <thead className="border-b-2 border-border-dash-divider bg-surface-muted/70 text-xs text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5 text-start font-medium">{copy.cols.item}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.revenue}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{copy.cols.grossProfit}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{copy.cols.margin}</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-border-dash-divider">
                  {inv.lowMarginHighSales.map(p => (
                    <tr
                      key={p.productId}
                      onClick={() => onNavigate(`/inventory/items/${encodeURIComponent(p.productId)}`)}
                      className="cursor-pointer transition-colors duration-150 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 font-medium text-text-heading">{p.productName}</td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">
                        {fmt(p.netRevenue)} {cur}
                      </td>
                      <td className="px-3 py-3 text-end tabular-nums ltr-isolate">
                        {p.grossProfit !== null && p.grossProfit !== undefined ? `${fmt(p.grossProfit)} ${cur}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-end font-semibold text-warning-text tabular-nums ltr-isolate">
                        {p.marginPct !== null && p.marginPct !== undefined
                          ? `${formatDashboardNumber(p.marginPct, locale, 1)}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
      </section>
    </div>
  );
};
