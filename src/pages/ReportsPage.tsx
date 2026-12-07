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

interface ReportMeta {
  id: ReportId;
  title: string;
  purpose: string;
}

const REPORTS: ReportMeta[] = [
  { id: 'sales-by-item', title: 'المبيعات حسب الصنف', purpose: 'إجمالي الكميات وصافي المبيعات لكل صنف' },
  { id: 'sales-by-customer', title: 'المبيعات حسب العميل', purpose: 'قيمة الفواتير والمدفوع والمتبقي لكل عميل' },
  { id: 'purchases-by-supplier', title: 'المشتريات حسب المورد', purpose: 'إجمالي التوريدات والمدفوعات لكل مورد' },
  { id: 'profit-by-item', title: 'الربح حسب الصنف', purpose: 'صافي المبيعات والتكلفة ومجمل الربح والهامش' },
  { id: 'sales-by-payment-status', title: 'المبيعات حسب حالة السداد', purpose: 'توزيع الفواتير بين مسدد وجزئي وآجل' },
  { id: 'inventory-valuation', title: 'تقييم المخزون', purpose: 'قيمة البضاعة المتاحة بالتكلفة وسعر البيع' },
  { id: 'low-stock-reorder', title: 'أصناف تحت حد الطلب', purpose: 'الأصناف النافدة أو القريبة من النفاد واقتراح الشراء' },
  { id: 'expiry-report', title: 'تقرير الصلاحية', purpose: 'التشغيلات المنتهية وقريبة الانتهاء' },
  { id: 'item-card', title: 'كارت الصنف', purpose: 'حركة صنف واحد بالتفصيل مع الرصيد التراكمي' },
  { id: 'daily-summary', title: 'ملخص اليوم', purpose: 'مبيعات ومقبوضات ومدفوعات ومصروفات اليوم' },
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
  const { t } = useLocale();
  const { search, navigate } = useRouter();

  const readReportId = (): ReportId | null => {
    const id = new URLSearchParams(search).get('report') as ReportId | null;
    return REPORTS.some(r => r.id === id) ? id : null;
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

  const activeMeta = REPORTS.find(r => r.id === selectedId) || null;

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
          { id: 'code', header: 'الكود', width: 110, accessorFn: r => r.productCode },
          { id: 'name', header: 'الصنف', width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'sold', header: 'المباع', width: 100, numeric: true, accessorFn: r => r.soldPieces, footerAggregate: 'sum', cell: r => fmtInt(r.soldPieces) },
          { id: 'returned', header: 'المرتجع', width: 100, numeric: true, accessorFn: r => r.returnedPieces, footerAggregate: 'sum', cell: r => fmtInt(r.returnedPieces) },
          { id: 'netPieces', header: 'الصافي', width: 100, numeric: true, accessorFn: r => r.netPieces, footerAggregate: 'sum', cell: r => fmtInt(r.netPieces) },
          { id: 'netSales', header: `صافي المبيعات · ${currency}`, width: 140, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
        ];
        return { rows, columns };
      }

      case 'profit-by-item': {
        const rows = filterByText(
          buildSalesByItemReport({ stockOutInvoices, returns, products, from: fromDate, to: toDate }),
          ['productName', 'productCode']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'name', header: 'الصنف', width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'netPieces', header: 'القطع', width: 95, numeric: true, accessorFn: r => r.netPieces, footerAggregate: 'sum', cell: r => fmtInt(r.netPieces) },
          { id: 'netSales', header: `صافي المبيعات · ${currency}`, width: 130, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
          { id: 'cogs', header: `التكلفة · ${currency}`, width: 130, numeric: true, accessorFn: r => r.cogs, footerAggregate: 'sum', cell: r => fmt(r.cogs) },
          { id: 'grossProfit', header: `مجمل الربح · ${currency}`, width: 130, numeric: true, accessorFn: r => r.grossProfit, footerAggregate: 'sum', cell: r => <span className={r.grossProfit >= 0 ? 'font-semibold text-success-text' : 'font-semibold text-danger-text'}>{fmt(r.grossProfit)}</span> },
          { id: 'marginPct', header: 'الهامش %', width: 95, numeric: true, accessorFn: r => r.marginPct, cell: r => `${r.marginPct}%` },
        ];
        return { rows, columns };
      }

      case 'sales-by-customer': {
        const rows = filterByText(
          buildSalesByCustomerReport({ stockOutInvoices, from: fromDate, to: toDate }),
          ['customerName']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'customerName', header: 'العميل', width: 210, stickyStart: true, accessorFn: r => r.customerName },
          { id: 'invoicesCount', header: 'الفواتير', width: 95, numeric: true, accessorFn: r => r.invoicesCount, footerAggregate: 'sum', cell: r => fmtInt(r.invoicesCount) },
          { id: 'totalPieces', header: 'القطع', width: 95, numeric: true, accessorFn: r => r.totalPieces, footerAggregate: 'sum', cell: r => fmtInt(r.totalPieces) },
          { id: 'netSales', header: `صافي المبيعات · ${currency}`, width: 135, numeric: true, accessorFn: r => r.netSales, footerAggregate: 'sum', cell: r => fmt(r.netSales) },
          { id: 'paid', header: `المدفوع · ${currency}`, width: 130, numeric: true, accessorFn: r => r.paid, footerAggregate: 'sum', cell: r => fmt(r.paid) },
          { id: 'remaining', header: `المتبقي · ${currency}`, width: 130, numeric: true, accessorFn: r => r.remaining, footerAggregate: 'sum', cell: r => fmt(r.remaining) },
        ];
        return { rows, columns };
      }

      case 'purchases-by-supplier': {
        const rows = filterByText(
          buildPurchasesBySupplierReport({ purchaseInvoices, from: fromDate, to: toDate }),
          ['supplierName']
        );
        const columns: Array<DataGridColumn<any>> = [
          { id: 'supplierName', header: 'المورد', width: 210, stickyStart: true, accessorFn: r => r.supplierName },
          { id: 'invoicesCount', header: 'الفواتير', width: 95, numeric: true, accessorFn: r => r.invoicesCount, footerAggregate: 'sum', cell: r => fmtInt(r.invoicesCount) },
          { id: 'totalPieces', header: 'القطع', width: 95, numeric: true, accessorFn: r => r.totalPieces, footerAggregate: 'sum', cell: r => fmtInt(r.totalPieces) },
          { id: 'netPurchases', header: `صافي المشتريات · ${currency}`, width: 135, numeric: true, accessorFn: r => r.netPurchases, footerAggregate: 'sum', cell: r => fmt(r.netPurchases) },
          { id: 'paid', header: `المدفوع · ${currency}`, width: 130, numeric: true, accessorFn: r => r.paid, footerAggregate: 'sum', cell: r => fmt(r.paid) },
          { id: 'remaining', header: `المتبقي · ${currency}`, width: 130, numeric: true, accessorFn: r => r.remaining, footerAggregate: 'sum', cell: r => fmt(r.remaining) },
        ];
        return { rows, columns };
      }

      case 'sales-by-payment-status': {
        const rows = buildSalesByPaymentStatusReport({ stockOutInvoices, from: fromDate, to: toDate });
        const columns: Array<DataGridColumn<any>> = [
          { id: 'statusLabel', header: 'حالة السداد', width: 170, stickyStart: true, accessorFn: r => r.statusLabel },
          { id: 'count', header: 'عدد الفواتير', width: 110, numeric: true, accessorFn: r => r.count, footerAggregate: 'sum', cell: r => fmtInt(r.count) },
          { id: 'netValue', header: `الصافي · ${currency}`, width: 140, numeric: true, accessorFn: r => r.netValue, footerAggregate: 'sum', cell: r => fmt(r.netValue) },
          { id: 'collected', header: `المحصّل · ${currency}`, width: 140, numeric: true, accessorFn: r => r.collected, footerAggregate: 'sum', cell: r => fmt(r.collected) },
          { id: 'outstanding', header: `المتبقي · ${currency}`, width: 140, numeric: true, accessorFn: r => r.outstanding, footerAggregate: 'sum', cell: r => fmt(r.outstanding) },
        ];
        return { rows, columns };
      }

      case 'inventory-valuation': {
        const rows = filterByText(buildInventoryValuationReport(products), ['name', 'code', 'category']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'code', header: 'الكود', width: 105, accessorFn: r => r.code },
          { id: 'name', header: 'الصنف', width: 200, stickyStart: true, accessorFn: r => r.name },
          { id: 'category', header: 'التصنيف', width: 120, accessorFn: r => r.category },
          { id: 'quantity', header: 'الرصيد', width: 95, numeric: true, accessorFn: r => r.quantity, footerAggregate: 'sum', cell: r => fmtInt(r.quantity) },
          { id: 'unitCost', header: `التكلفة · ${currency}`, width: 110, numeric: true, accessorFn: r => r.unitCost, cell: r => fmt(r.unitCost) },
          { id: 'costValue', header: `قيمة التكلفة · ${currency}`, width: 135, numeric: true, accessorFn: r => r.costValue, footerAggregate: 'sum', cell: r => fmt(r.costValue) },
          { id: 'retailValue', header: `قيمة البيع · ${currency}`, width: 135, numeric: true, accessorFn: r => r.retailValue, footerAggregate: 'sum', cell: r => fmt(r.retailValue) },
          { id: 'potentialProfit', header: `ربح متوقع · ${currency}`, width: 130, numeric: true, accessorFn: r => r.potentialProfit, footerAggregate: 'sum', cell: r => fmt(r.potentialProfit) },
        ];
        return { rows, columns };
      }

      case 'low-stock-reorder': {
        const rows = filterByText(buildLowStockReport(products), ['name', 'code', 'category']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'code', header: 'الكود', width: 105, accessorFn: r => r.code },
          { id: 'name', header: 'الصنف', width: 200, stickyStart: true, accessorFn: r => r.name },
          { id: 'available', header: 'المتاح', width: 95, numeric: true, accessorFn: r => r.available, footerAggregate: 'sum', cell: r => fmtInt(r.available) },
          { id: 'reorderLevel', header: 'حد الطلب', width: 95, numeric: true, accessorFn: r => r.reorderLevel, cell: r => fmtInt(r.reorderLevel) },
          { id: 'deficit', header: 'العجز', width: 95, numeric: true, accessorFn: r => r.deficit, footerAggregate: 'sum', cell: r => <span className="font-semibold text-danger-text">{fmtInt(r.deficit)}</span> },
          { id: 'suggestedOrder', header: 'مقترح الشراء', width: 110, numeric: true, accessorFn: r => r.suggestedOrder, footerAggregate: 'sum', cell: r => fmtInt(r.suggestedOrder) },
          { id: 'estimatedCost', header: `تكلفة متوقعة · ${currency}`, width: 135, numeric: true, accessorFn: r => r.estimatedCost, footerAggregate: 'sum', cell: r => fmt(r.estimatedCost) },
        ];
        return { rows, columns };
      }

      case 'expiry-report': {
        const rows = filterByText(buildExpiryReport(products, expiryAlertDays), ['productName', 'batchNumber']);
        const columns: Array<DataGridColumn<any>> = [
          { id: 'productName', header: 'الصنف', width: 210, stickyStart: true, accessorFn: r => r.productName },
          { id: 'batchNumber', header: 'التشغيلة', width: 120, accessorFn: r => r.batchNumber },
          { id: 'expiryDate', header: 'تاريخ الصلاحية', width: 120, accessorFn: r => r.expiryDate, cell: r => <span className="ltr-isolate">{r.expiryDate}</span> },
          { id: 'daysRemaining', header: 'المتبقي (يوم)', width: 110, numeric: true, accessorFn: r => r.daysRemaining, cell: r => <span className={r.daysRemaining < 0 ? 'font-semibold text-danger-text' : 'text-warning-text'}>{fmtInt(r.daysRemaining)}</span> },
          { id: 'quantity', header: 'الكمية', width: 100, numeric: true, accessorFn: r => r.quantity, footerAggregate: 'sum', cell: r => fmtInt(r.quantity) },
          { id: 'status', header: 'الحالة', width: 115, accessorFn: r => (r.status === 'expired' ? 'منتهي' : 'قريب الانتهاء'), cell: r => <StatusDot tone={r.status === 'expired' ? 'danger' : 'warning'} label={r.status === 'expired' ? 'منتهي' : 'قريب الانتهاء'} /> },
        ];
        return { rows, columns };
      }

      case 'item-card': {
        const rows = selectedProductId
          ? filterByText(buildItemCardReport(movements, selectedProductId, fromDate, toDate), ['reference', 'party', 'type'])
          : [];
        const columns: Array<DataGridColumn<any>> = [
          { id: 'date', header: 'التاريخ', width: 120, accessorFn: r => r.date, cell: r => <span className="ltr-isolate">{new Date(r.date).toLocaleDateString('ar-EG-u-nu-latn')}</span> },
          { id: 'type', header: 'الحركة', width: 120, accessorFn: r => r.type },
          { id: 'reference', header: 'المرجع', width: 140, stickyStart: true, accessorFn: r => r.reference },
          { id: 'party', header: 'الطرف', width: 170, accessorFn: r => r.party },
          { id: 'qtyIn', header: 'وارد', width: 90, numeric: true, accessorFn: r => r.qtyIn, footerAggregate: 'sum', cell: r => fmtInt(r.qtyIn) },
          { id: 'qtyOut', header: 'منصرف', width: 90, numeric: true, accessorFn: r => r.qtyOut, footerAggregate: 'sum', cell: r => fmtInt(r.qtyOut) },
          { id: 'balanceAfter', header: 'الرصيد بعد', width: 100, numeric: true, accessorFn: r => r.balanceAfter, cell: r => fmtInt(r.balanceAfter) },
          { id: 'unitCost', header: `التكلفة · ${currency}`, width: 110, numeric: true, accessorFn: r => r.unitCost, cell: r => fmt(r.unitCost) },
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
          { id: 'section', header: 'القسم', width: 150, stickyStart: true, accessorFn: r => r.section },
          { id: 'docNumber', header: 'المستند', width: 135, accessorFn: r => r.docNumber },
          { id: 'party', header: 'الطرف / البند', width: 180, accessorFn: r => r.party },
          { id: 'amountIn', header: `مقبوض · ${currency}`, width: 125, numeric: true, accessorFn: r => r.amountIn, footerAggregate: 'sum', cell: r => (r.amountIn > 0 ? fmt(r.amountIn) : '—') },
          { id: 'amountOut', header: `مدفوع / مصروف · ${currency}`, width: 140, numeric: true, accessorFn: r => r.amountOut, footerAggregate: 'sum', cell: r => (r.amountOut > 0 ? fmt(r.amountOut) : '—') },
          { id: 'note', header: 'ملاحظات', width: 200, accessorFn: r => r.note },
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
  ]);

  const handleExportExcel = () => {
    if (!activeMeta || reportPayload.rows.length === 0) {
      showToast('لا توجد بيانات للتصدير', 'info');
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
      badge: 'تقرير',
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
      showToast('تم تصدير التقرير بنجاح');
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
        icon={<BarChart3 className="size-5" />}
        actions={
          activeMeta ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon={<ArrowRight className="size-3.5 rtl-flip" />}
                onClick={() => openReport(null)}
              >
                {t('reports.backToHub')}
              </Button>
              <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />} onClick={handleExportExcel}>
                {t('reports.exportExcel')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<Printer className="size-3.5" />}
                isLoading={exporting}
                onClick={() => void handleExportPdf()}
              >
                {t('reports.exportPdf')}
              </Button>
            </div>
          ) : undefined
        }
      />

      {!activeMeta ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {REPORTS.map((r, idx) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openReport(r.id)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-4 py-3 text-start transition-colors hover:border-border-strong hover:bg-surface-muted/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-text-muted tabular-nums ltr-isolate">
                    {idx + 1}.
                  </span>
                  <span className="truncate text-sm font-semibold text-text-heading">{r.title}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-text-muted">{r.purpose}</p>
              </div>
              <span className="shrink-0 text-xs font-medium text-brand-600">فتح</span>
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
          searchPlaceholder="تصفية النتائج..."
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              {selectedId === 'item-card' && (
                <Select
                  aria-label="الصنف"
                  value={selectedProductId}
                  onChange={e => setSelectedProductId(e.target.value)}
                  className="h-[var(--density-control-height)] w-52 text-xs"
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
                  aria-label="اليوم"
                  value={dailyDate}
                  onChange={e => setDailyDate(e.target.value)}
                  className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                />
              )}
              {needsDateRange && (
                <>
                  <input
                    type="date"
                    aria-label="من تاريخ"
                    value={fromDate}
                    onChange={e => setFromDate(e.target.value)}
                    className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
                  />
                  <span className="text-xs text-text-muted">—</span>
                  <input
                    type="date"
                    aria-label="إلى تاريخ"
                    value={toDate}
                    onChange={e => setToDate(e.target.value)}
                    className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs ltr-isolate"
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
