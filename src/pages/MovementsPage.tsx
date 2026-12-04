/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import {
  Search,
  Calendar,
  FileSpreadsheet,
  FileText,
  Plus,
  Eye,
  MoreVertical,
  Layers,
  Receipt,
  Wallet,
  PieChart,
  ArrowDownLeft,
  Truck,
  RotateCcw,
  ClipboardCheck,
  Download,
  X,
} from 'lucide-react';
import { formatDateArabic, formatEGP } from '../utils/inventory';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../types/inventory';
import { Pagination } from '../components/ui/Pagination';
import { Button } from '../components/ui/Button';
import { Badge, BadgeVariant } from '../components/ui/Badge';
import { Select } from '../components/ui/Select';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { getDocumentLabel } from '../domain/documentRegistry';
import { StatCard } from '../components/ui/StatCard';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { EmptyState } from '../components/ui/EmptyState';
import { FilterBar, FilterField } from '../components/ui/FilterBar';

// Unified Movement Record Representation
interface UnifiedMovementRecord {
  id: string;
  movementNumber: string;
  type: 'in' | 'out' | 'return_customer' | 'return_supplier' | 'adjustment';
  date: string;
  timestamp: number;
  companyName: string;
  partyName: string;
  itemsSummary: string;
  itemsCount: number;
  totalPieces: number;
  netTotal: number;
  statusLabel: string;
  statusVariant: 'success' | 'warning' | 'error' | 'brand' | 'neutral';
  rawInvoice?: PurchaseInvoice | StockOutInvoice | InventoryReturn;
}

/**
 * Secondary "status" of a movement (distinct from its type):
 * payment state for invoices, stock disposition for returns, "reconciled" for adjustments.
 */
function getRecordStatus(rec: UnifiedMovementRecord): { label: string; variant: BadgeVariant } {
  const raw = rec.rawInvoice as { paymentStatus?: string; disposition?: string } | undefined;
  if (rec.type === 'in' || rec.type === 'out') {
    if (raw?.paymentStatus === 'credit') return { label: 'آجل', variant: 'warning' };
    if (raw?.paymentStatus === 'partial') return { label: 'سداد جزئي', variant: 'warning' };
    return { label: 'مسدد', variant: 'success' };
  }
  if (rec.type === 'return_customer' || rec.type === 'return_supplier') {
    if (raw?.disposition === 'damaged') return { label: 'تالف', variant: 'error' };
    if (raw?.disposition === 'quarantine') return { label: 'تحت الفحص', variant: 'warning' };
    return { label: 'صالح للبيع', variant: 'success' };
  }
  return { label: 'تمت التسوية', variant: 'neutral' };
}

