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
import { inventoryPageCopy } from '../i18n/inventoryPagesCopy';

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
  const { locale, t } = useLocale();
  const c = useMemo(() => inventoryPageCopy(locale), [locale]);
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
        c.priceUpdated(p.name, nextPrice.toLocaleString('en-US')),
        'success',
        {
          label: t('agent.undo'),
          onClick: () => {
            void updateProduct(p.id, { salePrice: prevPrice });
          },
        }
      );
    } else {
      showToast(res.error || c.priceUpdateFailed, 'error');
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
    const headers = c.csvHeaders;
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
    link.download = c.csvFilename(new Date().toISOString().slice(0, 10));
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(c.csvExported);
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const config: ReportPdfConfig = {
      title: c.pdfTitle,
      subtitle: c.pdfItemCount(filteredProducts.length),
      documentNumber: `INV-${exportDate}`,
      profile: 'AUTO_WIDE',
      summaryStats: [
        { label: c.pdfStatItems, value: filteredProducts.length },
        { label: c.pdfStatLow, value: stats.lowStockCount },
        { label: c.pdfStatOut, value: stats.outOfStockCount },
      ],
      columns: [
        { header: c.pdfColSku, key: 'sku' },
        { header: c.pdfColName, key: 'name' },
        { header: c.pdfColCat, key: 'cat' },
        { header: c.pdfColStock, key: 'stock', align: 'center' },
        { header: c.pdfColCost, key: 'cost', align: 'left' },
        { header: c.pdfColSale, key: 'sale', align: 'left' },
        { header: c.pdfColValue, key: 'totalCost', align: 'left' },
      ],
      data: filteredProducts.map(p => {
        const { cartons, loosePieces } = toCartonsAndPieces(p.quantity, p.piecesPerCarton);
        const cartonText =
          cartons > 0
            ? `${cartons} ${c.pdfCartonSuffix}` + (loosePieces > 0 ? ` + ${loosePieces} ${c.pdfPieceSuffix}` : '')
            : `${p.quantity} ${c.pdfPieceSuffix}`;
        return {
          sku: p.code,
          name: p.name,
          cat: `${p.category} · ${p.brand || c.pdfGeneralBrand}`,
          stock: `${p.quantity} (${cartonText})`,
          cost: formatEGP(p.costPrice),
          sale: formatEGP(p.salePrice || p.wholesalePrice || 0),
          totalCost: formatEGP(p.quantity * p.costPrice),
        };
      }),
    };
    try {
      await exportReportPdf(config, c.pdfFilename(exportDate));
      showToast(c.pdfExported);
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
        header: c.colItem,
        width: 240,
        stickyStart: true,
        accessorFn: p => p.name,
        cell: p => (
          <span className="truncate font-semibold text-text-heading">{p.name}</span>
        ),
      },
      {
        id: 'category',
        header: c.colCategory,
        width: 130,
        defaultHidden: true,
        accessorFn: p => p.category || '—',
      },
      {
        id: 'stock',
        header: c.colStock,
        width: 150,
        numeric: true,
        accessorFn: p => p.quantity,
        footerAggregate: 'sum',
        cell: p => (
          <span className="font-semibold text-text-heading tabular-nums">
            {p.quantity.toLocaleString('en-US')}
          </span>
        ),
      },
      {
        id: 'costPrice',
        header: c.colCost,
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
        header: c.colSale,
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
                className="h-10 w-28 rounded border border-brand-600 bg-surface-card px-2 text-end text-base font-semibold text-text-heading focus:outline-none"
              />
            );
          }
          const price = p.salePrice || p.wholesalePrice || 0;
          return (
            <span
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
        header: c.colMargin,
        width: 95,
        numeric: true,
        defaultHidden: true,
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
        header: c.colStatus,
        width: 115,
        accessorFn: p =>
          p.quantity <= 0 ? c.statusOut : p.quantity <= p.minStockLimit ? c.statusLow : c.statusAvailable,
        cell: p => {
          const exp = stockExpiryFlags(p, undefined, expiryAlertDays);
          if (p.isArchived) return <StatusDot tone="neutral" label={c.statusArchived} />;
          if (p.quantity <= 0) return <StatusDot tone="danger" label={c.statusOut} />;
          if (exp.past) return <StatusDot tone="danger" label={c.statusExpired} />;
          if (p.quantity <= p.minStockLimit) return <StatusDot tone="warning" label={c.statusLow} />;
          if (exp.soon) return <StatusDot tone="warning" label={c.statusExpiringSoon} />;
          return <StatusDot tone="success" label={c.statusAvailable} />;
        },
      },
      {
        id: 'barcode',
        header: c.colBarcode,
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
    [c, editingPriceId, editingPriceDraft, canEdit, expiryAlertDays]
  );

  const statusTabs: Array<{ id: StockFilter; label: string; count: number }> = [
    { id: 'all', label: c.tabAll, count: counts.all },
    { id: 'available', label: c.tabAvailable, count: counts.available },
    { id: 'low', label: c.tabLow, count: counts.low },
    { id: 'out', label: c.tabOut, count: counts.out },
    { id: 'expiring', label: c.tabExpiring, count: counts.expiring },
    { id: 'damaged', label: c.tabDamaged, count: counts.damaged },
    { id: 'archived', label: c.tabArchived, count: counts.archived },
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
        title={t('nav.items')}
        primaryAction={
          canEdit ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate('/inventory/items/new')}
              icon={<Plus className="size-4" />}
            >
              {t('grid.newItem')}
            </Button>
          ) : undefined
        }
        secondaryActions={[
          {
            id: 'stocktake',
            label: t('nav.stocktake'),
            icon: <ClipboardCheck className="size-4" />,
            onClick: () => navigate('/inventory/stocktake'),
          },
          {
            id: 'movements',
            label: t('nav.inventoryMovements'),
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
        searchPlaceholder={c.searchPlaceholder}
        onRowClick={p => navigate(`/inventory/items/${encodeURIComponent(p.id)}`)}
        summaryText={c.summary(
          filteredProducts.length.toLocaleString('en-US'),
          totalStockValue.toLocaleString('en-US', { maximumFractionDigits: 0 })
        )}
        toolbarTabs={
          <>
            {statusTabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockStatusFilter(tab.id)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 ${
                  stockStatusFilter === tab.id
                    ? 'bg-brand-50 text-brand-700 font-semibold'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text-heading'
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-xs tabular-nums opacity-80 ltr-isolate">{tab.count}</span>
              </button>
            ))}
          </>
        }
        toolbarExtra={
          <select
            value={selectedCategory}
            onChange={e => setSelectedCategory(e.target.value)}
            aria-label={c.categoryAria}
            className="h-11 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading focus:border-brand-600 focus:outline-none"
          >
            <option value="all">{c.allCategories}</option>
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
                label: c.viewItem,
                icon: <Eye />,
                onSelect: () => navigate(`/inventory/items/${encodeURIComponent(p.id)}`),
              },
              {
                label: c.editItem,
                icon: <Edit2 />,
                onSelect: () => navigate(`/inventory/items/${encodeURIComponent(p.id)}/edit`),
                hidden: !canEdit,
              },
              {
                label: c.editPriceInline,
                icon: <Edit2 />,
                onSelect: () => beginPriceEdit(p),
                hidden: !canEdit,
              },
              {
                label: c.receiveStock,
                icon: <ArrowDownLeft />,
                onSelect: () => navigate(`/purchases/new?productId=${encodeURIComponent(p.id)}`),
                hidden: !canEdit,
              },
              {
                label: c.newSale,
                icon: <ArrowUpRight />,
                onSelect: () => navigate(`/sales/new?productId=${encodeURIComponent(p.id)}`),
                hidden: !canEdit,
              },
              {
                label: p.isArchived ? c.reactivate : c.suspendItem,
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
              {c.addNewItem}
            </Button>
          ) : undefined
        }
      />

      {productToChangeStatus && (
        <ConfirmDeleteModal
          isOpen={Boolean(productToChangeStatus)}
          onClose={() => setProductToChangeStatus(null)}
          onConfirm={handleConfirmProductStatus}
          title={productToChangeStatus.isArchived ? c.reactivateTitle : c.suspendTitle}
          itemName={`${productToChangeStatus.name} (${productToChangeStatus.code})`}
          itemTypeLabel={c.itemTypeLabel}
          description={
            productToChangeStatus.isArchived
              ? c.reactivateDescription(productToChangeStatus.name)
              : c.suspendDescription(productToChangeStatus.name)
          }
          confirmText={productToChangeStatus.isArchived ? c.confirmReactivate : c.confirmSuspend}
          loadingText={t('common.executing')}
          isLoading={isChangingStatus}
        />
      )}
    </PageContainer>
  );
};
