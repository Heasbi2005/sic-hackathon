/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  Edit2,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Plus,
  Power,
  RotateCcw,
} from 'lucide-react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useToast } from '../context/ToastContext';
import { useRouter } from '../router/Router';
import { normalizeRole } from '../config/navigation';
import { Product } from '../types/inventory';
import { stockExpiryFlags } from '../utils/dashboard';
import { formatEGP } from '../utils/inventory';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import {
  computeUnitMarginPercent,
  formatCartonBreakdown,
  toCartonsAndPieces,
} from '../lib/line-math';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import {
  Button,
  DataGrid,
  DataGridColumn,
  PageContainer,
  PageHeader,
  StatusDot,
} from '../components/ui';
import { RowActionsMenu } from '../components/ui/RowActionsMenu';

type StockFilter =
  | 'all'
  | 'available'
  | 'low'
  | 'out'
  | 'expiring'
  | 'expired'
  | 'damaged'
  | 'archived';

export const InventoryPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { locale } = useLocale();
  const { showToast: globalShowToast } = useToast();
  const {
    products,
    stockOutInvoices,
    expiryAlertDays,
    searchTerm,
    setSearchTerm,
    stats,
    updateProduct,
    setProductArchived,
    showToast,
  } = useInventory();
  const { navigate, search } = useRouter();

  const userRole = normalizeRole(currentUser?.role);
  const canEdit = userRole === 'admin' || userRole === 'staff';
  const isAdmin = userRole === 'admin';

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<StockFilter>(() => {
    const status = new URLSearchParams(
      typeof window !== 'undefined' ? window.location.search : ''
    ).get('status');
    return ['available', 'low', 'out', 'expiring', 'expired', 'damaged', 'archived'].includes(
      status || ''
    )
      ? (status as StockFilter)
      : 'all';
  });

  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceDraft, setEditingPriceDraft] = useState<string>('');
  const [productToChangeStatus, setProductToChangeStatus] = useState<Product | null>(null);
  const [isChangingStatus, setIsChangingStatus] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(search);
    const status = p.get('status') || p.get('filter');
    if (status === 'reorder' || status === 'low') setStockStatusFilter('low');
    else if (
      status &&
      ['all', 'available', 'out', 'expiring', 'expired', 'damaged', 'archived'].includes(status)
    ) {
      setStockStatusFilter(status as StockFilter);
    }
    const q = p.get('q');
    if (q !== null) setSearchTerm(q);
  }, [search, setSearchTerm]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  const activeProducts = useMemo(() => products.filter(p => !p.isArchived), [products]);

  const slowMovingIds = useMemo(() => {
    const cutoff = Date.now() - 30 * 86_400_000;
    const sold30d = new Map<string, number>();
    for (const inv of stockOutInvoices) {
      if (inv.status !== 'confirmed') continue;
      const t = new Date(inv.date || inv.createdAt).getTime();
      if (!Number.isFinite(t) || t < cutoff) continue;
      for (const it of inv.items || []) {
        sold30d.set(it.productId, (sold30d.get(it.productId) || 0) + (it.pieces || 0));
      }
    }
    const ids = new Set<string>();
    for (const p of activeProducts) {
      if (p.quantity <= 0) continue;
      const qtySold = sold30d.get(p.id) || 0;
      const dailyRate = qtySold / 30;
      if (dailyRate > 0 && p.quantity / dailyRate > 90 && dailyRate <= 0.5) {
        ids.add(p.id);
      }
    }
    return ids;
  }, [activeProducts, stockOutInvoices]);

  const counts = useMemo(() => {
    let available = 0;
    let low = 0;
    let out = 0;
    let expiring = 0;
    let expired = 0;
    let damaged = 0;
    let archived = 0;

    for (const p of products) {
      if (p.isArchived) {
        archived++;
        continue;
      }
      if (p.quantity <= 0) out++;
      else if (p.quantity <= p.minStockLimit) low++;
      else available++;

      if (p.damagedQuantity && p.damagedQuantity > 0) damaged++;
      const exp = stockExpiryFlags(p, undefined, expiryAlertDays);
      if (exp.past) expired++;
      if (exp.soon) expiring++;
    }
    return {
      all: activeProducts.length,
      available,
      low,
      out,
      expiring,
      expired,
      damaged,
      archived,
    };
  }, [products, activeProducts.length, expiryAlertDays]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter(p => {
      if (stockStatusFilter === 'archived') {
        if (!p.isArchived) return false;
      } else if (p.isArchived) {
        return false;
      }

      if (q) {
        const match =
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          (Array.isArray(p.additionalBarcodes) &&
            p.additionalBarcodes.some(b => b.toLowerCase().includes(q))) ||
          (p.brand && p.brand.toLowerCase().includes(q));
        if (!match) return false;
      }

      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;

      if (stockStatusFilter === 'available' && p.quantity <= p.minStockLimit) return false;
      if (stockStatusFilter === 'low' && (p.quantity > p.minStockLimit || p.quantity === 0)) {
        return false;
      }
      if (stockStatusFilter === 'out' && p.quantity > 0) return false;
      if (stockStatusFilter === 'damaged' && (!p.damagedQuantity || p.damagedQuantity <= 0)) {
        return false;
      }
      if (stockStatusFilter === 'expired' && !stockExpiryFlags(p, undefined, expiryAlertDays).past) {
        return false;
      }
      if (stockStatusFilter === 'expiring' && !stockExpiryFlags(p, undefined, expiryAlertDays).soon) {
        return false;
      }
      return true;
    });
  }, [products, searchTerm, selectedCategory, stockStatusFilter, expiryAlertDays]);

  const beginPriceEdit = (p: Product) => {
    if (!canEdit) return;
    setEditingPriceId(p.id);
    setEditingPriceDraft(String(p.salePrice || p.wholesalePrice || 0));
  };

  const commitPriceEdit = async (p: Product) => {
    const prevPrice = p.salePrice || p.wholesalePrice || 0;
    const nextPrice = Number(editingPriceDraft);
    setEditingPriceId(null);
    if (!Number.isFinite(nextPrice) || nextPrice < 0 || nextPrice === prevPrice) {
      return;
    }
    const res = await updateProduct(p.id, { salePrice: nextPrice });
    if (res.success) {
      globalShowToast(
        `تم تحديث سعر «${p.name}» إلى ${nextPrice.toLocaleString('en-US')} ج.م`,
        'success',
        {
          label: 'تراجع',
          onClick: () => {
            void updateProduct(p.id, { salePrice: prevPrice });
          },
        }
      );
    } else {
      showToast(res.error || 'تعذر تحديث السعر', 'error');
    }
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

  const handleExportCSV = () => {
    const headers = [
      'اسم الصنف',
      'كود SKU',
      'الباركود',
      'الماركة',
      'التصنيف',
      'الرصيد (قطعة)',
      'التفصيل',
      'سعر التكلفة',
      'سعر البيع',
      'الهامش %',
    ];
    const rows = filteredProducts.map(p => [
      `"${p.name.replace(/"/g, '""')}"`,
      p.code,
      p.barcode || '',
      `"${(p.brand || '').replace(/"/g, '""')}"`,
      `"${(p.category || '').replace(/"/g, '""')}"`,
      p.quantity,
      `"${formatCartonBreakdown(p.quantity, p.piecesPerCarton, locale)}"`,
      p.costPrice,
      p.salePrice || p.wholesalePrice || 0,
      computeUnitMarginPercent(p.costPrice, p.salePrice || p.wholesalePrice || 0),
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `جرد_المخزون_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('تم تصدير ملف Excel بنجاح');
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const config: ReportPdfConfig = {
      title: 'جرد الأصناف والمخزون',
      subtitle: `${filteredProducts.length} صنف`,
      documentNumber: `INV-${exportDate}`,
      profile: 'AUTO_WIDE',
      summaryStats: [
        { label: 'عدد الأصناف', value: filteredProducts.length },
        { label: 'منخفض', value: stats.lowStockCount },
        { label: 'نفاد تام', value: stats.outOfStockCount },
      ],
      columns: [
        { header: 'كود', key: 'sku' },
        { header: 'الصنف', key: 'name' },
        { header: 'التصنيف', key: 'cat' },
        { header: 'الرصيد', key: 'stock', align: 'center' },
        { header: 'التكلفة', key: 'cost', align: 'left' },
        { header: 'البيع', key: 'sale', align: 'left' },
        { header: 'القيمة', key: 'totalCost', align: 'left' },
      ],
      data: filteredProducts.map(p => {
        const { cartons, loosePieces } = toCartonsAndPieces(p.quantity, p.piecesPerCarton);
        const cartonText =
          cartons > 0
            ? `${cartons} ك` + (loosePieces > 0 ? ` + ${loosePieces} ق` : '')
            : `${p.quantity} ق`;
        return {
          sku: p.code,
          name: p.name,
          cat: `${p.category} · ${p.brand || 'عام'}`,
          stock: `${p.quantity} (${cartonText})`,
          cost: formatEGP(p.costPrice),
          sale: formatEGP(p.salePrice || p.wholesalePrice || 0),
          totalCost: formatEGP(p.quantity * p.costPrice),
        };
      }),
    };
    try {
      await exportReportPdf(config, `تقرير_المخزون_${exportDate}.pdf`);
      showToast('تم تصدير PDF بنجاح');
    } catch {
      printCustomReportPdf(config);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const columns = useMemo<Array<DataGridColumn<Product>>>(
    () => [
      {
        id: 'name',
        header: 'الصنف',
        width: 240,
        stickyStart: true,
        accessorFn: p => p.name,
        cell: p => (
          <div className="flex min-w-0 items-center gap-1.5">
            {slowMovingIds.has(p.id) && (
              <span title="حركة بطيئة — تغطية مخزون تتجاوز 90 يوماً" className="shrink-0">
                <StatusDot tone="warning" label="حركة بطيئة" className="text-[10px]" />
              </span>
            )}
            <span className="truncate font-semibold text-text-heading">{p.name}</span>
            {p.brand && (
              <span className="shrink-0 text-[11px] text-text-muted">{p.brand}</span>
            )}
          </div>
        ),
      },
      {
        id: 'category',
        header: 'التصنيف',
        width: 130,
        accessorFn: p => p.category || '—',
      },
      {
        id: 'stock',
        header: 'المخزون (قطعة)',
        width: 150,
        numeric: true,
        accessorFn: p => p.quantity,
        footerAggregate: 'sum',
        cell: p => (
          <div className="flex items-center justify-end gap-1.5 tabular-nums">
            <span className="font-semibold text-text-heading">
              {p.quantity.toLocaleString('en-US')}
            </span>
            <span className="text-[11px] text-text-muted">
              ({formatCartonBreakdown(p.quantity, p.piecesPerCarton, locale)})
            </span>
          </div>
        ),
      },
      {
        id: 'costPrice',
        header: 'التكلفة · ج.م',
        width: 120,
        numeric: true,
        accessorFn: p => p.costPrice || 0,
        cell: p =>
          (p.costPrice || 0).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
      },
      {
        id: 'salePrice',
        header: 'سعر البيع · ج.م',
        width: 130,
        numeric: true,
        accessorFn: p => p.salePrice || p.wholesalePrice || 0,
        onInlineEdit: beginPriceEdit,
        cell: p => {
          if (editingPriceId === p.id) {
            return (
              <input
                type="number"
                min="0"
                step="0.01"
                autoFocus
                value={editingPriceDraft}
                onChange={e => setEditingPriceDraft(e.target.value)}
                onClick={e => e.stopPropagation()}
                onBlur={() => void commitPriceEdit(p)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitPriceEdit(p);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingPriceId(null);
                  }
                }}
                className="h-7 w-24 rounded border border-brand-600 bg-surface-card px-1.5 text-end text-xs font-semibold text-text-heading focus:outline-none"
              />
            );
          }
          const price = p.salePrice || p.wholesalePrice || 0;
          return (
            <span
              title={canEdit ? 'انقر مرتين أو F2 للتعديل' : undefined}
              className={`font-semibold text-text-heading ${canEdit ? 'cursor-text' : ''}`}
            >
              {price.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          );
        },
      },
      {
        id: 'margin',
        header: 'الهامش %',
        width: 95,
        numeric: true,
        accessorFn: p => computeUnitMarginPercent(p.costPrice, p.salePrice || p.wholesalePrice || 0),
        cell: p => {
          const m = computeUnitMarginPercent(p.costPrice, p.salePrice || p.wholesalePrice || 0);
          return (
            <span className={m < 0 ? 'text-danger-text font-semibold' : 'text-text-muted'}>
              {m.toFixed(1)}%
            </span>
          );
        },
      },
      {
        id: 'status',
        header: 'الحالة',
        width: 115,
        accessorFn: p => (p.quantity <= 0 ? 'نفد' : p.quantity <= p.minStockLimit ? 'منخفض' : 'متوفر'),
        cell: p => {
          const exp = stockExpiryFlags(p, undefined, expiryAlertDays);
          if (p.isArchived) return <StatusDot tone="neutral" label="موقوف" />;
          if (p.quantity <= 0) return <StatusDot tone="danger" label="نفد" />;
          if (exp.past) return <StatusDot tone="danger" label="منتهي" />;
          if (p.quantity <= p.minStockLimit) return <StatusDot tone="warning" label="منخفض" />;
          if (exp.soon) return <StatusDot tone="warning" label="قريب الصلاحية" />;
          return <StatusDot tone="success" label="متوفر" />;
        },
      },
      {
        id: 'barcode',
        header: 'الباركود',
        width: 135,
        defaultHidden: true,
        accessorFn: p => p.barcode || '—',
        cell: p => <span className="ltr-isolate text-text-muted">{p.barcode || '—'}</span>,
      },
      {
        id: 'code',
        header: 'SKU',
        width: 110,
        defaultHidden: true,
        accessorFn: p => p.code || '—',
        cell: p => <span className="ltr-isolate text-text-muted">{p.code || '—'}</span>,
      },
    ],
    [locale, editingPriceId, editingPriceDraft, canEdit, expiryAlertDays]
  );

  const statusTabs: Array<{ id: StockFilter; label: string; count: number }> = [
    { id: 'all', label: 'الكل', count: counts.all },
    { id: 'available', label: 'متوفر', count: counts.available },
    { id: 'low', label: 'منخفض', count: counts.low },
    { id: 'out', label: 'نفد', count: counts.out },
    { id: 'expiring', label: 'قريب الصلاحية', count: counts.expiring },
    { id: 'damaged', label: 'تالف', count: counts.damaged },
    { id: 'archived', label: 'موقوف', count: counts.archived },
  ];

  const totalStockValue = useMemo(
    () =>
      filteredProducts.reduce(
        (sum, p) => sum + Math.max(0, p.quantity) * Math.max(0, p.costPrice || 0),
        0
      ),
    [filteredProducts]
  );

  return (
    <PageContainer>
      <PageHeader
        title="الأصناف"
        icon={<Boxes className="size-5" />}
        primaryAction={
          canEdit ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/inventory/items/new')}
              icon={<Plus className="size-4" />}
            >
              صنف جديد
            </Button>
          ) : undefined
        }
        secondaryActions={[
          {
            id: 'stocktake',
            label: 'الجرد والتسويات',
            icon: <ClipboardCheck className="size-4" />,
            onClick: () => navigate('/inventory/stocktake'),
          },
          {
            id: 'movements',
            label: 'حركة المخزون',
            icon: <History className="size-4" />,
            onClick: () => navigate('/inventory/movements'),
          },
          {
            id: 'excel',
            label: 'Excel',
            icon: <FileSpreadsheet className="size-4 text-success-text" />,
            onClick: handleExportCSV,
          },
          {
            id: 'pdf',
            label: 'PDF',
            icon: <FileText className="size-4" />,
            onClick: () => void handleExportPdf(),
            loading: isExportingPdf,
          },
        ]}
      />

      <DataGrid
        gridId="inventory-items"
        rows={filteredProducts}
        columns={columns}
        getRowId={p => p.id}
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="ابحث بالاسم، الباركود، SKU، أو الماركة..."
        onRowClick={p => navigate(`/inventory/items/${encodeURIComponent(p.id)}`)}
        summaryText={`${filteredProducts.length.toLocaleString('en-US')} صنف · قيمة التكلفة ${totalStockValue.toLocaleString('en-US', { maximumFractionDigits: 0 })} ج.م`}
        toolbarTabs={
          <>
            {statusTabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockStatusFilter(tab.id)}
                className={`inline-flex h-[var(--density-control-height)] cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  stockStatusFilter === tab.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[11px] tabular-nums opacity-80 ltr-isolate">{tab.count}</span>
              </button>
            ))}
          </>
        }
        toolbarExtra={
          <select
            value={selectedCategory}
            onChange={e => setSelectedCategory(e.target.value)}
            aria-label="التصنيف"
            className="h-[var(--density-control-height)] rounded-md border border-border-input bg-surface-card px-2 text-xs text-text-heading focus:border-brand-600 focus:outline-none"
          >
            <option value="all">كل التصنيفات</option>
            {categories.map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        }
        rowActions={p => (
          <RowActionsMenu
            actions={[
              {
                label: 'عرض الصنف',
                icon: <Eye />,
                onSelect: () => navigate(`/inventory/items/${encodeURIComponent(p.id)}`),
              },
              {
                label: 'تعديل البيانات',
                icon: <Edit2 />,
                onSelect: () => navigate(`/inventory/items/${encodeURIComponent(p.id)}/edit`),
                hidden: !canEdit,
              },
              {
                label: 'تعديل السعر بالجدول',
                icon: <Edit2 />,
                onSelect: () => beginPriceEdit(p),
                hidden: !canEdit,
              },
              {
                label: 'استلام بضاعة',
                icon: <ArrowDownLeft />,
                onSelect: () => navigate(`/purchases/new?productId=${encodeURIComponent(p.id)}`),
                hidden: !canEdit,
              },
              {
                label: 'بيع جديد',
                icon: <ArrowUpRight />,
                onSelect: () => navigate(`/sales/new?productId=${encodeURIComponent(p.id)}`),
                hidden: !canEdit,
              },
              {
                label: p.isArchived ? 'إعادة تفعيل' : 'إيقاف الصنف',
                icon: p.isArchived ? <RotateCcw /> : <Power />,
                onSelect: () => setProductToChangeStatus(p),
                danger: !p.isArchived,
                hidden: !isAdmin,
              },
            ]}
          />
        )}
        emptyAction={
          canEdit ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate('/inventory/items/new')}
              icon={<Plus className="size-3.5" />}
            >
              إضافة صنف جديد
            </Button>
          ) : undefined
        }
      />

      {productToChangeStatus && (
        <ConfirmDeleteModal
          isOpen={Boolean(productToChangeStatus)}
          onClose={() => setProductToChangeStatus(null)}
          onConfirm={handleConfirmProductStatus}
          title={productToChangeStatus.isArchived ? 'إعادة تفعيل الصنف' : 'تأكيد إيقاف الصنف'}
          itemName={`${productToChangeStatus.name} (${productToChangeStatus.code})`}
          itemTypeLabel="الصنف"
          description={
            productToChangeStatus.isArchived
              ? `هل تريد إعادة تفعيل الصنف «${productToChangeStatus.name}» ليظهر في العمليات؟`
              : `سيتم إيقاف الصنف «${productToChangeStatus.name}» مع الاحتفاظ بسجلاته. يجب أن يكون رصيده صفراً.`
          }
          confirmText={productToChangeStatus.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
          loadingText="جارٍ التنفيذ..."
          isLoading={isChangingStatus}
        />
      )}
    </PageContainer>
  );
};