export const MovementsPage: React.FC = () => {
  const {
    movements,
    purchaseInvoices,
    stockOutInvoices,
    returns,
    companies,
    products,
    storeName,
    showToast,
  } = useInventory();
  const { navigate } = useRouter();

  // Filters State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCompany, setSelectedCompany] = useState('all');
  const [selectedType, setSelectedType] = useState<'all' | 'in' | 'out' | 'return'>('all');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Active Action Menu (for row more options)
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  // Printable Invoice Viewer Modal
  const [viewingInvoice, setViewingInvoice] = useState<PrintableInvoice | null>(null);

  const datePickerRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (datePickerRef.current && !datePickerRef.current.contains(e.target as Node)) {
        setIsDatePickerOpen(false);
      }
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setIsAddMenuOpen(false);
      }
      if (activeMenuId && !(e.target as HTMLElement).closest('.row-action-menu')) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [activeMenuId]);

  // Product Company Resolver Map
  const productCompanyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const comp = p.brand || p.supplierName || 'عام';
      map.set(p.id, comp);
      map.set(p.name.trim().toLowerCase(), comp);
      map.set(p.code.trim().toLowerCase(), comp);
    }
    return map;
  }, [products]);

  // Aggregate Unified Movement Records
  const allRecords = useMemo(() => {
    const records: UnifiedMovementRecord[] = [];

    // 1. Purchase Invoices (استلام)
    for (const pi of purchaseInvoices) {
      const items = pi.items || [];
      const itemsSummary = items.map(it => it.productName).filter(Boolean).join('، ') || 'أصناف متنوعة';
      const totalPieces = pi.totalPieces || items.reduce((sum, it) => sum + (it.pieces || it.quantity || 0), 0);

      records.push({
        id: `pur-${pi.id}`,
        movementNumber: pi.invoiceNumber || `IW-REC-${pi.id.slice(0, 8)}`,
        type: 'in',
        date: pi.date || pi.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        timestamp: new Date(pi.createdAt || pi.date).getTime() || Date.now(),
        companyName: pi.supplierName || 'شركة توريد',
        partyName: pi.delegateName || pi.supplierName || 'المورد',
        itemsSummary,
        itemsCount: items.length,
        totalPieces,
        netTotal: pi.netTotal || 0,
        statusLabel: 'استلام',
        statusVariant: 'success',
        rawInvoice: pi,
      });
    }

    // 2. Stock Out Invoices (صرف)
    for (const so of stockOutInvoices) {
      const items = so.items || [];
      const itemsSummary = items.map(it => it.productName).filter(Boolean).join('، ') || 'أصناف منصرفة';
      const totalPieces = so.totalPieces || items.reduce((sum, it) => sum + (it.pieces || it.quantity || 0), 0);

      const detectedCompanies = new Set<string>();
      for (const it of items) {
        const comp = productCompanyMap.get(it.productId) || productCompanyMap.get(it.productName.trim().toLowerCase());
        if (comp && comp !== 'عام') detectedCompanies.add(comp);
      }
      const companyLabel = detectedCompanies.size === 1
        ? Array.from(detectedCompanies)[0]
        : detectedCompanies.size > 1
        ? `متعدد (${detectedCompanies.size})`
        : 'الشركة العامة';

      records.push({
        id: `out-${so.id}`,
        movementNumber: so.invoiceNumber || `IW-OUT-${so.id.slice(0, 8)}`,
        type: 'out',
        date: so.date || so.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10),
        timestamp: new Date(so.createdAt || so.date).getTime() || Date.now(),
        companyName: companyLabel,
        partyName: so.customerName || 'عميل / سوبرماركت',
        itemsSummary,
        itemsCount: items.length,
        totalPieces,
        netTotal: so.finalTotal ?? so.netTotal ?? 0,
        statusLabel: 'صرف',
        statusVariant: 'brand',
        rawInvoice: so,
      });
    }

    // 3. Returns (مرتجعات)
    for (const ret of returns) {
      const isCust = ret.direction === 'customer';
      const comp = productCompanyMap.get(ret.productId) || 'عام';

      records.push({
        id: `ret-${ret.id}`,
        movementNumber: ret.originalReference ? `RET-${ret.originalReference}` : `IW-RET-${ret.id.slice(0, 8)}`,
        type: isCust ? 'return_customer' : 'return_supplier',
        date: ret.timestamp ? ret.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10),
        timestamp: new Date(ret.timestamp).getTime() || Date.now(),
        companyName: comp,
        partyName: ret.party || (isCust ? 'عميل' : 'مورد'),
        itemsSummary: ret.productName,
        itemsCount: 1,
        totalPieces: ret.quantity,
        netTotal: ret.totalRefundAmount || 0,
        statusLabel: isCust ? 'مرتجع عميل' : 'مرتجع مورد',
        statusVariant: 'warning',
        rawInvoice: ret,
      });
    }

    // 4. Inventory Adjustments (تسويات جرد)
    const adjustments = movements.filter(m => m.type === 'adjustment');
    for (const adj of adjustments) {
      const comp = productCompanyMap.get(adj.productId) || 'عام';
      records.push({
        id: `adj-${adj.id}`,
        movementNumber: adj.reference || `IW-ADJ-${adj.id.slice(0, 8)}`,
        type: 'adjustment',
        date: adj.timestamp ? adj.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10),
        timestamp: new Date(adj.timestamp).getTime() || Date.now(),
        companyName: comp,
        partyName: adj.party || 'المخزن الرئيسي (تسوية)',
        itemsSummary: adj.productName,
        itemsCount: 1,
        totalPieces: Math.abs(adj.quantity),
        netTotal: Math.abs(adj.quantity) * (adj.unitCost || 0),
        statusLabel: 'تسوية',
        statusVariant: 'neutral',
      });
    }

    // Sort newest first
    return records.sort((a, b) => b.timestamp - a.timestamp);
  }, [purchaseInvoices, stockOutInvoices, returns, movements, productCompanyMap]);

  // Filtered Records
  const filteredRecords = useMemo(() => {
    return allRecords.filter(rec => {
      // 1. Search filter
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchNumber = rec.movementNumber.toLowerCase().includes(term);
        const matchCompany = rec.companyName.toLowerCase().includes(term);
        const matchParty = rec.partyName.toLowerCase().includes(term);
        const matchItems = rec.itemsSummary.toLowerCase().includes(term);
        if (!matchNumber && !matchCompany && !matchParty && !matchItems) return false;
      }

      // 2. Company filter
      if (selectedCompany !== 'all') {
        if (!rec.companyName.toLowerCase().includes(selectedCompany.toLowerCase())) return false;
      }

      // 3. Movement Type filter
      if (selectedType !== 'all') {
        if (selectedType === 'in' && rec.type !== 'in') return false;
        if (selectedType === 'out' && rec.type !== 'out') return false;
        if (selectedType === 'return' && !rec.type.startsWith('return')) return false;
      }

      // 4. Date Range filter
      if (dateRange.start && rec.date < dateRange.start) return false;
      if (dateRange.end && rec.date > dateRange.end) return false;

      return true;
    });
  }, [allRecords, searchTerm, selectedCompany, selectedType, dateRange]);

  // Summary Metrics
  const summaryStats = useMemo(() => {
    let totalPieces = 0;
    let totalAmount = 0;
    let inCount = 0;
    let outCount = 0;
    let retCount = 0;

    for (const r of filteredRecords) {
      totalPieces += r.totalPieces;
      totalAmount += r.netTotal;
      if (r.type === 'in') inCount++;
      else if (r.type === 'out') outCount++;
      else if (r.type.startsWith('return')) retCount++;
    }

    const totalOps = inCount + outCount + retCount || 1;
    const inPct = Math.round((inCount / totalOps) * 100);
    const outPct = Math.round((outCount / totalOps) * 100);
    const retPct = Math.max(0, 100 - inPct - outPct);

    return {
      invoicesCount: filteredRecords.length,
      totalPieces,
      totalAmount,
      inCount,
      outCount,
      retCount,
      inPct,
      outPct,
      retPct,
    };
  }, [filteredRecords]);

  // Paginated Rows
  const totalPages = Math.ceil(filteredRecords.length / pageSize) || 1;
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, currentPage, pageSize]);

  // Open Invoice in Viewer Modal
  const handleViewInvoice = (rec: UnifiedMovementRecord) => {
    if (!rec.rawInvoice) return;
    if (rec.type === 'in') {
      setViewingInvoice({ type: 'purchase', data: rec.rawInvoice as PurchaseInvoice });
    } else if (rec.type === 'out') {
      setViewingInvoice({ type: 'stock_out', data: rec.rawInvoice as StockOutInvoice });
    } else if (rec.type === 'return_customer') {
      setViewingInvoice({ type: 'customer_return', data: rec.rawInvoice as InventoryReturn });
    } else if (rec.type === 'return_supplier') {
      setViewingInvoice({ type: 'supplier_return', data: rec.rawInvoice as InventoryReturn });
    }
  };

  // Export to Excel / CSV
  const handleExportExcel = () => {
    const headers = [
      'رقم الحركة',
      'النوع',
      'الشركة / المورد',
      'الجهة',
      'الأصناف',
      'الكمية',
      'القيمة (ج.م)',
      'التاريخ',
      'الحالة',
    ];

    const rows = filteredRecords.map(r => [
      `"${r.movementNumber}"`,
      `"${r.statusLabel}"`,
      `"${r.companyName}"`,
      `"${r.partyName.replace(/"/g, '""')}"`,
      `"${r.itemsSummary.replace(/"/g, '""')}"`,
      r.totalPieces,
      r.netTotal.toFixed(2),
      `"${r.date}"`,
      `"${r.statusLabel}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `سجل_حركة_المخزون_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('تم تصدير ملف Excel بنجاح', 'success');
  };

  // Export to PDF
  const handleExportPDF = async () => {
    if (filteredRecords.length === 0) {
      showToast('لا توجد حركات مطابقة للتصدير', 'error');
      return;
    }
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const config: ReportPdfConfig = {
      title: 'سجل حركة المخزون',
      subtitle: 'متابعة جميع حركات المخزون من استلام وصرف ومرتجعات وغيرها',
      badge: 'سجل رسمي معتمد',
      documentNumber: `MOV-${exportDate}`,
      profile: 'AUTO_WIDE',
      metadata: [
        { label: 'تاريخ التقرير', value: new Date().toLocaleDateString('ar-EG-u-nu-latn', { dateStyle: 'full' }) },
        { label: 'المدير المسؤول', value: 'م/ وائل بهنسي' },
        { label: 'الشركة المحددة', value: selectedCompany === 'all' ? 'جميع الشركات' : selectedCompany },
        { label: 'نوع الحركة', value: selectedType === 'all' ? 'الكل' : selectedType === 'in' ? 'استلام' : selectedType === 'out' ? 'صرف' : 'مرتجع' },
        { label: 'عدد الفواتير', value: `${filteredRecords.length}` },
      ],
      summaryCards: [
        { label: 'الفواتير المعروضة', value: `${summaryStats.invoicesCount}`, hint: 'إجمالي العمليات' },
        { label: 'إجمالي قيمة القطع', value: `${summaryStats.totalPieces.toLocaleString('ar-EG-u-nu-latn')} ق`, hint: 'الكمية' },
        { label: 'إجمالي القيمة المالية', value: formatEGP(summaryStats.totalAmount), hint: 'القيمة الإجمالية' },
      ],
      columns: [
        { header: 'رقم الحركة', key: 'inv', align: 'center', width: '16%' },
        { header: 'النوع', key: 'type', align: 'center', width: '10%' },
        { header: 'الشركة / المورد', key: 'comp', align: 'right', width: '18%' },
        { header: 'الأصناف', key: 'items', align: 'right', width: '22%' },
        { header: 'الكمية', key: 'pieces', align: 'center', width: '10%' },
        { header: 'القيمة', key: 'total', align: 'left', width: '12%' },
        { header: 'التاريخ', key: 'date', align: 'center', width: '12%' },
      ],
      rows: filteredRecords.map(r => ({
        inv: r.movementNumber,
        type: r.statusLabel,
        comp: r.companyName,
        items: r.itemsSummary,
        pieces: `${r.totalPieces.toLocaleString('ar-EG-u-nu-latn')} قطعة`,
        total: formatEGP(r.netTotal),
        date: formatDateArabic(r.date),
      })),
      signatures: [
        { role: 'مسؤول الحركة والاستلام', name: 'أحمد محمود' },
        { role: 'المراجع المالي', name: 'سامح فؤاد' },
        { role: 'المشرف العام', name: 'م/ وائل بهنسي' },
      ],
      footerNote: 'تم إصدار التقرير من نظام V-Inventory لإدارة المخازن · AI Village 2026',
    };

    try {
      await exportReportPdf(config, `سجل_حركة_المخزون_${exportDate}.pdf`);
      showToast('تم تصدير ملف PDF بنجاح', 'success');
    } catch {
      printCustomReportPdf(config);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <PageContainer>
      {/* 1. Page header: one primary action, two secondary */}
      <PageHeader
        title={getDocumentLabel('stock_ledger')}
        description="متابعة جميع حركات المخزون من استلام وصرف ومرتجعات وغيرها"
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={handleExportPDF}
              isLoading={isExportingPdf}
              icon={<FileText className="size-4 text-danger-text" aria-hidden="true" />}
            >
              تصدير PDF
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={handleExportExcel}
              icon={<FileSpreadsheet className="size-4 text-success-text" aria-hidden="true" />}
            >
              تصدير Excel
            </Button>

            <div className="relative" ref={addMenuRef}>
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsAddMenuOpen(prev => !prev)}
                aria-haspopup="menu"
                aria-expanded={isAddMenuOpen}
                icon={<Plus className="size-4" aria-hidden="true" />}
              >
                إضافة حركة
              </Button>

              {isAddMenuOpen && (
                <div
                  role="menu"
                  className="absolute end-0 z-50 mt-2 w-56 rounded-xl border border-border-default bg-white p-1.5 text-start shadow-md"
                >
                  {[
                    { to: '/stock-in', label: 'إذن استلام بضاعة (وارد)', icon: <ArrowDownLeft className="size-4 text-success-text" /> },
                    { to: '/quick-sell', label: 'إذن صرف وتوريد (صادر)', icon: <Truck className="size-4 text-info" /> },
                    { to: '/smart-returns', label: 'تسجيل مرتجع ذكي', icon: <RotateCcw className="size-4 text-warning-text" /> },
                    { to: '/inventory-audit', label: 'تسوية جرد ومطابقة', icon: <ClipboardCheck className="size-4 text-text-muted" /> },
                  ].map(item => (
                    <button
                      key={item.to}
                      role="menuitem"
                      onClick={() => {
                        setIsAddMenuOpen(false);
                        navigate(item.to);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-text-heading transition-colors hover:bg-surface-muted"
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        }
      />

      {/* 2. Filters: one toolbar (search · company · period · type) */}
      <FilterBar>
        <FilterField label="بحث" span={4} htmlFor="mov-search">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-subtle" aria-hidden="true" />
            <input
              id="mov-search"
              type="search"
              value={searchTerm}
              onChange={e => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="رقم الحركة أو الصنف أو المورد…"
              className="h-10 w-full rounded-lg border border-border-default bg-white pe-9 ps-9 text-sm text-text-heading placeholder:text-text-subtle transition-colors focus:border-info focus:outline-none focus:ring-1 focus:ring-info"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                aria-label="مسح البحث"
                className="absolute end-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-text-muted hover:text-text-heading"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </FilterField>

        <FilterField label="الشركة / المورد" span={3} htmlFor="mov-company">
          <Select
            id="mov-company"
            value={selectedCompany}
            onChange={e => {
              setSelectedCompany(e.target.value);
              setCurrentPage(1);
            }}
            className="h-10 rounded-lg text-sm"
          >
            <option value="all">جميع الشركات</option>
            {companies.map(c => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>
        </FilterField>

        <FilterField label="الفترة الزمنية" span={2} className="relative">
          <div className="relative" ref={datePickerRef}>
            <button
              type="button"
              onClick={() => setIsDatePickerOpen(prev => !prev)}
              aria-haspopup="dialog"
              aria-expanded={isDatePickerOpen}
              className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border-default bg-white px-3 text-sm text-text-heading transition-colors hover:bg-surface-muted focus:border-info focus:outline-none"
            >
              <span className={`truncate tabular-nums ${dateRange.start || dateRange.end ? '' : 'text-text-subtle'}`}>
                {dateRange.start || dateRange.end
                  ? `${dateRange.start || '…'} → ${dateRange.end || '…'}`
                  : 'من تاريخ - إلى تاريخ'}
              </span>
              <Calendar className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            </button>

            {isDatePickerOpen && (
              <div
                role="dialog"
                aria-label="اختيار الفترة الزمنية"
                className="absolute end-0 top-full z-40 mt-2 w-72 rounded-xl border border-border-default bg-white p-4 text-start shadow-md"
              >
                <div className="flex flex-col gap-3">
                  {(['start', 'end'] as const).map(key => (
                    <div key={key} className="flex flex-col gap-1">
                      <label htmlFor={`mov-date-${key}`} className="text-xs font-medium text-text-muted">
                        {key === 'start' ? 'من تاريخ' : 'إلى تاريخ'}
                      </label>
                      <input
                        id={`mov-date-${key}`}
                        type="date"
                        value={dateRange[key]}
                        onChange={e => {
                          setDateRange(prev => ({ ...prev, [key]: e.target.value }));
                          setCurrentPage(1);
                        }}
                        className="h-9 w-full rounded-lg border border-border-default bg-white px-2 text-sm tabular-nums text-text-heading focus:border-info focus:outline-none"
                      />
                    </div>
                  ))}
                  <div className="flex items-center justify-between border-t border-border-default pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setDateRange({ start: '', end: '' });
                        setIsDatePickerOpen(false);
                        setCurrentPage(1);
                      }}
                      className="cursor-pointer text-xs font-medium text-danger-text hover:underline"
                    >
                      إعادة تعيين
                    </button>
                    <Button size="sm" onClick={() => setIsDatePickerOpen(false)}>
                      تطبيق
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </FilterField>

        <FilterField label="نوع الحركة" span={3}>
          <SegmentedControl
            ariaLabel="نوع الحركة"
            value={selectedType}
            onChange={v => {
              setSelectedType(v);
              setCurrentPage(1);
            }}
            options={[
              { value: 'all', label: 'الكل' },
              { value: 'in', label: 'استلام' },
              { value: 'out', label: 'صرف' },
              { value: 'return', label: 'مرتجع' },
            ]}
          />
        </FilterField>
      </FilterBar>

      {/* 3. Summary: plain metrics + distribution */}
      <section aria-label="ملخص الحركات" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="الفواتير المعروضة"
          value={summaryStats.invoicesCount}
          icon={<Receipt className="size-5 stroke-[1.75]" aria-hidden="true" />}
          iconBg="bg-info-bg text-info"
        />
        <StatCard
          label="إجمالي قيمة القطع"
          value={summaryStats.totalPieces.toLocaleString('ar-EG-u-nu-latn')}
          unit="ق"
          icon={<Layers className="size-5 stroke-[1.75]" aria-hidden="true" />}
          iconBg="bg-info-bg text-info"
        />
        <StatCard
          label="إجمالي القيمة المالية"
          value={summaryStats.totalAmount.toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 0 })}
          unit="ج.م"
          icon={<Wallet className="size-5 stroke-[1.75]" aria-hidden="true" />}
          iconBg="bg-success-bg text-success-text"
        />
        <div className="flex flex-col justify-between rounded-2xl border border-border-default bg-white p-4 shadow-[0_1px_3px_rgba(21,29,59,0.02)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-text-muted">توزيع العمليات</span>
            <div className="size-8 rounded-lg bg-warning-bg flex items-center justify-center text-warning-text">
              <PieChart className="size-4 stroke-[1.75]" aria-hidden="true" />
            </div>
          </div>
          <div
            className="mt-1 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-surface-muted"
            role="img"
            aria-label={`${summaryStats.inCount} استلام، ${summaryStats.outCount} صرف، ${summaryStats.retCount} مرتجع`}
          >
            {summaryStats.inCount > 0 && <div className="h-full bg-success transition-all duration-300" style={{ width: `${summaryStats.inPct}%` }} />}
            {summaryStats.outCount > 0 && <div className="h-full bg-info transition-all duration-300" style={{ width: `${summaryStats.outPct}%` }} />}
            {summaryStats.retCount > 0 && <div className="h-full bg-warning transition-all duration-300" style={{ width: `${summaryStats.retPct}%` }} />}
          </div>
          <ul className="flex items-center justify-between text-xs tabular-nums text-text-muted font-medium mt-2">
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-success" />{summaryStats.inCount} استلام</li>
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-info" />{summaryStats.outCount} صرف</li>
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-warning" />{summaryStats.retCount} مرتجع</li>
          </ul>
        </div>
      </section>

      {/* 4. Movement table */}
      <section className="overflow-hidden rounded-xl border border-border-default bg-white shadow-xs">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[920px] text-start text-sm">
            <caption className="sr-only">سجل حركات المخزون</caption>
            <thead className="border-b border-border-default bg-surface-muted text-xs text-text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 text-start font-medium">رقم الحركة</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">النوع</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">الشركة / المورد</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">الأصناف</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">الكمية</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">القيمة</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">التاريخ</th>
                <th scope="col" className="px-4 py-3 text-center font-medium">الحالة</th>
                <th scope="col" className="px-4 py-3 text-center font-medium">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default/70 text-text-heading">
              {paginatedRecords.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyState
                      icon={<Search className="size-6" aria-hidden="true" />}
                      title="لا توجد حركات مطابقة"
                      description="جرّب تغيير كلمات البحث أو الفترة الزمنية، أو أضف حركة جديدة."
                      action={
                        (searchTerm || selectedCompany !== 'all' || selectedType !== 'all' || dateRange.start || dateRange.end) ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setSearchTerm('');
                              setSelectedCompany('all');
                              setSelectedType('all');
                              setDateRange({ start: '', end: '' });
                              setCurrentPage(1);
                            }}
                          >
                            مسح كل الفلاتر
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                paginatedRecords.map(rec => {
                  const status = getRecordStatus(rec);
                  return (
                    <tr key={rec.id} className="h-14 transition-colors hover:bg-surface-muted/70">
                      <td className="px-4 py-2 font-medium">
                        <span className="ltr-id text-xs">{rec.movementNumber}</span>
                      </td>
                      <td className="px-4 py-2">
                        <Badge variant={rec.statusVariant}>{rec.statusLabel}</Badge>
                      </td>
                      <td className="px-4 py-2">{rec.companyName}</td>
                      <td className="max-w-[220px] truncate px-4 py-2" title={rec.itemsSummary}>
                        {rec.itemsSummary}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 tabular-nums">
                        {rec.totalPieces.toLocaleString('ar-EG-u-nu-latn')} <span className="text-xs text-text-muted">قطعة</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 font-medium tabular-nums">
                        {rec.netTotal.toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 })}{' '}
                        <span className="text-xs font-normal text-text-muted">ج.م</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-text-muted tabular-nums">
                        {formatDateArabic(rec.date)}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </td>
                      <td className="px-4 py-2">
                        <div className="row-action-menu relative flex items-center justify-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleViewInvoice(rec)}
                            disabled={!rec.rawInvoice}
                            title="عرض المستند"
                            icon={<Eye className="size-4 text-info" aria-hidden="true" />}
                          >
                            عرض
                          </Button>
                          <button
                            type="button"
                            onClick={() => setActiveMenuId(activeMenuId === rec.id ? null : rec.id)}
                            aria-haspopup="menu"
                            aria-expanded={activeMenuId === rec.id}
                            aria-label="المزيد من الإجراءات"
                            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border-default bg-white text-text-muted transition-colors hover:bg-surface-muted hover:text-text-heading"
                          >
                            <MoreVertical className="size-4" aria-hidden="true" />
                          </button>

                          {activeMenuId === rec.id && (
                            <div
                              role="menu"
                              className="absolute end-0 top-full z-30 mt-1 w-48 rounded-xl border border-border-default bg-white p-1 text-start shadow-md"
                            >
                              {rec.rawInvoice && (
                                <button
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveMenuId(null);
                                    handleViewInvoice(rec);
                                  }}
                                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-surface-muted"
                                >
                                  <Eye className="size-4 text-info" aria-hidden="true" />
                                  <span>معاينة المستند</span>
                                </button>
                              )}
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setActiveMenuId(null);
                                  handleExportPDF();
                                }}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-surface-muted"
                              >
                                <Download className="size-4 text-text-muted" aria-hidden="true" />
                                <span>تصدير السجل الحالي</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Movement Cards */}
        <div className="md:hidden p-3 space-y-3">
          {paginatedRecords.length === 0 ? (
            <EmptyState
              icon={<Search className="size-6" aria-hidden="true" />}
              title="لا توجد حركات مطابقة"
              description="جرّب تغيير كلمات البحث أو الفترة الزمنية، أو أضف حركة جديدة."
              action={
                (searchTerm || selectedCompany !== 'all' || selectedType !== 'all' || dateRange.start || dateRange.end) ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedCompany('all');
                      setSelectedType('all');
                      setDateRange({ start: '', end: '' });
                      setCurrentPage(1);
                    }}
                  >
                    مسح كل الفلاتر
                  </Button>
                ) : undefined
              }
            />
          ) : (
            paginatedRecords.map(rec => {
              const status = getRecordStatus(rec);
              return (
                <div
                  key={rec.id}
                  className="p-3.5 bg-white rounded-2xl border border-border-default shadow-2xs space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="ltr-id text-xs font-mono font-bold text-info">
                      {rec.movementNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={rec.statusVariant}>{rec.statusLabel}</Badge>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-text-heading">{rec.companyName}</span>
                    <span className="text-text-muted font-mono text-[11px]">{formatDateArabic(rec.date)}</span>
                  </div>

                  {rec.itemsSummary && (
                    <p className="text-xs text-text-muted line-clamp-2 bg-surface-muted p-2 rounded-xl border border-border-default">
                      {rec.itemsSummary}
                    </p>
                  )}

                  <div className="p-2.5 bg-surface-muted rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="text-[10px] text-text-muted block">الكمية:</span>
                      <span className="font-bold text-text-heading tabular-nums">
                        {rec.totalPieces.toLocaleString('ar-EG-u-nu-latn')} قطعة
                      </span>
                    </div>
                    <div className="text-end">
                      <span className="text-[10px] text-text-muted block">القيمة الإجمالية:</span>
                      <span className="font-bold font-mono text-info text-sm tabular-nums">
                        {rec.netTotal.toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 })} ج.م
                      </span>
                    </div>
                  </div>

                  <div className="pt-1 flex items-center gap-2">
                    {rec.rawInvoice && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleViewInvoice(rec)}
                        className="flex-1 min-h-[40px] justify-center"
                        icon={<Eye className="size-4 text-info" aria-hidden="true" />}
                      >
                        عرض المستند
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredRecords.length}
          pageSize={pageSize}
          onPageChange={page => setCurrentPage(page)}
          onPageSizeChange={size => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          pageSizeOptions={[5, 10, 20, 50]}
        />
      </section>

      {/* Printable Invoice Viewer Modal */}
      {viewingInvoice && (
        <InvoiceViewModal
          invoice={viewingInvoice}
          onClose={() => setViewingInvoice(null)}
          storeName={storeName}
        />
      )}
    </PageContainer>
  );
};
