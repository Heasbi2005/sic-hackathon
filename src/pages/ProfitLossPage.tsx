import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronLeft, Download, Printer, TrendingUp } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import type { DateRangePreset } from '../components/patterns';
import { computeProfitAndLossReport } from '../utils/profitLoss';
import { exportToExcel } from '../utils/exportUtils';
import { exportReportPdf, printCustomReportPdf, type ReportPdfConfig } from '../utils/pdfExport';
import { Button, PageContainer, PageHeader, Select } from '../components/ui';
import { financePagesCopy } from '../i18n/financePagesCopy';

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtSigned = (value: number) => {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${fmt(value)}`;
};

export const ProfitLossPage: React.FC = () => {
  const {
    products,
    stockOutInvoices,
    returns,
    expenses,
    financialEntries,
    inventoryAudits,
    currency,
    storeName,
    showToast,
  } = useInventory();
  const { t, locale } = useLocale();
  const copy = useMemo(() => financePagesCopy(locale), [locale]);
  const { navigate } = useRouter();

  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [expensesExpanded, setExpensesExpanded] = useState(true);
  const [exporting, setExporting] = useState(false);

  const report = useMemo(
    () =>
      computeProfitAndLossReport({
        preset,
        customFrom,
        customTo,
        products,
        stockOutInvoices,
        returns,
        expenses,
        financialEntries,
        inventoryAudits,
      }),
    [preset, customFrom, customTo, products, stockOutInvoices, returns, expenses, financialEntries, inventoryAudits]
  );

  const handlePresetChange = (next: DateRangePreset) => {
    setPreset(next);
    if (next === 'custom') {
      setCustomFrom(report.range.from);
      setCustomTo(report.range.to);
    }
  };

  const mergedCategories = useMemo(() => {
    const names = new Set<string>([
      ...report.current.expensesByCategory.map(c => c.category),
      ...report.previous.expensesByCategory.map(c => c.category),
    ]);
    return [...names].map(cat => ({
      category: cat,
      current: report.current.expensesByCategory.find(c => c.category === cat)?.amount ?? 0,
      previous: report.previous.expensesByCategory.find(c => c.category === cat)?.amount ?? 0,
    }));
  }, [report]);

  const buildPdfConfig = (): ReportPdfConfig => ({
    title: t('pnl.title'),
    subtitle: `${report.range.from} — ${report.range.to}`,
    storeName,
    badge: copy.profitLoss.incomeStatementBadge,
    documentNumber: `PNL-${report.range.to}`,
    profile: 'A4',
    columns: [
      { header: copy.profitLoss.colItem, key: 'item', align: 'right', width: '40%' },
      { header: `${t('pnl.currentPeriod')} (${currency})`, key: 'current', align: 'left', width: '20%' },
      { header: `${t('pnl.previousPeriod')} (${currency})`, key: 'previous', align: 'left', width: '20%' },
      { header: t('pnl.delta'), key: 'delta', align: 'left', width: '20%' },
    ],
    rows: [
      {
        item: t('pnl.netSales'),
        current: fmt(report.current.netSales),
        previous: fmt(report.previous.netSales),
        delta: fmtSigned(report.current.netSales - report.previous.netSales),
      },
      {
        item: t('pnl.cogs'),
        current: fmt(report.current.cogs),
        previous: fmt(report.previous.cogs),
        delta: fmtSigned(report.current.cogs - report.previous.cogs),
      },
      {
        item: `${t('pnl.grossProfit')} (${report.current.marginPct}%)`,
        current: fmt(report.current.grossProfit),
        previous: fmt(report.previous.grossProfit),
        delta: fmtSigned(report.current.grossProfit - report.previous.grossProfit),
      },
      {
        item: t('pnl.expenses'),
        current: fmt(report.current.expensesTotal),
        previous: fmt(report.previous.expensesTotal),
        delta: fmtSigned(report.current.expensesTotal - report.previous.expensesTotal),
      },
      ...mergedCategories.map(c => ({
        item: `  — ${c.category}`,
        current: fmt(c.current),
        previous: fmt(c.previous),
        delta: fmtSigned(c.current - c.previous),
      })),
      ...(report.current.lossesTotal > 0 || report.previous.lossesTotal > 0
        ? [{
            item: t('pnl.losses'),
            current: fmt(report.current.lossesTotal),
            previous: fmt(report.previous.lossesTotal),
            delta: fmtSigned(report.current.lossesTotal - report.previous.lossesTotal),
          }]
        : []),
      {
        item: t('pnl.netProfit'),
        current: fmt(report.current.netProfit),
        previous: fmt(report.previous.netProfit),
        delta: fmtSigned(report.current.netProfit - report.previous.netProfit),
      },
    ],
    footerNote: `${t('pnl.inventoryValue')}: ${fmt(report.inventoryValueAtCost)} ${currency}`,
  });

  const handleExportExcel = () => {
    const config = buildPdfConfig();
    exportToExcel(
      (config.rows || []).map(r => ({
        [copy.profitLoss.exportColItem]: r.item,
        [t('pnl.currentPeriod')]: r.current,
        [t('pnl.previousPeriod')]: r.previous,
        [t('pnl.delta')]: r.delta,
      })),
      copy.profitLoss.exportExcelName(report.range.from, report.range.to)
    );
  };

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    const config = buildPdfConfig();
    try {
      await exportReportPdf(config, copy.profitLoss.exportPdfName(report.range.to));
      showToast(copy.profitLoss.exportOk);
    } catch {
      printCustomReportPdf(config);
    } finally {
      setExporting(false);
    }
  };

  // Monthly bar chart scale
  const maxAbsMonth = Math.max(
    100,
    ...report.monthly.map(m => Math.abs(m.netProfit))
  );

  return (
    <PageContainer className="gap-6">
      <PageHeader
        title={t('pnl.title')}
        secondaryActions={[
          {
            id: 'excel',
            label: 'Excel',
            onClick: handleExportExcel,
          },
          {
            id: 'pdf',
            label: 'PDF',
            onClick: () => void handleExportPdf(),
            loading: exporting,
          },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('pnl.title')}
              value={preset}
              onChange={e => handlePresetChange(e.target.value as DateRangePreset)}
              className="w-36"
            >
              <option value="7d">{t('dash.period7d')}</option>
              <option value="30d">{t('dash.period30d')}</option>
              <option value="90d">{t('dash.period90d')}</option>
              <option value="ytd">{t('dash.periodYtd')}</option>
              <option value="custom">{t('dash.periodCustom')}</option>
            </Select>
            {preset === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                />
                <span>—</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                />
              </div>
            )}
          </div>
        }
      />

      {report.current.missingCostCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-warning-bg px-4 py-3 text-sm text-warning-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              {t('pnl.missingCostNotice')} ({report.current.missingCostCount})
            </span>
          </span>
          <button
            type="button"
            onClick={() => navigate('/sales/invoices?filter=missing_cost')}
            className="cursor-pointer font-semibold underline hover:opacity-80"
          >
            {t('pnl.viewMissingCostInvoices')}
          </button>
        </div>
      )}

      {/* P&L Statement Table (56px rows, 15px cells, no vertical borders) */}
      <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-[15px]">
            <thead className="border-b border-border-default bg-surface-muted text-sm font-semibold text-text-muted">
              <tr>
                <th className="px-4 py-3.5 text-start">{copy.profitLoss.colItemCurrency(currency)}</th>
                <th className="px-4 py-3.5 text-end">
                  {t('pnl.currentPeriod')} ({report.range.from} — {report.range.to})
                </th>
                <th className="px-4 py-3.5 text-end">
                  {t('pnl.previousPeriod')} ({report.previousRange.from} — {report.previousRange.to})
                </th>
                <th className="px-4 py-3.5 text-end">{t('pnl.delta')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {/* Net Sales */}
              <tr className="h-14">
                <td className="px-4 py-3 font-semibold text-text-heading">{t('pnl.netSales')}</td>
                <td className="px-4 py-3 text-end font-semibold tabular-nums text-text-heading ltr-isolate">
                  {fmt(report.current.netSales)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.netSales)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums ltr-isolate">
                  {fmtSigned(report.current.netSales - report.previous.netSales)}
                </td>
              </tr>

              {/* COGS */}
              <tr className="h-14">
                <td className="px-4 py-3 text-text-body">(-) {t('pnl.cogs')}</td>
                <td className="px-4 py-3 text-end tabular-nums text-text-body ltr-isolate">
                  {fmt(report.current.cogs)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.cogs)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmtSigned(report.current.cogs - report.previous.cogs)}
                </td>
              </tr>

              {/* Gross Profit */}
              <tr className="h-14 bg-surface-muted/40 font-semibold">
                <td className="px-4 py-3 text-text-heading">
                  {t('pnl.grossProfit')}{' '}
                  <span className="ms-1.5 text-xs font-medium text-text-muted ltr-isolate">
                    ({report.current.marginPct}%)
                  </span>
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-heading ltr-isolate">
                  {fmt(report.current.grossProfit)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.grossProfit)}
                </td>
                <td
                  className={`px-4 py-3 text-end tabular-nums ltr-isolate ${
                    report.current.grossProfit - report.previous.grossProfit >= 0
                      ? 'text-success-text'
                      : 'text-danger-text'
                  }`}
                >
                  {fmtSigned(report.current.grossProfit - report.previous.grossProfit)}
                </td>
              </tr>

              {/* Expenses (expandable) */}
              <tr
                onClick={() => setExpensesExpanded(prev => !prev)}
                className="h-14 cursor-pointer transition-colors duration-150 hover:bg-surface-muted/40"
              >
                <td className="px-4 py-3 font-medium text-text-heading">
                  <span className="inline-flex items-center gap-2">
                    {expensesExpanded ? (
                      <ChevronDown className="size-4 text-text-muted" />
                    ) : (
                      <ChevronLeft className="size-4 text-text-muted rtl-flip" />
                    )}
                    (-) {t('pnl.expenses')}
                  </span>
                </td>
                <td className="px-4 py-3 text-end font-medium tabular-nums text-danger-text ltr-isolate">
                  {fmt(report.current.expensesTotal)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.expensesTotal)}
                </td>
                <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmtSigned(report.current.expensesTotal - report.previous.expensesTotal)}
                </td>
              </tr>

              {expensesExpanded &&
                mergedCategories.map(cat => (
                  <tr key={cat.category} className="h-14 text-sm">
                    <td className="py-3 ps-10 pe-4 text-text-muted">{cat.category}</td>
                    <td className="px-4 py-3 text-end tabular-nums text-text-body ltr-isolate">
                      {fmt(cat.current)}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                      {fmt(cat.previous)}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                      {fmtSigned(cat.current - cat.previous)}
                    </td>
                  </tr>
                ))}

              {/* Losses (if any) */}
              {(report.current.lossesTotal > 0 || report.previous.lossesTotal > 0) && (
                <tr className="h-14">
                  <td className="px-4 py-3 text-text-body">(-) {t('pnl.losses')}</td>
                  <td className="px-4 py-3 text-end tabular-nums text-danger-text ltr-isolate">
                    {fmt(report.current.lossesTotal)}
                  </td>
                  <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                    {fmt(report.previous.lossesTotal)}
                  </td>
                  <td className="px-4 py-3 text-end tabular-nums text-text-muted ltr-isolate">
                    {fmtSigned(report.current.lossesTotal - report.previous.lossesTotal)}
                  </td>
                </tr>
              )}

              {/* Net Profit */}
              <tr className="h-16 border-t-2 border-border-strong bg-surface-muted/60 font-bold">
                <td className="px-4 py-3.5 text-base text-text-heading">{t('pnl.netProfit')}</td>
                <td
                  className={`px-4 py-3.5 text-end text-lg tabular-nums ltr-isolate ${
                    report.current.netProfit >= 0 ? 'text-success-text' : 'text-danger-text'
                  }`}
                >
                  {fmt(report.current.netProfit)}
                </td>
                <td className="px-4 py-3.5 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.netProfit)}
                </td>
                <td
                  className={`px-4 py-3.5 text-end tabular-nums ltr-isolate ${
                    report.current.netProfit - report.previous.netProfit >= 0
                      ? 'text-success-text'
                      : 'text-danger-text'
                  }`}
                >
                  {fmtSigned(report.current.netProfit - report.previous.netProfit)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Single line current inventory value */}
      <div className="flex items-center justify-between rounded-lg border border-border-default bg-surface-card px-6 py-4 text-base">
        <span className="font-medium text-text-muted">{t('pnl.inventoryValue')}</span>
        <span className="font-bold tabular-nums text-text-heading ltr-isolate">
          {fmt(report.inventoryValueAtCost)} {currency}
        </span>
      </div>

      {/* Compact Profit-by-Month Bar Chart */}
      <section className="rounded-lg border border-border-default bg-surface-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-heading">{t('pnl.monthlyChart')}</h2>
          <span className="text-sm text-text-muted">{currency}</span>
        </div>
        <div className="grid grid-cols-6 items-end gap-3 pt-2" dir="ltr">
          {report.monthly.map(m => {
            const pct = Math.round((Math.abs(m.netProfit) / maxAbsMonth) * 100);
            const barHeightClass =
              pct >= 85
                ? 'h-20'
                : pct >= 65
                  ? 'h-16'
                  : pct >= 45
                    ? 'h-12'
                    : pct >= 25
                      ? 'h-8'
                      : pct > 0
                        ? 'h-4'
                        : 'h-1';
            return (
              <div key={m.month} className="flex flex-col items-center gap-1">
                <span className="text-[10px] font-medium tabular-nums text-text-muted">
                  {fmt(m.netProfit)}
                </span>
                <div className="flex h-20 w-full items-end justify-center">
                  <div
                    className={`w-8 rounded-t ${barHeightClass} ${
                      m.netProfit >= 0 ? 'bg-success' : 'bg-danger'
                    }`}
                  />
                </div>
                <span className="text-[10px] text-text-muted">{m.month}</span>
              </div>
            );
          })}
        </div>
      </section>
    </PageContainer>
  );
};
