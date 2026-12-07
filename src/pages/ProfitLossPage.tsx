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
  const { t } = useLocale();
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
    badge: 'قائمة الدخل',
    documentNumber: `PNL-${report.range.to}`,
    profile: 'A4',
    columns: [
      { header: 'البند', key: 'item', align: 'right', width: '40%' },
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
        البند: r.item,
        [t('pnl.currentPeriod')]: r.current,
        [t('pnl.previousPeriod')]: r.previous,
        [t('pnl.delta')]: r.delta,
      })),
      `قائمة_الأرباح_والخسائر_${report.range.from}_${report.range.to}`
    );
  };

  const handleExportPdf = async () => {
    if (exporting) return;
    setExporting(true);
    const config = buildPdfConfig();
    try {
      await exportReportPdf(config, `الأرباح_والخسائر_${report.range.to}.pdf`);
      showToast('تم تصدير قائمة الأرباح والخسائر بنجاح');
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
    <PageContainer className="gap-3">
      <PageHeader
        title={t('pnl.title')}
        icon={<TrendingUp className="size-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label={t('pnl.title')}
              value={preset}
              onChange={e => handlePresetChange(e.target.value as DateRangePreset)}
              className="h-8 w-36 text-xs"
            >
              <option value="7d">{t('dash.period7d')}</option>
              <option value="30d">{t('dash.period30d')}</option>
              <option value="90d">{t('dash.period90d')}</option>
              <option value="ytd">{t('dash.periodYtd')}</option>
              <option value="custom">{t('dash.periodCustom')}</option>
            </Select>
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={e => setCustomFrom(e.target.value)}
                  className="h-8 rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                />
                <span>—</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={e => setCustomTo(e.target.value)}
                  className="h-8 rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                />
              </div>
            )}
            <span className="hidden text-xs text-text-muted sm:inline-block ltr-isolate">
              {report.range.from} — {report.range.to}
            </span>
            <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />} onClick={handleExportExcel}>
              Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={<Printer className="size-3.5" />}
              isLoading={exporting}
              onClick={() => void handleExportPdf()}
            >
              PDF
            </Button>
          </div>
        }
      />

      {report.current.missingCostCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/35 bg-warning-bg px-3 py-2 text-xs text-warning-text"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" />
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

      {/* Excel-like P&L Statement Table */}
      <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-border-default bg-surface-muted/70 text-[11px] font-semibold text-text-muted">
              <tr>
                <th className="px-4 py-2.5 text-start">البند · {currency}</th>
                <th className="px-4 py-2.5 text-end">
                  {t('pnl.currentPeriod')} ({report.range.from} — {report.range.to})
                </th>
                <th className="px-4 py-2.5 text-end">
                  {t('pnl.previousPeriod')} ({report.previousRange.from} — {report.previousRange.to})
                </th>
                <th className="px-4 py-2.5 text-end">{t('pnl.delta')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {/* Net Sales */}
              <tr className="h-10">
                <td className="px-4 py-2 font-semibold text-text-heading">{t('pnl.netSales')}</td>
                <td className="px-4 py-2 text-end font-semibold tabular-nums text-text-heading ltr-isolate">
                  {fmt(report.current.netSales)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.netSales)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums ltr-isolate">
                  {fmtSigned(report.current.netSales - report.previous.netSales)}
                </td>
              </tr>

              {/* COGS */}
              <tr className="h-10">
                <td className="px-4 py-2 text-text-body">(-) {t('pnl.cogs')}</td>
                <td className="px-4 py-2 text-end tabular-nums text-text-body ltr-isolate">
                  {fmt(report.current.cogs)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.cogs)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmtSigned(report.current.cogs - report.previous.cogs)}
                </td>
              </tr>

              {/* Gross Profit */}
              <tr className="h-10 bg-surface-muted/40 font-semibold">
                <td className="px-4 py-2 text-text-heading">
                  {t('pnl.grossProfit')}{' '}
                  <span className="ms-1.5 text-[11px] font-medium text-text-muted ltr-isolate">
                    ({report.current.marginPct}%)
                  </span>
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-heading ltr-isolate">
                  {fmt(report.current.grossProfit)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.grossProfit)}
                </td>
                <td
                  className={`px-4 py-2 text-end tabular-nums ltr-isolate ${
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
                className="h-10 cursor-pointer hover:bg-surface-muted/40"
              >
                <td className="px-4 py-2 font-medium text-text-heading">
                  <span className="inline-flex items-center gap-1.5">
                    {expensesExpanded ? (
                      <ChevronDown className="size-3.5 text-text-muted" />
                    ) : (
                      <ChevronLeft className="size-3.5 text-text-muted rtl-flip" />
                    )}
                    (-) {t('pnl.expenses')}
                  </span>
                </td>
                <td className="px-4 py-2 text-end font-medium tabular-nums text-danger-text ltr-isolate">
                  {fmt(report.current.expensesTotal)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.expensesTotal)}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmtSigned(report.current.expensesTotal - report.previous.expensesTotal)}
                </td>
              </tr>

              {expensesExpanded &&
                mergedCategories.map(cat => (
                  <tr key={cat.category} className="h-8 bg-surface-muted/20 text-[11px]">
                    <td className="py-1.5 ps-9 pe-4 text-text-muted">{cat.category}</td>
                    <td className="px-4 py-1.5 text-end tabular-nums text-text-body ltr-isolate">
                      {fmt(cat.current)}
                    </td>
                    <td className="px-4 py-1.5 text-end tabular-nums text-text-muted ltr-isolate">
                      {fmt(cat.previous)}
                    </td>
                    <td className="px-4 py-1.5 text-end tabular-nums text-text-muted ltr-isolate">
                      {fmtSigned(cat.current - cat.previous)}
                    </td>
                  </tr>
                ))}

              {/* Losses (if any) */}
              {(report.current.lossesTotal > 0 || report.previous.lossesTotal > 0) && (
                <tr className="h-10">
                  <td className="px-4 py-2 text-text-body">(-) {t('pnl.losses')}</td>
                  <td className="px-4 py-2 text-end tabular-nums text-danger-text ltr-isolate">
                    {fmt(report.current.lossesTotal)}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                    {fmt(report.previous.lossesTotal)}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums text-text-muted ltr-isolate">
                    {fmtSigned(report.current.lossesTotal - report.previous.lossesTotal)}
                  </td>
                </tr>
              )}

              {/* Net Profit */}
              <tr className="h-11 border-t-2 border-border-strong bg-surface-muted/60 font-bold">
                <td className="px-4 py-2.5 text-sm text-text-heading">{t('pnl.netProfit')}</td>
                <td
                  className={`px-4 py-2.5 text-end text-sm tabular-nums ltr-isolate ${
                    report.current.netProfit >= 0 ? 'text-success-text' : 'text-danger-text'
                  }`}
                >
                  {fmt(report.current.netProfit)}
                </td>
                <td className="px-4 py-2.5 text-end tabular-nums text-text-muted ltr-isolate">
                  {fmt(report.previous.netProfit)}
                </td>
                <td
                  className={`px-4 py-2.5 text-end tabular-nums ltr-isolate ${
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
      <div className="flex items-center justify-between rounded-lg border border-border-default bg-surface-card px-4 py-2.5 text-xs">
        <span className="font-medium text-text-muted">{t('pnl.inventoryValue')}</span>
        <span className="font-semibold tabular-nums text-text-heading ltr-isolate">
          {fmt(report.inventoryValueAtCost)} {currency}
        </span>
      </div>

      {/* Compact Profit-by-Month Bar Chart */}
      <section className="rounded-lg border border-border-default bg-surface-card p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-text-heading">{t('pnl.monthlyChart')}</h2>
          <span className="text-[11px] text-text-muted">{currency}</span>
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
