import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BarChart3, Download, Printer } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import {
  buildDailySummaryReport,
  buildExpiryReport,
  buildInventoryValuationReport,
  buildItemCardReport,
  buildLowStockReport,
  buildPurchasesBySupplierReport,
  buildSalesByCustomerReport,
  buildSalesByItemReport,
  buildSalesByPaymentStatusReport,
  type ReportId,
} from '../utils/reports';
import { exportToExcel } from '../utils/exportUtils';
import { exportReportPdf, printCustomReportPdf, type ReportPdfConfig } from '../utils/pdfExport';
import {
  Button,
  DataGrid,
  type DataGridColumn,
  PageContainer,
  PageHeader,
  Select,
  StatusDot,
} from '../components/ui';
import { financePagesCopy } from '../i18n/financePagesCopy';

const REPORT_IDS: ReportId[] = [
  'sales-by-item',
  'sales-by-customer',
  'purchases-by-supplier',
  'profit-by-item',
  'sales-by-payment-status',
  'inventory-valuation',
  'low-stock-reorder',
  'expiry-report',
  'item-card',
  'daily-summary',
];

const fmt = (value: number) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtInt = (value: number) => Math.round(Number(value || 0)).toLocaleString('en-US');

export const ReportsPage: React.FC = () => {
  const {
    products,
    movements,
    stockOutInvoices,
    purchaseInvoices,
    returns,
    paymentVouchers,
    expenses,
    financialEntries,
    expiryAlertDays,
    currency,
    storeName,
    showToast,
  } = useInventory();
  const { t, locale } = useLocale();
  const copy = useMemo(() => financePagesCopy(locale), [locale]);
  const reportsCatalog = useMemo(() => copy.reports.catalog(), [copy]);
  const { search, navigate } = useRouter();

  const readReportId = (): ReportId | null => {
    const id = new URLSearchParams(search).get('report') as ReportId | null;
    return id && REPORT_IDS.includes(id) ? id : null;
  };

  const [selectedId, setSelectedId] = useState<ReportId | null>(readReportId);
  useEffect(() => {
    setSelectedId(readReportId());
  }, [search]);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const thirtyDaysAgo = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  }, []);

  const [fromDate, setFromDate] = useState(thirtyDaysAgo);
  const [toDate, setToDate] = useState(today);
  const [dailyDate, setDailyDate] = useState(today);
  const [selectedProductId, setSelectedProductId] = useState(() => products[0]?.id || '');
  const [query, setQuery] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!selectedProductId && products[0]?.id) {
      setSelectedProductId(products[0].id);
    }
  }, [products, selectedProductId]);

  const activeMeta = reportsCatalog.find(r => r.id === selectedId) || null;

  const openReport = (id: ReportId | null) => {
    setSelectedId(id);
    setQuery('');
    navigate(id ? `/reports?report=${id}` : '/reports', { replace: true });
  };

  const reportPayload = useMemo<{
    rows: any[];
    columns: Array<DataGridColumn<any>>;
  }>(() => {
    if (!selectedId) return { rows: [], columns: [] };
    const q = query.trim().toLowerCase();
    const filterByText = (rows: any[], keys: string[]) =>
      !q ? rows : rows.filter(r => keys.some(k => String(r[k] || '').toLowerCase().includes(q)));

    switch (selectedId) {
      case 'sales-by-item': {
        const rows = filterByText(
          buildSalesByItemReport({ stockOutInvoices, returns, products, from: fromDate, to: toDate }),
          ['productName', 'productCode']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'code', header: copy.reports.colCode, width: 110, accessorFn: r => r.productCode },
          { id: 'name', header: copy.reports.colItem, width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'sold', header: copy.reports.colSold, width: 100, numeric: true, accessorFn: r => r.soldPieces, footerAggregate: 'sum', cell: r => fmtInt(r.soldPieces) },
          { id: 'returned', header: copy.reports.colReturned, width: 100, numeric: true, accessorFn: r => r.returnedPieces, footerAggregate: 'sum', cell: r => fmtInt(r.returnedPieces) },
          { id: 'netPieces', header: copy.reports.colNet, width: 100, numeric: true, accessorFn: r => r.netPieces, footerAggregate: 'sum', cell: r => fmtInt(r.netPieces) },
          { id: 'netSales', header: copy.reports.colNetSales(currency), width: 140, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
        ];
        return { rows, columns };
      }

      case 'profit-by-item': {
        const rows = filterByText(
          buildSalesByItemReport({ stockOutInvoices, returns, products, from: fromDate, to: toDate }),
          ['productName', 'productCode']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'name', header: copy.reports.colItem, width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'netPieces', header: copy.reports.colPieces, width: 95, numeric: true, accessorFn: r => r.netPieces, footerAggregate: 'sum', cell: r => fmtInt(r.netPieces) },
          { id: 'netSales', header: copy.reports.colNetSales(currency), width: 130, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
          { id: 'cogs', header: copy.reports.colCost(currency), width: 130, numeric: true, accessorFn: r => r.cogs, footerAggregate: 'sum', cell: r => fmt(r.cogs) },
          { id: 'grossProfit', header: copy.reports.colGrossProfit(currency), width: 130, numeric: true, accessorFn: r => r.grossProfit, footerAggregate: 'sum', cell: r => <span className={r.grossProfit >= 0 ? 'font-semibold text-success-text' : 'font-semibold text-danger-text'}>{fmt(r.grossProfit)}</span> },
          { id: 'marginPct', header: copy.reports.colMarginPct, width: 95, numeric: true, accessorFn: r => r.marginPct, cell: r => `${r.marginPct}%` },
        ];
        return { rows, columns };
      }

      case 'sales-by-customer': {
        const rows = filterByText(
          buildSalesByCustomerReport({ stockOutInvoices, from: fromDate, to: toDate }),
          ['customerName']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'customerName', header: copy.reports.colCustomer, width: 210, stickyStart: true, accessorFn: r => r.customerName },
          { id: 'invoicesCount', header: copy.reports.colInvoices, width: 95, numeric: true, accessorFn: r => r.invoicesCount, footerAggregate: 'sum', cell: r => fmtInt(r.invoicesCount) },
          { id: 'totalPieces', header: copy.reports.colPieces, width: 95, numeric: true, accessorFn: r => r.totalPieces, footerAggregate: 'sum', cell: r => fmtInt(r.totalPieces) },
          { id: 'netSales', header: copy.reports.colNetSales(currency), width: 135, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
          { id: 'paid', header: copy.reports.colPaid(currency), width: 130, numeric: true, accessorFn: r => r.paid, footerAggregate: 'sum', cell: r => fmt(r.paid) },
          { id: 'remaining', header: copy.reports.colRemaining(currency), width: 130, numeric: true, accessorFn: r => r.remaining, footerAggregate: 'sum', cell: r => fmt(r.remaining) },
        ];
        return { rows, columns };
      }

      case 'purchases-by-supplier': {
        const rows = filterByText(
          buildPurchasesBySupplierReport({ purchaseInvoices, from: fromDate, to: toDate }),
          ['supplierName']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'supplierName', header: copy.reports.colSupplier, width: 210, stickyStart: true, accessorFn: r => r.supplierName },
          { id: 'invoicesCount', header: copy.reports.colInvoices, width: 95, numeric: true, accessorFn: r => r.invoicesCount, footerAggregate: 'sum', cell: r => fmtInt(r.invoicesCount) },
          { id: 'totalPieces', header: copy.reports.colPieces, width: 95, numeric: true, accessorFn: r => r.totalPieces, footerAggregate: 'sum', cell: r => fmtInt(r.totalPieces) },
          { id: 'netPurchases', header: copy.reports.colNetPurchases(currency), width: 135, numeric: true, accessorFn: r => r.netPurchases, footerAggregate: 'sum', cell: r => fmt(r.netPurchases) },
          { id: 'paid', header: copy.reports.colPaid(currency), width: 130, numeric: true, accessorFn: r => r.paid, footerAggregate: 'sum', cell: r => fmt(r.paid) },
          { id: 'remaining', header: copy.reports.colRemaining(currency), width: 130, numeric: true, accessorFn: r => r.remaining, footerAggregate: 'sum', cell: r => fmt(r.remaining) },
        ];
        return { rows, columns };
      }

      case 'sales-by-payment-status': {
        const rows = buildSalesByPaymentStatusReport({ stockOutInvoices, from: fromDate, to: toDate });
        const columns: Array<DataGridColumn<any>> = [
          {
            id: 'statusLabel',
            header: copy.reports.colPaymentStatus,
            width: 170,
            stickyStart: true,
            accessorFn: r => copy.reports.paymentStatus(r.id),
          },
          { id: 'count', header: copy.reports.colInvoiceCount, width: 110, numeric: true, accessorFn: r => r.count, footerAggregate: 'sum', cell: r => fmtInt(r.count) },
          { id: 'netValue', header: copy.reports.colNetValue(currency), width: 140, numeric: true, accessorFn: r => r.netValue, footerAggregate: 'sum', cell: r => fmt(r.netValue) },
          { id: 'collected', header: copy.reports.colCollected(currency), width: 140, numeric: true, accessorFn: r => r.collected, footerAggregate: 'sum', cell: r => fmt(r.collected) },
          { id: 'outstanding', header: copy.reports.colOutstanding(currency), width: 140, numeric: true, accessorFn: r => r.outstanding, footerAggregate: 'sum', cell: r => fmt(r.outstanding) },
        ];
        return { rows, columns };
      }

      case 'inventory-valuation': {
        const rows = filterByText(buildInventoryValuationReport(products), ['name', 'code', 'category']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'code', header: copy.reports.colCode, width: 105, defaultHidden: true, accessorFn: r => r.code },
          { id: 'name', header: copy.reports.colItem, width: 200, stickyStart: true, accessorFn: r => r.name },
          { id: 'category', header: copy.reports.colCategory, width: 120, defaultHidden: true, accessorFn: r => r.category },
          { id: 'quantity', header: copy.reports.colStock, width: 95, numeric: true, accessorFn: r => r.quantity, footerAggregate: 'sum', cell: r => fmtInt(r.quantity) },
          { id: 'unitCost', header: copy.reports.colCost(currency), width: 110, numeric: true, accessorFn: r => r.unitCost, cell: r => fmt(r.unitCost) },
          { id: 'costValue', header: copy.reports.colCostValue(currency), width: 135, numeric: true, accessorFn: r => r.costValue, footerAggregate: 'sum', cell: r => fmt(r.costValue) },
          { id: 'retailValue', header: copy.reports.colRetailValue(currency), width: 135, numeric: true, accessorFn: r => r.retailValue, footerAggregate: 'sum', cell: r => fmt(r.retailValue) },
          { id: 'potentialProfit', header: copy.reports.colPotentialProfit(currency), width: 130, numeric: true, accessorFn: r => r.potentialProfit, footerAggregate: 'sum', cell: r => fmt(r.potentialProfit) },
        ];
        return { rows, columns };
      }

      case 'low-stock-reorder': {
        const rows = filterByText(buildLowStockReport(products), ['name', 'code', 'category']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'code', header: copy.reports.colCode, width: 105, defaultHidden: true, accessorFn: r => r.code },
          { id: 'name', header: copy.reports.colItem, width: 200, stickyStart: true, accessorFn: r => r.name },
          { id: 'available', header: copy.reports.colAvailable, width: 95, numeric: true, accessorFn: r => r.available, footerAggregate: 'sum', cell: r => fmtInt(r.available) },
          { id: 'reorderLevel', header: copy.reports.colReorderLevel, width: 95, numeric: true, accessorFn: r => r.reorderLevel, cell: r => fmtInt(r.reorderLevel) },
          { id: 'deficit', header: copy.reports.colDeficit, width: 95, numeric: true, accessorFn: r => r.deficit, footerAggregate: 'sum', cell: r => <span className="font-semibold text-danger-text">{fmtInt(r.deficit)}</span> },
          { id: 'suggestedOrder', header: copy.reports.colSuggestedOrder, width: 110, numeric: true, accessorFn: r => r.suggestedOrder, footerAggregate: 'sum', cell: r => fmtInt(r.suggestedOrder) },
          { id: 'estimatedCost', header: copy.reports.colEstimatedCost(currency), width: 135, numeric: true, accessorFn: r => r.estimatedCost, footerAggregate: 'sum', cell: r => fmt(r.estimatedCost) },
        ];
        return { rows, columns };
      }

      case 'expiry-report': {
        const rows = filterByText(buildExpiryReport(products, expiryAlertDays), ['productName', 'batchNumber']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'productName', header: copy.reports.colItem, width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'batchNumber', header: copy.reports.colBatch, width: 120, accessorFn: r => r.batchNumber },
          { id: 'expiryDate', header: copy.reports.colExpiryDate, width: 120, accessorFn: r => r.expiryDate, cell: r => <span className="ltr-isolate">{r.expiryDate}</span> },
          { id: 'daysRemaining', header: copy.reports.colDaysRemaining, width: 110, numeric: true, accessorFn: r => r.daysRemaining, cell: r => <span className={r.daysRemaining < 0 ? 'font-semibold text-danger-text' : 'text-warning-text'}>{fmtInt(r.daysRemaining)}</span> },
          { id: 'quantity', header: copy.reports.colQuantity, width: 100, numeric: true, accessorFn: r => r.quantity, footerAggregate: 'sum', cell: r => fmtInt(r.quantity) },
          {
            id: 'status',
            header: copy.reports.colStatus,
            width: 115,
            accessorFn: r => (r.status === 'expired' ? copy.reports.expiryExpired : copy.reports.expirySoon),
            cell: r => (
              <StatusDot
                tone={r.status === 'expired' ? 'danger' : 'warning'}
                label={r.status === 'expired' ? copy.reports.expiryExpired : copy.reports.expirySoon}
              />
            ),
          },
        ];
        return { rows, columns };
      }

      case 'item-card': {
        const rows = selectedProductId
          ? filterByText(buildItemCardReport(movements, selectedProductId, fromDate, toDate), ['reference', 'party', 'type'])
          : [];
        const columns: Array<DataGridColumn<any>> = [
          { id: 'date', header: copy.reports.colDate, width: 120, accessorFn: r => r.date, cell: r => <span className="ltr-isolate">{new Date(r.date).toLocaleDateString(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US')}</span> },
          { id: 'type', header: copy.reports.colMovement, width: 120, accessorFn: r => r.type },
          { id: 'reference', header: copy.reports.colReference, width: 140, defaultHidden: true, stickyStart: true, accessorFn: r => r.reference },
          { id: 'party', header: copy.reports.colParty, width: 170, accessorFn: r => r.party },
          { id: 'qtyIn', header: copy.reports.colQtyIn, width: 90, numeric: true, accessorFn: r => r.qtyIn, footerAggregate: 'sum', cell: r => fmtInt(r.qtyIn) },
          { id: 'qtyOut', header: copy.reports.colQtyOut, width: 90, numeric: true, accessorFn: r => r.qtyOut, footerAggregate: 'sum', cell: r => fmtInt(r.qtyOut) },
          { id: 'balanceAfter', header: copy.reports.colBalanceAfter, width: 100, numeric: true, accessorFn: r => r.balanceAfter, cell: r => fmtInt(r.balanceAfter) },
          { id: 'unitCost', header: copy.reports.colCost(currency), width: 110, numeric: true, defaultHidden: true, accessorFn: r => r.unitCost, cell: r => fmt(r.unitCost) },
        ];
        return { rows, columns };
      }

      case 'daily-summary': {
        const rows = filterByText(
          buildDailySummaryReport({
            day: dailyDate,
            stockOutInvoices,
            purchaseInvoices,
            paymentVouchers,
            expenses,
            financialEntries,
          }),
          ['section', 'docNumber', 'party', 'note']
        );
        const columns: Array<DataGridColumn<any>> = [
          {
            id: 'section',
            header: copy.reports.colSection,
            width: 150,
            stickyStart: true,
            accessorFn: r => copy.reports.dailySection(r.section),
          },
          { id: 'docNumber', header: copy.reports.colDocument, width: 135, accessorFn: r => r.docNumber },
          { id: 'party', header: copy.reports.colPartyItem, width: 180, accessorFn: r => r.party },
          { id: 'amountIn', header: copy.reports.colReceived(currency), width: 125, numeric: true, accessorFn: r => r.amountIn, footerAggregate: 'sum', cell: r => (r.amountIn > 0 ? fmt(r.amountIn) : '—') },
          { id: 'amountOut', header: copy.reports.colPaidExpense(currency), width: 140, numeric: true, accessorFn: r => r.amountOut, footerAggregate: 'sum', cell: r => (r.amountOut > 0 ? fmt(r.amountOut) : '—') },
          { id: 'note', header: copy.reports.colNotes, width: 200, accessorFn: r => r.note },
        ];
        return { rows, columns };
      }
    }
  }, [
    selectedId,
    query,
    stockOutInvoices,
    purchaseInvoices,
    returns,
    products,
    movements,
    paymentVouchers,
    expenses,
    financialEntries,
    expiryAlertDays,
    fromDate,
    toDate,
    dailyDate,
    selectedProductId,
    currency,
    copy,
    locale,
  ]);

  const handleExportExcel = () => {
    if (!activeMeta || reportPayload.rows.length === 0) {
      showToast(copy.reports.noExportData, 'info');
      return;
    }
    const sheetRows = reportPayload.rows.map(row => {
      const obj: Record<string, unknown> = {};
      for (const col of reportPayload.columns) {
        obj[col.header] = col.accessorFn ? col.accessorFn(row) : row[col.id];
      }
      return obj;
    });
    exportToExcel(sheetRows, `${activeMeta.title}_${today}`);
  };

  const handleExportPdf = async () => {
    if (!activeMeta || exporting) return;
    setExporting(true);
    const config: ReportPdfConfig = {
      title: activeMeta.title,
      subtitle:
        selectedId === 'daily-summary'
          ? dailyDate
          : ['inventory-valuation', 'low-stock-reorder', 'expiry-report'].includes(selectedId!)
            ? today
            : `${fromDate} — ${toDate}`,
      storeName,
      badge: copy.reports.badge,
      documentNumber: `RPT-${today}`,
      profile: 'A4',
      columns: reportPayload.columns.map(c => ({
        header: c.header,
        key: c.id,
        align: c.numeric ? 'left' : 'right',
      })),
      rows: reportPayload.rows.map(row => {
        const obj: Record<string, unknown> = {};
        for (const col of reportPayload.columns) {
          const val = col.accessorFn ? col.accessorFn(row) : row[col.id];
          obj[col.id] = typeof val === 'number' && col.numeric ? (Number.isInteger(val) ? fmtInt(val) : fmt(val)) : val;
        }
        return obj;
      }),
    };
    try {
      await exportReportPdf(config, `${activeMeta.title}_${today}.pdf`);
      showToast(copy.reports.exportOk);
    } catch {
      printCustomReportPdf(config);
    } finally {
      setExporting(false);
    }
  };

  const needsDateRange =
    selectedId !== null &&
    !['inventory-valuation', 'low-stock-reorder', 'expiry-report', 'daily-summary'].includes(selectedId);

  return (
    <PageContainer className="gap-3">
      <PageHeader
        title={activeMeta ? activeMeta.title : t('reports.title')}
        subtitle={activeMeta ? activeMeta.purpose : undefined}
        actions={
          activeMeta ? (
            <Button
              variant="ghost"
              size="md"
              icon={<ArrowRight className="size-4 rtl-flip" />}
              onClick={() => openReport(null)}
            >
              {t('reports.backToHub')}
            </Button>
          ) : undefined
        }
        secondaryActions={
          activeMeta
            ? [
                {
                  id: 'excel',
                  label: t('reports.exportExcel'),
                  onClick: handleExportExcel,
                },
                {
                  id: 'pdf',
                  label: t('reports.exportPdf'),
                  onClick: () => void handleExportPdf(),
                  loading: exporting,
                },
              ]
            : undefined
        }
      />

      {!activeMeta ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {reportsCatalog.map((r, idx) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openReport(r.id)}
              className="flex min-h-24 cursor-pointer items-center justify-between gap-4 rounded-lg border border-border-default bg-surface-card p-6 text-start transition-colors duration-150 hover:border-border-strong hover:bg-surface-muted/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-text-muted tabular-nums ltr-isolate">
                    {idx + 1}.
                  </span>
                  <span className="truncate text-base font-semibold text-text-heading">{r.title}</span>
                </div>
                <p className="mt-1 truncate text-sm text-text-muted">{r.purpose}</p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-brand-600">{copy.reports.open}</span>
            </button>
          ))}
        </div>
      ) : (
        <DataGrid
          gridId={`report-${activeMeta.id}`}
          rows={reportPayload.rows}
          columns={reportPayload.columns}
          getRowId={(r, i) => String(r.id ?? i)}
          searchValue={query}
          onSearchChange={setQuery}
          searchPlaceholder={copy.reports.filterResults}
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              {selectedId === 'item-card' && (
                <Select
                  aria-label={copy.reports.productAria}
                  value={selectedProductId}
                  onChange={e => setSelectedProductId(e.target.value)}
                  className="w-56"
                >
                  {products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </Select>
              )}
              {selectedId === 'daily-summary' && (
                <input
                  type="date"
                  aria-label={copy.reports.dayAria}
                  value={dailyDate}
                  onChange={e => setDailyDate(e.target.value)}
                  className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                />
              )}
              {needsDateRange && (
                <>
                  <input
                    type="date"
                    aria-label={copy.reports.fromDateAria}
                    value={fromDate}
                    onChange={e => setFromDate(e.target.value)}
                    className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                  />
                  <span className="text-sm text-text-muted">—</span>
                  <input
                    type="date"
                    aria-label={copy.reports.toDateAria}
                    value={toDate}
                    onChange={e => setToDate(e.target.value)}
                    className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base ltr-isolate"
                  />
                </>
              )}
            </div>
          }
        />
      )}
    </PageContainer>
  );
};
