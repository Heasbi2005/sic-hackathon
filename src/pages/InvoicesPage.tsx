/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  FileText,
  Search,
  Calendar,
  Filter,
  Download,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  CheckCircle2,
  Clock,
  Layers,
  ShoppingBag,
  Plus,
  RefreshCw,
  Building,
  DollarSign,
  PackageCheck,
  Percent,
  Trash2,
} from 'lucide-react';
import { RotateCcw } from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { formatEGP, formatDateArabic } from '../utils/inventory';
import { exportInvoicesToExcel, triggerPrint } from '../utils/exportUtils';
import { exportReportPdf, exportInvoicePdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { getDocumentLabel, getUnifiedInvoiceDocumentType } from '../domain/documentRegistry';
import { PaymentVoucher, UnifiedInvoiceSummary } from '../types/inventory';

interface InvoicesPageProps {
  onNavigate?: (tab: string) => void;
}

export const InvoicesPage: React.FC<InvoicesPageProps> = ({ onNavigate }) => {
  const { currentUser } = useAuth();
  const {
    unifiedInvoices,
    products,
    storeName,
    refreshData,
    isLoading,
    deletePurchaseInvoice,
    deleteStockOutInvoice,
    showToast,
  } = useInventory();

  const isAdmin = currentUser?.role === 'admin';
  const salesInvoiceLabel = getDocumentLabel('sales_invoice');
  const purchaseInvoiceLabel = getDocumentLabel('purchase_invoice');
  const documentLabel = (invoice: UnifiedInvoiceSummary) => getDocumentLabel(
    getUnifiedInvoiceDocumentType(
      invoice.type,
      invoice.type === 'payment' ? (invoice.rawInvoice as PaymentVoucher).direction : undefined
    )
  );

  // Search and Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'purchase' | 'stock_out' | 'payment'>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'credit' | 'partial' | 'overpaid'>('all');
  const [selectedProductId, setSelectedProductId] = useState<string>('all');

  // Date Filter: 'all', 'today', 'week', 'month', 'custom'
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Selected Invoice for Modal View & Print
  const [viewInvoice, setViewInvoice] = useState<PrintableInvoice | null>(null);

  // Deletion state
  const [invoiceToDelete, setInvoiceToDelete] = useState<UnifiedInvoiceSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirmDeleteInvoice = async () => {
    if (!invoiceToDelete) return;
    if (invoiceToDelete.type === 'payment') {
      setInvoiceToDelete(null);
      return;
    }
    setIsDeleting(true);
    if (invoiceToDelete.type === 'purchase') {
      await deletePurchaseInvoice(invoiceToDelete.id);
    } else {
      await deleteStockOutInvoice(invoiceToDelete.id);
    }
    setIsDeleting(false);
    setInvoiceToDelete(null);
  };

  // Filter logic
  const filteredInvoices = useMemo(() => {
    return unifiedInvoices.filter((inv) => {
      // 1. Type filter
      if (typeFilter !== 'all' && inv.type !== typeFilter) return false;

      // 2. Payment filter
      if (paymentFilter !== 'all' && (inv.isVoid || inv.paymentStatus !== paymentFilter)) return false;

      // 3. Search query (invoice number, party name, phone, notes)
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase().trim();
        const matchesNum = inv.invoiceNumber.toLowerCase().includes(query);
        const matchesParty = inv.partyName.toLowerCase().includes(query);
        const matchesPhone = inv.partyPhone ? inv.partyPhone.includes(query) : false;
        const matchesNotes = inv.notes ? inv.notes.toLowerCase().includes(query) : false;
        if (!matchesNum && !matchesParty && !matchesPhone && !matchesNotes) {
          return false;
        }
      }

      // 4. Product filter
      if (selectedProductId !== 'all') {
        const rawItems = (inv.rawInvoice as any).items || [];
        const containsProduct = rawItems.some((it: any) => it.productId === selectedProductId);
        if (!containsProduct) return false;
      }

      // 5. Date filter
      if (dateFilterMode !== 'all' && inv.date) {
        const invDate = new Date(inv.date);
        const now = new Date();

        if (dateFilterMode === 'today') {
          const isToday =
            invDate.getDate() === now.getDate() &&
            invDate.getMonth() === now.getMonth() &&
            invDate.getFullYear() === now.getFullYear();
          if (!isToday) return false;
        } else if (dateFilterMode === 'week') {
          const sevenDaysAgo = new Date();
          sevenDaysAgo.setDate(now.getDate() - 7);
          if (invDate < sevenDaysAgo) return false;
        } else if (dateFilterMode === 'month') {
          const thirtyDaysAgo = new Date();
          thirtyDaysAgo.setDate(now.getDate() - 30);
          if (invDate < thirtyDaysAgo) return false;
        } else if (dateFilterMode === 'custom') {
          if (customStartDate) {
            const start = new Date(customStartDate);
            start.setHours(0, 0, 0, 0);
            if (invDate < start) return false;
          }
          if (customEndDate) {
            const end = new Date(customEndDate);
            end.setHours(23, 59, 59, 999);
            if (invDate > end) return false;
          }
        }
      }

      return true;
    });
  }, [
    unifiedInvoices,
    typeFilter,
    paymentFilter,
    searchTerm,
    selectedProductId,
    dateFilterMode,
    customStartDate,
    customEndDate,
  ]);

  // Financial & Operational Metrics
  const metrics = useMemo(() => {
    let totalSales = 0;
    let totalPurchases = 0;
    let totalDiscounts = 0;
    let totalPieces = 0;

    for (const inv of filteredInvoices) {
      if (inv.status !== 'confirmed') continue;
      if (inv.type === 'stock_out') {
        totalSales += inv.finalTotal || 0;
      } else if (inv.type === 'purchase') {
        totalPurchases += inv.finalTotal || 0;
      }
      totalDiscounts += inv.totalDiscount || 0;
      totalPieces += inv.totalPieces || 0;
    }

    return {
      count: filteredInvoices.length,
      totalSales,
      totalPurchases,
      totalDiscounts,
      totalPieces,
    };
  }, [filteredInvoices]);

  const openInvoiceDetails = (inv: UnifiedInvoiceSummary) => {
    if (inv.type === 'payment') {
      onNavigate?.('/accounts');
      return;
    }
    if (inv.type === 'purchase') {
      setViewInvoice({ type: 'purchase', data: inv.rawInvoice as any });
    } else {
      setViewInvoice({ type: 'stock_out', data: inv.rawInvoice as any });
    }
  };

  const handleExportExcel = () => {
    exportInvoicesToExcel(filteredInvoices);
  };

  const [isExportingLedgerPdf, setIsExportingLedgerPdf] = useState(false);
  const [exportingInvoiceId, setExportingInvoiceId] = useState<string | null>(null);

  const handleExportPdfLedger = async () => {
    if (filteredInvoices.length === 0) {
      showToast('لا توجد فواتير مطابقة للتصدير', 'error');
      return;
    }
    setIsExportingLedgerPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const config: ReportPdfConfig = {
      title: 'سجل المستندات التجارية والمالية',
      subtitle: `أرشيف رسمي موثق لـ ${salesInvoiceLabel} و${purchaseInvoiceLabel} وإيصالات الاستلام وسندات الدفع`,
      badge: 'سجل فواتير رسمي معتمد',
      documentNumber: `LEDGER-${exportDate}`,
      profile: 'AUTO_WIDE',
      summaryStats: [
        { label: 'إجمالي الفواتير المطابقة', value: metrics.count },
        { label: 'إجمالي عدد القطع', value: metrics.totalPieces.toLocaleString('ar-EG-u-nu-latn') },
        { label: `إجمالي ${salesInvoiceLabel}`, value: formatEGP(metrics.totalSales) },
        { label: `إجمالي ${purchaseInvoiceLabel}`, value: formatEGP(metrics.totalPurchases) },
      ],
      columns: [
        { header: 'رقم الفاتورة', key: 'invoiceNumber', align: 'center' },
        {
          header: 'النوع',
          key: 'type',
          align: 'center',
          formatValue: (t: string) => (t === 'purchase' ? purchaseInvoiceLabel : t === 'payment' ? 'إيصال استلام / سند دفع' : salesInvoiceLabel),
        },
        {
          header: 'التاريخ',
          key: 'date',
          align: 'center',
          formatValue: (d: string) => (d ? new Date(d).toLocaleDateString('ar-EG-u-nu-latn') : '-'),
        },
        { header: 'الجهة / الطرف', key: 'partyName' },
        { header: 'عدد الأصناف', key: 'itemsCount', align: 'center' },
        { header: 'إجمالي القطع', key: 'totalPieces', align: 'center' },
        {
          header: 'الصافي النهائي',
          key: 'finalTotal',
          align: 'left',
          formatValue: (v: number) => formatEGP(v),
        },
        {
          header: 'حالة السداد',
          key: 'paymentStatus',
          align: 'center',
          formatValue: (s: string) =>
            s === 'paid' ? 'مسدد نقدياً' : s === 'credit' ? 'آجل' : 'سداد جزئي',
        },
      ],
      data: filteredInvoices,
      notes: `تم استخراج هذا السجل آلياً عبر نظام Hesabi · إجمالي الفواتير: ${filteredInvoices.length} فاتورة`,
      signatures: [
        { role: 'المسؤول عن إعداد السجل' },
        { role: 'اعتماد أمين المستودع والإدارة' },
      ],
    };

    try {
      await exportReportPdf(config, `سجل_الفواتير_${exportDate}.pdf`);
      showToast('تم تصدير سجل الفواتير كملف PDF بنجاح');
    } catch (err) {
      console.error('Invoice ledger PDF export failed:', err);
      showToast('تعذر تصدير ملف PDF، جاري فتح الطباعة', 'info');
      printCustomReportPdf(config);
    } finally {
      setIsExportingLedgerPdf(false);
    }
  };

  const handleDirectExportInvoicePdf = async (inv: UnifiedInvoiceSummary) => {
    if (inv.type === 'payment') {
      onNavigate?.('/accounts');
      return;
    }
    setExportingInvoiceId(inv.id);
    try {
      const printable: PrintableInvoice =
        inv.type === 'purchase'
          ? { type: 'purchase', data: inv.rawInvoice as any }
          : { type: 'stock_out', data: inv.rawInvoice as any };

      const docTitle = `فاتورة_${inv.invoiceNumber}_${inv.partyName || 'مستند'}`;
      await exportInvoicePdf(printable, { fileName: docTitle, profile: 'STANDARD_WIDE' });
      showToast(`تم تصدير الفاتورة ${inv.invoiceNumber} كملف PDF بنجاح`);
    } catch (err) {
      console.error('Direct invoice PDF export failed:', err);
      showToast('تعذر تصدير الفاتورة كملف PDF، جاري فتح المعاينة', 'info');
      openInvoiceDetails(inv);
    } finally {
      setExportingInvoiceId(null);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="سجل المستندات"
        description={`بحث ومراجعة وطباعة ${salesInvoiceLabel} و${purchaseInvoiceLabel} وإيصالات الاستلام وسندات الدفع من مصدر واحد`}
        icon={<FileText className="h-5 w-5" />}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportExcel} icon={<Download className="h-4 w-4 text-success-text" />}>Excel</Button>
            <Button variant="secondary" size="sm" onClick={handleExportPdfLedger} isLoading={isExportingLedgerPdf} icon={<Download className="h-4 w-4" />}>PDF</Button>
            {onNavigate && (
              <Button variant="secondary" size="sm" onClick={() => onNavigate('/smart-returns')} icon={<RotateCcw className="h-4 w-4" />}>
                المرتجعات
              </Button>
            )}
            {onNavigate && (
              <Button variant="secondary" size="sm" onClick={() => onNavigate('/stock-in')} icon={<Plus className="h-4 w-4" />}>
                {purchaseInvoiceLabel}
              </Button>
            )}
            {onNavigate && (
              <Button size="sm" onClick={() => onNavigate('/quick-sell')} icon={<Plus className="h-4 w-4" />}>
                {salesInvoiceLabel}
              </Button>
            )}
          </>
        }
      />

      {/* KPI Stats Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Count Card */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">إجمالي الفواتير المطابقة</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">{metrics.count.toLocaleString('ar-EG-u-nu-latn')}</p>
            <p className="text-xs text-slate-400 mt-0.5">بإجمالي {metrics.totalPieces.toLocaleString('ar-EG-u-nu-latn')} قطعة</p>
          </div>
          <div className="p-3 bg-slate-100 text-slate-600 rounded-xl">
            <Layers className="w-6 h-6" />
          </div>
        </div>

        {/* Sales Card */}
        <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-indigo-600">إجمالي {salesInvoiceLabel}</p>
            <p className="text-2xl font-bold text-indigo-700 mt-1">{formatEGP(metrics.totalSales)}</p>
            <p className="text-xs text-indigo-500 mt-0.5">صافي قيمة المخرجات</p>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <ArrowUpRight className="w-6 h-6" />
          </div>
        </div>

        {/* Purchases Card */}
        <div className="bg-white p-4 rounded-xl border border-emerald-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-700">إجمالي {purchaseInvoiceLabel}</p>
            <p className="text-2xl font-bold text-emerald-800 mt-1">{formatEGP(metrics.totalPurchases)}</p>
            <p className="text-xs text-emerald-600 mt-0.5">صافي تكلفة الوارد</p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <ArrowDownLeft className="w-6 h-6" />
          </div>
        </div>

        {/* Discounts Card */}
        <div className="bg-white p-4 rounded-xl border border-amber-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-amber-700">إجمالي الخصومات المسجلة</p>
            <p className="text-2xl font-bold text-amber-800 mt-1">{formatEGP(metrics.totalDiscounts)}</p>
            <p className="text-xs text-amber-600 mt-0.5">خصومات بنود وتجارية</p>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Percent className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Advanced Filter & Search Bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        {/* Row 1: Search & Type Tabs */}
        <div className="flex flex-col lg:flex-row gap-4">
          {/* Search box */}
          <div className="relative flex-1">
            <Search className="absolute start-3.5 top-3 w-5 h-5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث برقم الفاتورة، اسم العميل، اسم المورد، رقم الهاتف، أو الملاحظات..."
              className="w-full ps-11 pe-4 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 focus:bg-white transition"
            />
          </div>

          {/* Type Filter Buttons */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start">
            <button
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                typeFilter === 'all'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الكل ({unifiedInvoices.length})
            </button>
            <button
              onClick={() => setTypeFilter('stock_out')}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                typeFilter === 'stock_out'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>{salesInvoiceLabel} ({unifiedInvoices.filter((i) => i.type === 'stock_out').length})</span>
            </button>
            <button
              onClick={() => setTypeFilter('purchase')}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                typeFilter === 'purchase'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>{purchaseInvoiceLabel} ({unifiedInvoices.filter((i) => i.type === 'purchase').length})</span>
            </button>
            <button
              onClick={() => setTypeFilter('payment')}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
                typeFilter === 'payment'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>الخزينة ({unifiedInvoices.filter((i) => i.type === 'payment').length})</span>
            </button>
          </div>
        </div>

        {/* Row 2: Secondary Dropdowns and Date Filters */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          {/* Payment Status Dropdown */}
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">حالة السداد</label>
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as any)}
              className="w-full text-xs py-2 px-3 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            >
              <option value="all">جميع حالات السداد</option>
              <option value="paid">مسدد / نقدي بالكامل</option>
              <option value="credit">آجل - فلوس لينا أو علينا</option>
              <option value="partial">سداد جزئي</option>
              <option value="overpaid">دفعة زيادة</option>
            </select>
          </div>

          {/* Product Filter Dropdown */}
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">تصفية حسب منتج معين</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full text-xs py-2 px-3 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white truncate"
            >
              <option value="all">جميع المنتجات والأصناف</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} - {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Date Filter Quick Selector */}
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">فترة الفاتورة</label>
            <select
              value={dateFilterMode}
              onChange={(e) => setDateFilterMode(e.target.value as any)}
              className="w-full text-xs py-2 px-3 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            >
              <option value="all">كل الأوقات</option>
              <option value="today">فواتير اليوم</option>
              <option value="week">آخر 7 أيام</option>
              <option value="month">آخر 30 يوم</option>
              <option value="custom">تحديد فترة مخصصة...</option>
            </select>
          </div>

          {/* Date range pickers if 'custom' */}
          {dateFilterMode === 'custom' ? (
            <div className="flex items-center gap-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-0.5">من</label>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="w-full text-xs py-1.5 px-2 rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-0.5">إلى</label>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="w-full text-xs py-1.5 px-2 rounded-lg border border-slate-300 bg-white"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-end">
              <button
                onClick={() => {
                  setSearchTerm('');
                  setTypeFilter('all');
                  setPaymentFilter('all');
                  setSelectedProductId('all');
                  setDateFilterMode('all');
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="w-full py-2 px-3 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
              >
                إعادة ضبط المرشحات
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Invoices Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-slate-800">قائمة الفواتير المحفوظة</h2>
            <span className="px-2 py-0.5 text-xs font-semibold bg-indigo-50 text-indigo-700 rounded-full">
              {filteredInvoices.length} فاتورة
            </span>
          </div>

          <button
            onClick={() => refreshData()}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-16 h-16 mx-auto mb-4 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400">
              <FileText className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-semibold text-slate-700 mb-1">لا توجد فواتير تطابق شروط البحث</h3>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              جرب تغيير كلمة البحث أو إعادة تعيين الفلاتر لعرض كافة فواتير التوريد والصرف المسجلة.
            </p>
          </div>
        ) : (
          <div className="@container divide-y divide-slate-100 text-xs">
            {filteredInvoices.map((inv) => {
              const isPurchase = inv.type === 'purchase';
              const isPayment = inv.type === 'payment';
              return (
                <article
                  key={inv.id}
                  className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 hover:bg-slate-50/80 transition cursor-pointer @xl:grid-cols-3 @4xl:grid-cols-5"
                  onClick={() => openInvoiceDetails(inv)}
                >
                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">رقم الفاتورة</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-800 text-sm">{inv.invoiceNumber}</span>
                      {(inv.status === 'reversed' || inv.status === 'cancelled') && (
                        <span className="rounded-md border border-danger/30 bg-danger-bg px-1.5 py-0.5 text-[10px] font-bold text-danger-text">معكوس</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-sans">بواسطة: {inv.performedBy}</div>
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">النوع</div>
                    {isPurchase ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        {documentLabel(inv)}
                      </span>
                    ) : isPayment ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                        <DollarSign className="w-3.5 h-3.5" />
                        {documentLabel(inv)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        {documentLabel(inv)}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 wrap-anywhere text-slate-600">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">التاريخ</div>
                    {inv.date ? formatDateArabic(inv.date) : '-'}
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">الطرف (العميل / المورد)</div>
                    <div className="font-semibold text-slate-800">{inv.partyName}</div>
                    {inv.partyPhone && (
                      <div className="text-[11px] text-slate-400 font-mono">{inv.partyPhone}</div>
                    )}
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">الأصناف والقطع</div>
                    <div className="font-medium text-slate-700">{isPayment ? 'حركة مالية' : `${inv.itemsCount} صنف`}</div>
                    <div className="text-[11px] text-slate-400">{isPayment ? 'بدون حركة مخزون' : `${inv.totalPieces} قطعة`}</div>
                  </div>

                  <div className="min-w-0 wrap-anywhere text-slate-600">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">المجموع قبل الخصم</div>
                    {formatEGP(inv.grossSubtotal)}
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">إجمالي الخصم</div>
                    {inv.totalDiscount > 0 ? (
                      <span className="text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded-md">
                        -{formatEGP(inv.totalDiscount)}
                      </span>
                    ) : inv.paymentStatus === 'overpaid' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-violet-100 text-violet-800">
                        دفعة زيادة
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">الصافي النهائي</div>
                    <span className="font-bold text-slate-900 text-sm">{formatEGP(inv.finalTotal)}</span>
                  </div>

                  <div className="min-w-0 wrap-anywhere">
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">حالة السداد</div>
                    {inv.isVoid ? <span className="text-slate-500 font-bold">ملغي</span> : inv.paymentStatus === 'paid' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        مسدد نقدياً
                      </span>
                    ) : inv.paymentStatus === 'credit' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-100 text-rose-800">
                        <Clock className="w-3 h-3" />
                        آجل
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-amber-100 text-amber-800">
                        سداد جزئي
                      </span>
                    )}
                  </div>

                  <div className="col-span-2 border-t border-slate-100 pt-2 @xl:col-span-3 @4xl:col-span-5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openInvoiceDetails(inv);
                        }}
                        className="p-1.5 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                        title="معاينة الفاتورة وطباعتها كـ PDF"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span className="text-xs font-bold">عرض</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDirectExportInvoicePdf(inv);
                        }}
                        disabled={exportingInvoiceId === inv.id}
                        className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-lg transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="تصدير هذه الفاتورة مباشرة إلى PDF"
                      >
                        <Download className={`w-3.5 h-3.5 ${exportingInvoiceId === inv.id ? 'animate-bounce' : ''}`} />
                        <span className="text-xs font-bold">{exportingInvoiceId === inv.id ? 'جاري...' : 'PDF'}</span>
                      </button>
                      {isAdmin && !isPayment && inv.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInvoiceToDelete(inv);
                          }}
                          className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                          title="عكس هذه الفاتورة مع الاحتفاظ بسجلها"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="text-xs font-bold">عكس</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Invoice View Modal */}
      {viewInvoice && (
        <InvoiceViewModal
          invoice={viewInvoice}
          onClose={() => setViewInvoice(null)}
          onDelete={isAdmin && (viewInvoice.data as any).status === 'confirmed' ? (item) => {
            const match = unifiedInvoices.find(u => u.id === item.data.id || u.invoiceNumber === (item.data as any).invoiceNumber) || {
              id: item.data.id,
              invoiceNumber: (item.data as any).invoiceNumber || item.data.id,
              type: item.type === 'purchase' ? 'purchase' : 'stock_out',
              date: (item.data as any).date || (item.data as any).createdAt || '',
              partyName: (item.data as any).supplierName || (item.data as any).customerName || '',
              itemsCount: (item.data as any).items?.length || 0,
              totalPieces: (item.data as any).totalPieces || 0,
              grossSubtotal: (item.data as any).totalGross || 0,
              totalDiscount: (item.data as any).totalDiscounts || 0,
              finalTotal: (item.data as any).netTotal || 0,
              paymentStatus: (item.data as any).paymentStatus || 'paid',
              status: (item.data as any).status || 'completed',
              performedBy: (item.data as any).performedBy || '',
              rawInvoice: item.data,
            };
            setViewInvoice(null);
            setInvoiceToDelete(match as any);
          } : undefined}
          storeName={storeName}
        />
      )}

      {/* Confirm controlled invoice reversal. The posted document remains visible. */}
      {invoiceToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(invoiceToDelete)}
          onClose={() => setInvoiceToDelete(null)}
          onConfirm={handleConfirmDeleteInvoice}
          isLoading={isDeleting}
          confirmText="تأكيد العكس"
          loadingText="جارٍ تسجيل العكس..."
          description="هذا الإجراء لا يحذف التاريخ؛ ينشئ أثراً عكسياً قابلاً للتدقيق ويغيّر حالة المستند إلى معكوس."
          title={`تأكيد عكس ${invoiceToDelete.type === 'purchase' ? purchaseInvoiceLabel : salesInvoiceLabel}`}
          entityName={`الفاتورة رقم ${invoiceToDelete.invoiceNumber} (${invoiceToDelete.partyName})`}
          warningMessage={
            invoiceToDelete.type === 'purchase'
              ? `سيتم إنشاء حركة عكسية لفاتورة المشتريات رقم ${invoiceToDelete.invoiceNumber} وخصم الكميات المستلمة منها (${formatEGP(invoiceToDelete.finalTotal)}). سيبقى المستند الأصلي متاحاً للمراجعة.`
              : `سيتم إنشاء حركة عكسية لفاتورة المبيعات رقم ${invoiceToDelete.invoiceNumber} وإعادة كمياتها (${invoiceToDelete.itemsCount} أصناف) إلى المخزون. سيبقى المستند الأصلي متاحاً للمراجعة.`
          }
        />
      )}
    </PageContainer>
  );
};
