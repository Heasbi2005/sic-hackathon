import { earliestRemainingExpiry } from '../utils/expiry';
import {stockExpiryFlags} from '../utils/dashboard';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Pagination } from '../components/ui/Pagination';
import {
  Boxes,
  Plus,
  Search,
  Filter,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Download,
  AlertTriangle,
  Eye,
  Edit2,
  Barcode as BarcodeIcon,
  Layers,
  ChevronLeft,
  Clock,
  Printer,
  Archive,
  ArchiveRestore,
  LayoutGrid,
  List,
  MoreVertical,
  CheckCircle2,
  X,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  Package,
  TrendingUp,
} from 'lucide-react';
import { History } from 'lucide-react';
import { formatEGP } from '../utils/inventory';
import { calculateShelfLifeStatus, toCartonsAndPieces } from '../utils/financialEngine';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { Product } from '../types/inventory';

// Show the stored identifier; decorative bars must not pretend to be a scannable barcode.
const BarcodeGraphic: React.FC<{ code: string; className?: string }> = ({ code, className = '' }) => (
  <span dir="ltr" className={`block truncate text-center font-mono text-xs text-slate-600 ${className}`}>{code || 'لا يوجد باركود'}</span>
);

// Segmented Stock Health Bar matching Reference Screenshot
const StockSegmentsBar: React.FC<{ current: number; minLimit: number }> = ({ current, minLimit }) => {
  const totalSegments = 12;
  const target = Math.max(minLimit * 2, 20);
  const ratio = Math.min(1, Math.max(0, current / target));
  const activeSegments = current <= 0 ? 0 : Math.max(1, Math.round(ratio * totalSegments));

  const isOut = current <= 0;
  const isLow = current <= minLimit;

  return (
    <div className="flex items-center gap-1 w-full my-2">
      {Array.from({ length: totalSegments }).map((_, i) => {
        const isActive = i < activeSegments;
        let color = 'bg-slate-200';
        if (isActive) {
          if (isOut) color = 'bg-rose-500';
          else if (isLow) color = 'bg-amber-500';
          else color = 'bg-emerald-500';
        }
        return (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${color}`}
          />
        );
      })}
    </div>
  );
};

type ViewMode = 'cards' | 'table';
type SortOption = 'newest' | 'name' | 'quantity_asc' | 'quantity_desc' | 'price_desc' | 'margin_desc';

export const InventoryPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    expiryAlertDays,
    searchTerm,
    setSearchTerm,
    stats,
    reorderAlerts,
    setProductArchived,
    showToast,
  } = useInventory();
  const { navigate, params } = useRouter();
  const isAdmin = currentUser?.role === 'admin';

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<
    'all' | 'available' | 'low' | 'out' | 'expiring' | 'expired' | 'damaged' | 'archived'
  >(() => { const status = new URLSearchParams(window.location.search).get('status'); return ['low','out','expiring','expired','damaged'].includes(status || '') ? status as 'low'|'out'|'expiring'|'expired'|'damaged' : 'all'; });
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  
  // View mode initialized from localStorage (default: cards)
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('v_inventory_view_mode');
    return (saved === 'table' || saved === 'cards') ? saved : 'cards';
  });

  const [activeMenuProductId, setActiveMenuProductId] = useState<string | null>(null);
  const [productToChangeStatus, setProductToChangeStatus] = useState<Product | null>(null);
  const [isChangingStatus, setIsChangingStatus] = useState(false);

  // Close context menu on outside click
  useEffect(() => {
    const handleOutsideClick = () => setActiveMenuProductId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const handleToggleViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('v_inventory_view_mode', mode);
  };

  const handleConfirmProductStatus = async () => {
    if (!productToChangeStatus) return;
    setIsChangingStatus(true);
    try {
      await setProductArchived(productToChangeStatus.id, !productToChangeStatus.isArchived);
    } finally {
      setIsChangingStatus(false);
      setProductToChangeStatus(null);
    }
  };

  // React to query params (e.g. ?filter=low from header or dashboard banner)
  useEffect(() => {
    if (params.filter === 'low' || params.filter === 'reorder') {
      setStockStatusFilter('low');
    } else if (params.filter === 'expiring') {
      setStockStatusFilter('expiring');
    }
  }, [params.filter]);

  // Categories list
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  // Brands list
  const brands = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set);
  }, [products]);

  // Filtered & sorted products
  const filteredProducts = useMemo(() => {
    const list = products.filter(p => {
      if (stockStatusFilter === 'archived') return Boolean(p.isArchived);
      if (p.isArchived) return false;
      // Search term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase().trim();
        const matchName = p.name.toLowerCase().includes(query);
        const matchCode = p.code.toLowerCase().includes(query);
        const matchBarcode = p.barcode ? p.barcode.toLowerCase().includes(query) : false;
        const matchAdditional = Array.isArray(p.additionalBarcodes) && p.additionalBarcodes.some(b => b.toLowerCase().includes(query));
        const matchBrand = p.brand ? p.brand.toLowerCase().includes(query) : false;
        if (!matchName && !matchCode && !matchBarcode && !matchAdditional && !matchBrand) {
          return false;
        }
      }

      // Category
      if (selectedCategory !== 'all' && p.category !== selectedCategory) {
        return false;
      }

      // Brand
      if (selectedBrand !== 'all' && p.brand !== selectedBrand) {
        return false;
      }

      // Stock status filter
      if (stockStatusFilter === 'available' && p.quantity <= p.minStockLimit) {
        return false;
      }
      if (stockStatusFilter === 'low' && (p.quantity > p.minStockLimit || p.quantity === 0)) {
        return false;
      }
      if (stockStatusFilter === 'out' && p.quantity > 0) {
        return false;
      }
      if (stockStatusFilter === 'damaged' && (!p.damagedQuantity || p.damagedQuantity <= 0)) {
        return false;
      }
      if (stockStatusFilter === 'expired' && !stockExpiryFlags(p,undefined,expiryAlertDays).past) return false;
      if (stockStatusFilter === 'expiring' && !stockExpiryFlags(p,undefined,expiryAlertDays).soon) return false;

      return true;
    });

    // Sorting
    return list.sort((a, b) => {
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, 'ar');
      }
      if (sortBy === 'quantity_asc') {
        return a.quantity - b.quantity;
      }
      if (sortBy === 'quantity_desc') {
        return b.quantity - a.quantity;
      }
      if (sortBy === 'price_desc') {
        const priceA = a.salePrice || a.wholesalePrice || 0;
        const priceB = b.salePrice || b.wholesalePrice || 0;
        return priceB - priceA;
      }
      if (sortBy === 'margin_desc') {
        const marginA = a.costPrice > 0 ? ((a.salePrice - a.costPrice) / a.salePrice) * 100 : 0;
        const marginB = b.costPrice > 0 ? ((b.salePrice - b.costPrice) / b.salePrice) * 100 : 0;
        return marginB - marginA;
      }
      // 'newest' default: by createdAt or id
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [products, searchTerm, selectedCategory, selectedBrand, stockStatusFilter, expiryAlertDays, sortBy]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 24;
  useEffect(()=>setCurrentPage(1),[searchTerm,selectedCategory,selectedBrand,stockStatusFilter,sortBy]);
  const safePage=Math.min(currentPage,Math.max(1,Math.ceil(filteredProducts.length/pageSize)));
  const visibleProducts=filteredProducts.slice((safePage-1)*pageSize,safePage*pageSize);

  // Export CSV
  const handleExportCSV = () => {
    const headers = [
      'اسم الصنف',
      'كود SKU',
      'الباركود',
      'الماركة',
      'التصنيف',
      'الرصيد المتاح',
      'التالف',
      'الوحدة',
      'القطع بالكرتونة',
      'سعر التكلفة',
      'سعر البيع/الجملة',
      'المورد',
    ];
    const rows = filteredProducts.map(p => [
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.code}"`,
      `"${p.barcode || ''}"`,
      `"${p.brand || ''}"`,
      `"${p.category}"`,
      p.quantity,
      p.damagedQuantity || 0,
      `"${p.unit}"`,
      p.piecesPerCarton || 24,
      p.costPrice,
      p.wholesalePrice || p.salePrice,
      `"${p.supplierName || ''}"`,
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `مخزون_المنتجات_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export PDF Report
  const handleExportPdf = async () => {
    if (filteredProducts.length === 0) {
      showToast('لا توجد أصناف مطابقة للتصدير', 'error');
      return;
    }
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const totalPieces = filteredProducts.reduce((sum, p) => sum + p.quantity, 0);
    const totalDamaged = filteredProducts.reduce((sum, p) => sum + (p.damagedQuantity || 0), 0);
    const totalCostValuation = filteredProducts.reduce((sum, p) => sum + p.quantity * p.costPrice, 0);
    const totalSaleValuation = filteredProducts.reduce(
      (sum, p) => sum + p.quantity * (p.wholesalePrice || p.salePrice),
      0
    );

    const config: ReportPdfConfig = {
      title: 'تقرير جرد وتقييم أرصدة الأصناف',
      subtitle: 'نظام Hesabi لإدارة المخازن والمبيعات',
      profile: 'AUTO_WIDE',
      badge: 'تقرير جرد رسمي معتمد',
      documentNumber: `STOCK-AUDIT-${exportDate}`,
      metadata: [
        {
          label: 'تاريخ وساعة التقرير',
          value: new Date().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'full', timeStyle: 'short' }),
        },
        { label: 'المستخدم المستخرج', value: currentUser?.fullName || 'المدير العام' },
        { label: 'التصنيف المحدد', value: selectedCategory === 'all' ? 'جميع التصنيفات' : selectedCategory },
        { label: 'عدد الأصناف المشمولة', value: `${filteredProducts.length} صنف` },
      ],
      summaryCards: [
        { label: 'إجمالي الأصناف', value: `${filteredProducts.length} صنف`, hint: 'أصناف معروضة ومطابقة' },
        {
          label: 'إجمالي الرصيد الفعلي',
          value: `${totalPieces.toLocaleString('ar-EG-u-nu-latn')} قطعة`,
          hint: 'الرصيد المتاح للبيع والصرف',
        },
        {
          label: 'إجمالي التالف/المرتجع',
          value: `${totalDamaged.toLocaleString('ar-EG-u-nu-latn')} قطعة`,
          hint: 'مستبعد من الصرف',
        },
        { label: 'تقييم المخزون بمتوسط التكلفة', value: formatEGP(totalCostValuation), hint: 'رأس المال المستثمر' },
        { label: 'قيمة المخزون بسعر البيع', value: formatEGP(totalSaleValuation), hint: 'القيمة البيعية المتوقعة' },
      ],
      columns: [
        { header: 'كود SKU', key: 'sku', align: 'center', width: '12%' },
        { header: 'اسم الصنف والمواصفة', key: 'name', align: 'right', width: '26%' },
        { header: 'التصنيف والماركة', key: 'cat', align: 'right', width: '14%' },
        { header: 'الرصيد المتاح', key: 'stock', align: 'center', width: '14%' },
        { header: 'سعر التكلفة', key: 'cost', align: 'left', width: '11%' },
        { header: 'سعر البيع', key: 'sale', align: 'left', width: '11%' },
        { header: 'إجمالي التكلفة', key: 'totalCost', align: 'left', width: '12%' },
      ],
      rows: filteredProducts.map(p => {
        const { cartons, loosePieces } = toCartonsAndPieces(p.quantity, p.piecesPerCarton);
        const cartonText =
          cartons > 0
            ? `${cartons} كرتونة` + (loosePieces > 0 ? ` و ${loosePieces} ق` : '')
            : `${p.quantity} قطعة`;
        return {
          sku: p.code,
          name: p.name + (p.barcode ? ` (${p.barcode})` : ''),
          cat: `${p.category} · ${p.brand || 'عام'}`,
          stock: `${cartonText} (${p.quantity} ق)`,
          cost: formatEGP(p.costPrice),
          sale: formatEGP(p.wholesalePrice || p.salePrice),
          totalCost: formatEGP(p.quantity * p.costPrice),
        };
      }),
      signatures: [
        { role: 'أمين المخزن والمستودع', name: 'أمين المستودع' },
        { role: 'المشرف العام والمدير التنفيذي', name: 'المدير العام' },
      ],
      footerNote: 'تم إصدار هذا التقرير آلياً عبر نظام Hesabi لإدارة المخازن والمبيعات · 2026',
    };

    try {
      await exportReportPdf(config, `تقرير_جرد_المخزون_${exportDate}.pdf`);
      showToast('تم تصدير تقرير المخزون كملف PDF بنجاح');
    } catch (err) {
      console.error('Inventory report PDF export failed:', err);
      showToast('تعذر تصدير ملف PDF، جاري فتح الطباعة', 'info');
      printCustomReportPdf(config);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <PageContainer>
      {/* 1. Header Section */}
      <PageHeader
        title="المخزون والمنتجات"
        description="إدارة الكتالوج، الباركود، الكراتين والقطع، والتسعير"
        badge={
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-surface-muted text-text-muted border border-border-default">
              {products.length} أصناف
            </span>
            {stats.lowStockCount > 0 && (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-warning-bg text-warning-text border border-warning/30 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-warning-text" />
                {stats.lowStockCount} منخفض
              </span>
            )}
          </div>
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap self-stretch sm:self-auto">
            {isAdmin && (
              <Button
                variant="primary"
                onClick={() => navigate('/products/new')}
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>منتج جديد</span>
              </Button>
            )}

            <Button
              variant="secondary"
              onClick={() => navigate('/inventory-audit')}
              title="تسوية جرد أو خصم"
            >
              <SlidersHorizontal className="w-4 h-4 text-text-muted" />
              <span>تسوية وجرد</span>
            </Button>

            <Button
              variant="secondary"
              onClick={() => navigate('/movements')}
              title="سجل حركات الدخول والخروج لكل منتج"
            >
              <History className="w-4 h-4 text-text-muted" />
              <span>سجل الحركات</span>
            </Button>

            <Button
              variant="secondary"
              onClick={handleExportCSV}
              title="تصدير كملف إكسيل CSV"
            >
              <FileSpreadsheet className="w-4 h-4 text-success-text" />
              <span>تصدير Excel</span>
            </Button>

            <Button
              variant="secondary"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              title="تصدير تقرير جرد رسمي معتمد PDF"
            >
              <FileText className="w-4 h-4 text-info" />
              <span>{isExportingPdf ? 'جاري التصدير...' : 'تقرير PDF'}</span>
            </Button>
          </div>
        }
      />

      {/* 2. Toolbar matching Reference (Search, Category, Sort, Status Tabs, View Mode) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-4">
        {/* Row 1: Search + Category + Sort + View Mode */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          
          {/* Search Input */}
          <div className="relative flex-1">
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="ابحث بالاسم أو الباركود أو كود SKU..."
              className="w-full pe-4 ps-11 py-2.5 text-xs sm:text-sm bg-surface-muted border border-border-default rounded-xl focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-focus-ring"
            />
            <Search className="w-4 h-4 text-text-subtle absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none stroke-[2.2]" />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-text-muted hover:text-text-heading px-2 py-0.5 bg-surface-muted hover:bg-border-default rounded-md"
              >
                مسح
              </button>
            )}
          </div>

          {/* Category Dropdown */}
          <div className="w-full md:w-44">
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              aria-label="تصفية حسب التصنيف"
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">كل التصنيفات</option>
              {categories.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* Sort Dropdown */}
          <div className="w-full md:w-44">
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              aria-label="ترتيب المنتجات"
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="newest">الأحدث أولاً</option>
              <option value="name">الاسم (أ-ي)</option>
              <option value="quantity_asc">الكمية (الأقل أولاً)</option>
              <option value="quantity_desc">الكمية (الأعلى أولاً)</option>
              <option value="price_desc">السعر (الأعلى أولاً)</option>
              <option value="margin_desc">أعلى هامش ربح</option>
            </select>
          </div>

          {/* View Mode Toggle: Grid / Cards vs Table / List */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-end md:self-auto">
            <button
              onClick={() => handleToggleViewMode('cards')}
              className={`p-2 rounded-lg transition-all cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-emerald-700 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="عرض شبكة الكروت"
            >
              <LayoutGrid className="w-4 h-4 stroke-[2.2]" />
            </button>
            <button
              onClick={() => handleToggleViewMode('table')}
              className={`p-2 rounded-lg transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-emerald-700 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              title="عرض الجدول المنظم"
            >
              <List className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>

        </div>

        {/* Row 2: Status Filter Chips matching Reference */}
        <div className="flex items-center gap-2 pt-3 border-t border-slate-100 text-xs overflow-x-auto no-scrollbar pb-1">
          
          <button
            onClick={() => setStockStatusFilter('all')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
              stockStatusFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            الكل ({products.filter(product => !product.isArchived).length})
          </button>

          <button
            onClick={() => setStockStatusFilter('available')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
              stockStatusFilter === 'available'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/80'
            }`}
          >
            متوفر
          </button>

          <button
            onClick={() => setStockStatusFilter('low')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 flex items-center gap-1 ${
              stockStatusFilter === 'low'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>منخفض فقط ({stats.lowStockCount})</span>
          </button>

          <button
            onClick={() => setStockStatusFilter('out')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
              stockStatusFilter === 'out'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200/80'
            }`}
          >
            معطل / نفد ({stats.outOfStockCount})
          </button>

          <button
            onClick={() => setStockStatusFilter('expiring')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 flex items-center gap-1 ${
              stockStatusFilter === 'expiring'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200/80'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>قريب الصلاحية</span>
          </button>

          <button
            onClick={() => setStockStatusFilter('damaged')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 ${
              stockStatusFilter === 'damaged'
                ? 'bg-purple-600 text-white shadow-2xs'
                : 'bg-purple-50 text-purple-800 hover:bg-purple-100 border border-purple-200/80'
            }`}
          >
            تالف معزول
          </button>

          <button
            onClick={() => setStockStatusFilter('archived')}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 flex items-center gap-1 ${
              stockStatusFilter === 'archived'
                ? 'bg-slate-700 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>موقوف ({products.filter(product => product.isArchived).length})</span>
          </button>

          {(selectedCategory !== 'all' || selectedBrand !== 'all' || stockStatusFilter !== 'all' || searchTerm) && (
            <button
              onClick={() => {
                setSelectedCategory('all');
                setSelectedBrand('all');
                setStockStatusFilter('all');
                setSearchTerm('');
              }}
              className="text-danger-text hover:underline font-bold ms-auto px-2 py-1 text-xs cursor-pointer shrink-0"
            >
              إلغاء كل الفلاتر
            </button>
          )}

        </div>
      </div>

      {/* 3. Products Display (Cards / Grid View vs Table / List View) */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-2xs">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
            <Boxes className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-black text-slate-900">لم يتم العثور على أي منتجات مطابقة</h3>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 mb-5">
            جرب تغيير كلمات البحث أو إلغاء فلاتر التصنيف المحددة
          </p>
          {isAdmin && (
            <button
              onClick={() => navigate('/products/new')}
              className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              + إضافة صنف جديد الآن
            </button>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        /* Cards / Grid View matching Reference Screenshot (media_1793647944008_03fe92ef.png) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleProducts.map(product => {
            const { cartons, loosePieces } = toCartonsAndPieces(
              product.quantity,
              product.piecesPerCarton || 24
            );
            const isOutOfStock = product.quantity === 0;
            const isLow = product.quantity <= product.minStockLimit;
            const piecesPerCarton = product.piecesPerCarton || 24;

            const salePrice = product.salePrice || product.wholesalePrice || 0;
            const costPrice = product.costPrice || 0;
            const profitMargin =
              salePrice > 0 ? Math.round(((salePrice - costPrice) / salePrice) * 100) : 0;

            const shelfLife = earliestRemainingExpiry(product)
              ? calculateShelfLifeStatus(earliestRemainingExpiry(product),expiryAlertDays)
              : null;

            const isMenuOpen = activeMenuProductId === product.id;

            return (
              <div
                key={product.id}
                className="bg-white rounded-3xl border border-slate-200/90 shadow-2xs hover:shadow-md transition-all p-5 flex flex-col justify-between relative group"
              >
                {/* Top Corner: Price Badge + 3-Dots Action Menu */}
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    
                    {/* Top Price Badge (Dark pill matching reference) */}
                    <div className="px-3 py-1 rounded-xl bg-slate-900 text-white font-mono font-black text-sm tracking-tight shadow-xs">
                      {salePrice.toLocaleString('ar-EG-u-nu-latn')} <span className="text-[10px] font-sans font-bold text-slate-300">جنيه</span>
                    </div>

                    {/* Product Name & Brand */}
                    <div className="text-start flex-1 min-w-0 pe-1">
                      <h3
                        onClick={() => navigate(`/products/${product.id}`)}
                        className="text-base sm:text-lg font-black text-slate-900 hover:text-emerald-700 transition-colors truncate cursor-pointer"
                        title={product.name}
                      >
                        {product.name}
                      </h3>
                      <p className="text-xs text-slate-500 font-medium truncate">
                        {product.brand || product.category || 'صنف غذائي'}
                      </p>
                    </div>

                    {/* 3-Dots Action Menu */}
                    <div className="relative" onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() =>
                          setActiveMenuProductId(isMenuOpen ? null : product.id)
                        }
                        className="p-1.5 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                        aria-label="قائمة إجراءات الصنف"
                      >
                        <MoreVertical className="w-5 h-5" />
                      </button>

                      {/* Dropdown Menu */}
                      {isMenuOpen && (
                        <div className="absolute end-0 top-8 w-48 bg-surface-card rounded-2xl shadow-lg border border-border-default py-1.5 z-30 animate-in fade-in zoom-in-95 duration-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuProductId(null);
                              navigate(`/products/${product.id}`);
                            }}
                            className="w-full text-start px-4 py-2 text-xs font-bold text-text-body hover:bg-surface-muted flex items-center gap-2 cursor-pointer"
                          >
                            <Eye className="w-4 h-4 text-slate-500" />
                            <span>عرض التفاصيل</span>
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuProductId(null);
                                  navigate(`/stock-in?productId=${product.id}`);
                                }}
                                className="w-full text-start px-4 py-2 text-xs font-bold text-success-text hover:bg-success-bg flex items-center gap-2 cursor-pointer"
                              >
                                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                                <span>استلام وتوريد بضاعة</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuProductId(null);
                                  navigate(`/stock-out?productId=${product.id}`);
                                }}
                                className="w-full text-start px-4 py-2 text-xs font-bold text-danger-text hover:bg-danger-bg flex items-center gap-2 cursor-pointer"
                              >
                                <ArrowUpRight className="w-4 h-4 text-rose-600" />
                                <span>صرف بيع لماركت</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuProductId(null);
                                  navigate(`/products/${product.id}/edit`);
                                }}
                                className="w-full text-start px-4 py-2 text-xs font-bold text-info-text hover:bg-info-bg flex items-center gap-2 cursor-pointer"
                              >
                                <Edit2 className="w-4 h-4 text-indigo-600" />
                                <span>تعديل الصنف</span>
                              </button>

                              <div className="my-1 border-t border-slate-100" />

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMenuProductId(null);
                                  setProductToChangeStatus(product);
                                }}
                                className={`w-full text-start px-4 py-2 text-xs font-bold flex items-center gap-2 cursor-pointer ${product.isArchived ? 'text-success-text hover:bg-success-bg' : 'text-warning-text hover:bg-warning-bg'}`}
                              >
                                {product.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                                <span>{product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                  </div>

                  {/* Mid Row: Unit Price & Stock Count & Status Badge */}
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="text-slate-500 font-medium block">سعر القطعة</span>
                        <span className="font-mono font-bold text-slate-900 text-sm">
                          {salePrice.toLocaleString('ar-EG-u-nu-latn')} ج.م
                        </span>
                      </div>

                      <div className="text-end">
                        <span className="text-slate-500 font-medium block">المخزون</span>
                        <div className="flex items-baseline gap-1">
                          <span className={`font-mono font-black text-lg ${
                            isOutOfStock ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-slate-900'
                          }`}>
                            {product.quantity}
                          </span>
                          <span className="text-[11px] text-slate-500 font-bold">{product.unit || 'قطعة'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Packaging Breakdown & Status Badge */}
                    <div className="flex items-center justify-between gap-2">
                      {/* Status badge */}
                      {product.isArchived ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                          موقوف
                        </span>
                      ) : isOutOfStock ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          نفد المخزون
                        </span>
                      ) : isLow ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          مخزون منخفض
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          متوفر
                        </span>
                      )}

                      {/* Cartons + pieces representation */}
                      <span className="text-[11px] font-mono text-slate-600 font-semibold" dir="ltr">
                        {cartons > 0 ? `${cartons} ctn + ${loosePieces} pcs` : `${product.quantity} pcs`}
                      </span>
                    </div>

                    {/* Segmented Stock Health Bar matching Reference */}
                    <StockSegmentsBar
                      current={product.quantity}
                      minLimit={product.minStockLimit || 10}
                    />

                    {/* Barcode Graphic */}
                    <div className="pt-1">
                      <BarcodeGraphic code={product.barcode || product.code} />
                    </div>

                  </div>
                </div>

                {/* Bottom Footer: Cost | Margin | Wholesale/Retail Price */}
                <div className="pt-3 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                  {isAdmin ? (
                    <div>
                      <span className="text-slate-400 block text-[10px]">التكلفة</span>
                      <span className="font-mono font-bold text-slate-700">
                        {costPrice.toLocaleString('ar-EG-u-nu-latn')} ج.م
                      </span>
                    </div>
                  ) : (
                    <div>
                      <span className="text-slate-400 block text-[10px]">كود SKU</span>
                      <span className="font-mono font-bold text-slate-700">{product.code}</span>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="text-center">
                      <span className="text-slate-400 block text-[10px]">الهامش</span>
                      <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                        هامش {profitMargin}%
                      </span>
                    </div>
                  )}

                  <div className="text-end">
                    <span className="text-slate-400 block text-[10px]">سعر الجملة</span>
                    <span className="font-mono font-bold text-slate-900">
                      {(product.wholesalePrice || salePrice).toLocaleString('ar-EG-u-nu-latn')} ج.م
                    </span>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      ) : (
        /* Table / List View */
        <div className="bg-white rounded-3xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-start text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 font-black">
                <tr>
                  <th className="py-4 px-4">اسم الصنف والماركة</th>
                  <th className="py-4 px-4">الأكواد (SKU / باركود)</th>
                  <th className="py-4 px-4">التصنيف</th>
                  <th className="py-4 px-4">الرصيد المتاح</th>
                  <th className="py-4 px-4">المخزون بالكرتونة</th>
                  <th className="py-4 px-4">التكلفة (Admin)</th>
                  <th className="py-4 px-4">سعر البيع</th>
                  <th className="py-4 px-4">حالة الرصيد</th>
                  <th className="py-4 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
                {visibleProducts.map(product => {
                  const piecesPerCarton = product.piecesPerCarton || 24;
                  const { cartons, loosePieces } = toCartonsAndPieces(
                    product.quantity,
                    piecesPerCarton
                  );
                  const isOutOfStock = product.quantity === 0;
                  const isLow = product.quantity <= product.minStockLimit;

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                      onClick={() => navigate(`/products/${product.id}`)}
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-emerald-700 transition-colors">
                          {product.name}
                        </div>
                        <div className="text-xs text-slate-500 font-medium mt-0.5">
                          {product.brand || 'عام'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono">
                        <div className="text-slate-900 font-bold text-xs">{product.code}</div>
                        {product.barcode && (
                          <div className="text-[11px] text-slate-500 mt-0.5">{product.barcode}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs">
                          {product.category}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 font-bold tabular-nums text-sm">
                        <span
                          className={
                            isOutOfStock
                              ? 'text-rose-600 font-black'
                              : isLow
                              ? 'text-amber-600 font-black'
                              : 'text-slate-900'
                          }
                        >
                          {product.quantity}
                        </span>{' '}
                        <span className="text-xs font-normal text-slate-500">{product.unit}</span>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-800 font-bold rounded-lg font-mono text-xs">
                          <Layers className="w-3.5 h-3.5" />
                          {cartons} كرتونة {loosePieces > 0 ? `+ ${loosePieces} ق` : ''}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-600 text-xs sm:text-sm">
                        {isAdmin ? formatEGP(product.costPrice) : '—'}
                      </td>

                      <td className="py-3.5 px-4 font-black font-mono text-slate-900 text-xs sm:text-sm">
                        {formatEGP(product.salePrice || product.wholesalePrice || 0)}
                      </td>

                      <td className="py-3.5 px-4">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs">
                            <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                            نفد المخزون
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs">
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                            تحت حد الطلب ({product.quantity}/{product.minStockLimit})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            متوفر
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/stock-in?productId=${product.id}`);
                                }}
                                className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                title="توريد بضاعة"
                              >
                                <ArrowDownLeft className="w-4 h-4 stroke-[2.2]" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/stock-out?productId=${product.id}`);
                                }}
                                className="p-1.5 text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="صرف لماركت"
                              >
                                <ArrowUpRight className="w-4 h-4 stroke-[2.2]" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/products/${product.id}/edit`);
                                }}
                                className="p-1.5 text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                title="تعديل الصنف"
                              >
                                <Edit2 className="w-4 h-4 stroke-[2.2]" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setProductToChangeStatus(product);
                                }}
                                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${product.isArchived ? 'text-emerald-700 hover:bg-emerald-50' : 'text-amber-700 hover:bg-amber-50'}`}
                                title={product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف'}
                              >
                                {product.isArchived ? <ArchiveRestore className="w-4 h-4 stroke-[2.2]" /> : <Archive className="w-4 h-4 stroke-[2.2]" />}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/products/${product.id}`);
                            }}
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="عرض التفاصيل"
                          >
                            <Eye className="w-4 h-4 stroke-[2.2]" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile List View Cards */}
          <div className="sm:hidden p-3 space-y-3">
            {visibleProducts.map(product => {
              const piecesPerCarton = product.piecesPerCarton || 24;
              const { cartons, loosePieces } = toCartonsAndPieces(
                product.quantity,
                piecesPerCarton
              );
              const isOutOfStock = product.quantity === 0;
              const isLow = product.quantity <= product.minStockLimit;

              return (
                <div
                  key={product.id}
                  onClick={() => navigate(`/products/${product.id}`)}
                  className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-2.5 cursor-pointer active:scale-[0.99] transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{product.name}</div>
                      <div className="text-xs text-slate-500 font-medium mt-0.5">{product.brand || 'عام'}</div>
                    </div>
                    {isOutOfStock ? (
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                        نفد المخزون
                      </span>
                    ) : isLow ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px]">
                        تحت حد الطلب
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                        متوفر
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs font-mono text-slate-600">
                    <span className="bg-slate-100 px-2 py-0.5 rounded-md text-slate-800 font-bold">{product.code}</span>
                    {product.barcode && (
                      <span className="bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200 text-[11px]">{product.barcode}</span>
                    )}
                    <span className="ms-auto font-sans text-[11px] bg-surface-muted text-text-muted px-2 py-0.5 rounded-md">{product.category}</span>
                  </div>

                  <div className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="text-[10px] text-slate-500 block">المتاح:</span>
                      <span className={`font-mono font-black text-sm ${
                        isOutOfStock ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-slate-900'
                      }`}>
                        {product.quantity} {product.unit}
                      </span>
                      <span className="block text-[10px] text-slate-500 font-mono">
                        ({cartons} كرتونة {loosePieces > 0 ? `+ ${loosePieces} ق` : ''})
                      </span>
                    </div>

                    <div className="text-end">
                      <span className="text-[10px] text-slate-500 block">سعر البيع:</span>
                      <span className="font-mono font-black text-sm text-slate-900">
                        {formatEGP(product.salePrice || product.wholesalePrice || 0)}
                      </span>
                      {isAdmin && (
                        <span className="block text-[10px] text-slate-400 font-mono">
                          تكلفة: {formatEGP(product.costPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center gap-1">
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/stock-in?productId=${product.id}`);
                            }}
                            className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer"
                            title="توريد بضاعة"
                          >
                            <ArrowDownLeft className="w-4 h-4 stroke-[2.2]" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/stock-out?productId=${product.id}`);
                            }}
                            className="p-2 text-rose-700 hover:bg-rose-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer"
                            title="صرف لماركت"
                          >
                            <ArrowUpRight className="w-4 h-4 stroke-[2.2]" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/products/${product.id}/edit`);
                            }}
                            className="p-2 text-indigo-700 hover:bg-indigo-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer"
                            title="تعديل"
                          >
                            <Edit2 className="w-4 h-4 stroke-[2.2]" />
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/products/${product.id}`);
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg flex items-center gap-1 min-h-[36px] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>عرض</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-700 font-medium">
            <div>
              معروض حالياً <strong className="text-slate-900 font-bold">{filteredProducts.length}</strong> من إجمالي <strong className="text-slate-900 font-bold">{products.filter(product => !product.isArchived).length}</strong> صنف نشط
            </div>
            <div>
              العملة الافتراضية: <strong className="text-slate-900 font-bold">الجنيه المصري (ج.م)</strong>
            </div>
          </div>
        </div>
      )}

      <Pagination currentPage={safePage} totalPages={Math.max(1,Math.ceil(filteredProducts.length/pageSize))} totalItems={filteredProducts.length} pageSize={pageSize} onPageChange={setCurrentPage}/>
      {/* Confirm archive/reactivate product modal */}
      {productToChangeStatus && (
        <ConfirmDeleteModal
          isOpen={Boolean(productToChangeStatus)}
          onClose={() => setProductToChangeStatus(null)}
          onConfirm={handleConfirmProductStatus}
          title={productToChangeStatus.isArchived ? 'إعادة تفعيل الصنف' : 'تأكيد إيقاف الصنف'}
          itemName={`${productToChangeStatus.name} (${productToChangeStatus.code})`}
          itemTypeLabel="الصنف"
          description={productToChangeStatus.isArchived
            ? `هل تريد إعادة تفعيل الصنف «${productToChangeStatus.name}» ليظهر في عمليات البيع والاستلام؟`
            : `سيتم إيقاف الصنف «${productToChangeStatus.name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً قبل الإيقاف.`}
          warningMessage={productToChangeStatus.isArchived ? undefined : 'الإيقاف لا يحذف التاريخ ولا يغيّر الخزينة. لو فيه رصيد، صفّره أولاً من خلال جرد أو تسوية موثقة.'}
          confirmText={productToChangeStatus.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
          loadingText={productToChangeStatus.isArchived ? 'جارٍ التفعيل...' : 'جارٍ الإيقاف...'}
          isLoading={isChangingStatus}
        />
      )}
    </PageContainer>
  );
};
