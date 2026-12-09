import { earliestRemainingExpiry, expiryDays } from '../utils/expiry';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { productEditRoute } from '../config/routes';
import {
  Boxes,
  ArrowRight,
  ArrowDownLeft,
  ArrowUpRight,
  Edit2,
  Calendar,
  MapPin,
  Barcode,
  History,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Building2,
  ShieldCheck,
  Layers,
  Clock,
  Archive,
  ArchiveRestore,
  Camera,
  Plus,
  Printer,
  Download,
} from 'lucide-react';
import {
  Button,
  Input,
  PageContainer,
  PageHeader,
  StatCard,
  StatusDot,
} from '../components/ui';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { formatEGP, formatDateArabic, getMovementLabel } from '../utils/inventory';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { useLocale } from '../context/LocaleContext';
import { productPagesCopy } from '../i18n/productPagesCopy';

export const ProductDetailPage: React.FC = () => {
  const { locale, t } = useLocale();
  const c = productPagesCopy(locale);
  const { currentUser } = useAuth();
  const {
    products,
    expiryAlertDays,
    movements,
    stockAdjustment,
    setProductArchived,
    showToast,
    linkBarcodeToProduct,
  } = useInventory();
  const { navigate, params } = useRouter();
  const isAdmin = currentUser?.role === 'admin';

  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustedQty, setAdjustedQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isAddingBarcode, setIsAddingBarcode] = useState(false);
  const [newBarcodeVal, setNewBarcodeVal] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showMoreSpecs, setShowMoreSpecs] = useState(false);

  const product = products.find(p => p.id === params.productId);

  if (!product) {
    return (
      <PageContainer className="max-w-2xl mx-auto my-12">
        <div className="rounded-lg border border-border-default bg-surface-card p-8 text-center space-y-4">
          <h2 className="text-xl font-bold text-text-heading">{c.detail.notFound}</h2>
          <Button variant="primary" size="md" onClick={() => navigate('/inventory/items')}>
            {c.detail.backToInventory}
          </Button>
        </div>
      </PageContainer>
    );
  }

  // Filter movements for this product
  const productMovements = movements.filter(m => m.productId === product.id);

  const piecesPerCarton = product.piecesPerCarton || 24;
  const cartonsAvailable = (product.quantity / piecesPerCarton).toFixed(1);
  const isOutOfStock = product.quantity === 0;
  const isLowStock = product.quantity <= product.minStockLimit;

  const remainingExpiry=earliestRemainingExpiry(product);
  const daysToExpiry=expiryDays(remainingExpiry);
  const expiryStatus=daysToExpiry===null?null:daysToExpiry<0?'expired':daysToExpiry<=expiryAlertDays?'near':'safe';

  const handleApplyAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(adjustedQty);
    if (!Number.isFinite(qty) || qty < 0) {
      showToast(c.detail.errQty, 'error');
      return;
    }

    const res = await stockAdjustment(product.id, qty, adjustReason.trim() || c.defaultAdjustReason);
    if (res.success) {
      showToast(c.detail.toastAdjusted(product.name, qty, product.unit));
      setIsAdjusting(false);
    } else {
      showToast(res.error || c.detail.errAdjust, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    const res = await setProductArchived(product.id, !product.isArchived);
    setIsDeleting(false);
    setIsDeleteModalOpen(false);
    if (res.success) {
      navigate('/inventory/items');
    }
  };

  const handleExportProductPdf = async () => {
    if (!product) return;
    setIsExportingPdf(true);
    const exportDate = new Date().toISOString().slice(0, 10);
    const pdf = c.detail.pdf;
    const config: ReportPdfConfig = {
      title: pdf.title,
      subtitle: pdf.subtitle(product.name, product.code),
      badge: pdf.badge,
      documentNumber: `ITEM-${product.code}`,
      profile: 'STANDARD_WIDE',
      metadata: [
        { label: pdf.metaSku, value: product.code },
        { label: pdf.metaBarcode, value: product.barcode || '—' },
        { label: pdf.metaCategory, value: `${product.category} · ${product.brand || c.generalBrand}` },
        { label: pdf.metaSupplier, value: product.supplierName || c.defaultSupplier },
        { label: pdf.metaExpiry, value: remainingExpiry ? formatDateArabic(remainingExpiry, locale) : c.unspecified },
        { label: pdf.metaLocation, value: product.location || c.mainWarehouse },
      ],
      summaryCards: [
        {
          label: pdf.cardAvailable,
          value: `${product.quantity} ${c.unitPiece}`,
          hint: pdf.cardAvailableHint(product.quantity, cartonsAvailable),
        },
        {
          label: pdf.cardDamaged,
          value: `${product.damagedQuantity || 0} ${c.unitPiece}`,
          hint: pdf.cardDamagedHint,
        },
        {
          label: pdf.cardAvgCost,
          value: formatEGP(product.costPrice, locale),
          hint: pdf.cardStockValue(formatEGP(product.quantity * product.costPrice, locale)),
        },
        {
          label: pdf.cardWholesale,
          value: formatEGP(product.wholesalePrice || product.salePrice, locale),
          hint: pdf.cardExpectedValue(
            formatEGP(product.quantity * (product.wholesalePrice || product.salePrice), locale)
          ),
        },
      ],
      columns: [
        { header: pdf.colDate, key: 'date', align: 'center', width: '15%' },
        { header: pdf.colType, key: 'type', align: 'center', width: '15%' },
        { header: pdf.colQty, key: 'qty', align: 'center', width: '12%' },
        { header: pdf.colStock, key: 'stock', align: 'center', width: '14%' },
        { header: pdf.colParty, key: 'party', align: 'right', width: '24%' },
        { header: pdf.colNotes, key: 'notes', align: 'right', width: '20%' },
      ],
      rows: productMovements.slice(0, 30).map(m => {
        const lbl = getMovementLabel(m.type, locale);
        return {
          date: formatDateArabic(m.timestamp, locale),
          type: lbl.title,
          qty: `${lbl.sign}${m.quantity} ${c.pieceAbbr}`,
          stock: `${m.newStock} ${c.pieceAbbr}`,
          party: m.party || '—',
          notes: `${m.reference ? '#' + m.reference : ''} ${m.notes || ''}`.trim() || '—',
        };
      }),
      signatures: [
        { role: pdf.signStorekeeper, name: pdf.signStorekeeperName },
        { role: pdf.signExec, name: pdf.signExecName },
      ],
      footerNote: pdf.footer,
    };

    try {
      await exportReportPdf(config, `${pdf.filePrefix}_${product.code}_${exportDate}.pdf`);
      showToast(c.detail.toastExported);
    } catch (err) {
      console.error('Product detail PDF export failed:', err);
      showToast(c.detail.toastExportFallback, 'info');
      printCustomReportPdf(config);
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <PageContainer className="max-w-5xl mx-auto">
      <div className="flex items-center gap-2 text-sm text-text-muted">
        <button
          type="button"
          onClick={() => navigate('/inventory/items')}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 font-medium text-text-muted transition-colors duration-150 hover:text-text-heading"
        >
          <ArrowRight className="size-4 rtl-flip" />
          <span>{c.detail.inventoryList}</span>
        </button>
      </div>

      <PageHeader
        title={product.name}
        subtitle={product.code}
        primaryAction={
          isAdmin ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => navigate(productEditRoute(product.id))}
              icon={<Edit2 className="size-4" />}
            >
              {c.detail.editProduct}
            </Button>
          ) : undefined
        }
        secondaryActions={[
          ...(isAdmin
            ? [
                {
                  id: 'receive',
                  label: c.detail.receiveStock,
                  onClick: () => navigate(`/purchases/new?productId=${product.id}`),
                },
                {
                  id: 'sell',
                  label: c.detail.sellToMarket,
                  onClick: () => navigate(`/sales/new?productId=${product.id}`),
                },
                {
                  id: 'adjust',
                  label: c.detail.adjustStock,
                  onClick: () => {
                    setAdjustedQty(product.quantity.toString());
                    setAdjustReason(c.defaultAdjustReason);
                    setIsAdjusting(prev => !prev);
                  },
                },
              ]
            : []),
          {
            id: 'pdf',
            label: isExportingPdf ? c.detail.exporting : c.detail.exportPdf,
            onClick: () => void handleExportProductPdf(),
            loading: isExportingPdf,
          },
          ...(isAdmin
            ? [
                {
                  id: 'archive',
                  label: product.isArchived ? c.detail.restore : c.detail.archive,
                  onClick: () => setIsDeleteModalOpen(true),
                  disabled: isDeleting,
                },
              ]
            : []),
        ]}
      />

      {/* Maximum 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={c.detail.labelAvailable}
          value={product.quantity.toLocaleString('en-US')}
          unit={product.unit}
          tone={isOutOfStock ? 'danger' : isLowStock ? 'warning' : 'default'}
          hint={c.detail.cartonsHint(cartonsAvailable, piecesPerCarton)}
        />
        <StatCard
          label={c.detail.labelDamaged}
          value={(product.damagedQuantity || 0).toLocaleString('en-US')}
          unit={product.unit}
          tone={(product.damagedQuantity || 0) > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label={c.detail.labelWholesale}
          value={(product.wholesalePrice || product.salePrice).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          unit={c.currency}
          hint={c.detail.costHint(formatEGP(product.costPrice, locale))}
        />
        <StatCard
          label={c.detail.labelReorder}
          value={product.minStockLimit.toLocaleString('en-US')}
          unit={product.unit}
          hint={
            expiryStatus === 'expired' ? (
              <StatusDot tone="danger" label={c.detail.expired} />
            ) : expiryStatus === 'near' ? (
              <StatusDot tone="warning" label={c.detail.daysLeft(daysToExpiry!)} />
            ) : expiryStatus === 'safe' ? (
              <StatusDot tone="success" label={c.detail.safe} />
            ) : undefined
          }
        />
      </div>

      {/* Stock Adjustment Inline Form (Toggleable) */}
      {isAdjusting && (
        <form
          onSubmit={handleApplyAdjustment}
          className="rounded-lg border border-border-default bg-surface-card p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-text-heading">{c.detail.adjustTitle}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label={c.detail.newBalance(product.unit)}
              type="number"
              min="0"
              value={adjustedQty}
              onChange={e => setAdjustedQty(e.target.value)}
              required
            />
            <div className="sm:col-span-2">
              <Input
                label={c.detail.adjustReason}
                type="text"
                value={adjustReason || c.defaultAdjustReason}
                onChange={e => setAdjustReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="md" onClick={() => setIsAdjusting(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" size="md">
              {c.detail.saveAdjust}
            </Button>
          </div>
        </form>
      )}

      {/* Commercial Specifications & Progressive Disclosure */}
      <section className="rounded-lg border border-border-default bg-surface-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-4 border-b border-border-default pb-4">
          <h2 className="text-lg font-bold text-text-heading">{c.detail.specsTitle}</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowMoreSpecs(prev => !prev)}
          >
            {showMoreSpecs ? c.detail.less : c.detail.more}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-sm text-text-muted">{c.detail.mainBarcode}</span>
            <span className="mt-1 block font-semibold text-text-heading ltr-isolate">
              {product.barcode || '—'}
            </span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">{c.detail.category}</span>
            <span className="mt-1 block font-semibold text-text-heading">{product.category || '—'}</span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">{c.detail.supplier}</span>
            <span className="mt-1 block font-semibold text-text-heading">{product.supplierName || '—'}</span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">{c.detail.consumerPrice}</span>
            <span className="mt-1 block font-semibold text-text-heading tabular-nums">
              {formatEGP(product.salePrice, locale)}
            </span>
          </div>
        </div>

        {showMoreSpecs && (
          <div className="space-y-4 border-t border-border-default pt-4">
            <div className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <span className="block text-sm text-text-muted">{c.detail.brand}</span>
                <span className="mt-1 block font-semibold text-text-heading">{product.brand || '—'}</span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">{c.detail.storage}</span>
                <span className="mt-1 block font-semibold text-text-heading">{product.location || '—'}</span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">{c.detail.batch}</span>
                <span className="mt-1 block font-semibold text-text-heading ltr-isolate">
                  {product.batchNumber || '—'}
                </span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">{c.detail.expiry}</span>
                <span className="mt-1 block font-semibold text-text-heading">
                  {remainingExpiry ? formatDateArabic(remainingExpiry, locale) : '—'}
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-text-muted">{c.detail.extraBarcodes}</span>
                {isAdmin && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingBarcode(prev => !prev)}
                  >
                    {c.detail.linkBarcode}
                  </Button>
                )}
              </div>
              {Array.isArray(product.additionalBarcodes) && product.additionalBarcodes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {product.additionalBarcodes.map((addBar, idx) => (
                    <span
                      key={idx}
                      className="rounded-md bg-surface-muted px-2.5 py-1 text-sm text-text-heading ltr-isolate"
                    >
                      {addBar}
                    </span>
                  ))}
                </div>
              )}
              {isAddingBarcode && (
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    if (!newBarcodeVal.trim()) return;
                    await linkBarcodeToProduct(product.id, newBarcodeVal.trim());
                    setNewBarcodeVal('');
                    setIsAddingBarcode(false);
                  }}
                  className="mt-3 flex items-center gap-2"
                >
                  <Input
                    type="text"
                    value={newBarcodeVal}
                    onChange={e => setNewBarcodeVal(e.target.value)}
                    placeholder={c.detail.barcodePlaceholder}
                    dir="ltr"
                    autoFocus
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => setIsScannerOpen(true)}
                    icon={<Camera className="size-4" />}
                    aria-label={t('grid.scanCamera')}
                  />
                  <Button type="submit" variant="primary" size="md">
                    {c.detail.link}
                  </Button>
                </form>
              )}
            </div>

            {product.description && (
              <div>
                <span className="block text-sm text-text-muted">{c.detail.notes}</span>
                <p className="mt-1 text-base text-text-body">{product.description}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Product Batches Ledger (5 columns, 56px rows, 15px text) */}
      <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
        <div className="flex items-center justify-between border-b border-border-default px-6 py-4">
          <h2 className="text-lg font-bold text-text-heading">{c.detail.batchesTitle}</h2>
          <span className="text-sm text-text-muted tabular-nums">
            {c.detail.batchCount(
              product.batches && product.batches.length > 0
                ? product.batches.length
                : product.batchNumber
                  ? 1
                  : 0
            )}
          </span>
        </div>

        {(!product.batches || product.batches.length === 0) && !product.batchNumber ? (
          <p className="p-6 text-center text-base text-text-muted">{c.detail.noBatches}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[15px]">
              <thead className="border-b border-border-default bg-surface-muted text-sm text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">{c.detail.thBatch}</th>
                  <th className="px-4 py-3 font-semibold">{c.detail.thExpiry}</th>
                  <th className="px-4 py-3 text-end font-semibold">{c.detail.thRemaining}</th>
                  <th className="px-4 py-3 text-end font-semibold">{c.detail.thCost}</th>
                  <th className="px-4 py-3 font-semibold">{c.detail.thStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {(product.batches && product.batches.length > 0
                  ? product.batches
                  : [
                      {
                        id: 'fallback-batch',
                        batchNumber: product.batchNumber || c.fallbackBatch,
                        expiryDate: remainingExpiry || '',
                        remainingQuantity: product.quantity,
                        unitCost: product.costPrice,
                      },
                    ]
                ).map(batch => (
                  <tr key={batch.id} className="h-14 transition-colors duration-150 hover:bg-surface-muted/60">
                    <td className="px-4 py-3 font-semibold text-text-heading ltr-isolate">
                      {batch.batchNumber}
                    </td>
                    <td className="px-4 py-3 text-text-body">
                      {batch.expiryDate ? formatDateArabic(batch.expiryDate, locale) : '—'}
                    </td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">
                      {batch.remainingQuantity} {product.unit}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">
                      {formatEGP(batch.unitCost, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusDot
                        tone={batch.remainingQuantity > 0 ? 'success' : 'neutral'}
                        label={batch.remainingQuantity > 0 ? c.detail.batchActive : c.detail.batchDepleted}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Product Movements Ledger (5 columns, 56px rows, 15px text) */}
      <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
        <div className="flex items-center justify-between border-b border-border-default px-6 py-4">
          <h2 className="text-lg font-bold text-text-heading">{c.detail.movementsTitle}</h2>
          <span className="text-sm text-text-muted tabular-nums">{c.detail.movementCount(productMovements.length)}</span>
        </div>

        {productMovements.length === 0 ? (
          <p className="p-8 text-center text-base text-text-muted">{c.detail.noMovements}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[15px]">
              <thead className="border-b border-border-default bg-surface-muted text-sm text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">{c.detail.thOperation}</th>
                  <th className="px-4 py-3 text-end font-semibold">{c.detail.thQty}</th>
                  <th className="px-4 py-3 text-end font-semibold">{c.detail.thAfter}</th>
                  <th className="px-4 py-3 font-semibold">{c.detail.thParty}</th>
                  <th className="px-4 py-3 font-semibold">{c.detail.thDate}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {productMovements.map(m => {
                  const label = getMovementLabel(m.type, locale);
                  const isPositive = m.quantity > 0;
                  return (
                    <tr key={m.id} className="h-14 transition-colors duration-150 hover:bg-surface-muted/60">
                      <td className="px-4 py-3">
                        <StatusDot
                          tone={isPositive ? 'success' : 'danger'}
                          label={label.title}
                        />
                      </td>
                      <td
                        className={`px-4 py-3 text-end font-semibold tabular-nums ${
                          isPositive ? 'text-success-text' : 'text-danger-text'
                        }`}
                      >
                        {isPositive ? `+${m.quantity}` : m.quantity} {product.unit}
                      </td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums text-text-heading">
                        {m.newStock} {product.unit}
                      </td>
                      <td className="px-4 py-3 text-text-body">{m.party || '—'}</td>
                      <td className="px-4 py-3 text-text-muted">{formatDateArabic(m.timestamp, locale)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Barcode Scanner Modal for linking */}
      {isScannerOpen && (
        <BarcodeScanner
          unknownAction="callback"
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={async scannedCode => {
            setIsScannerOpen(false);
            await linkBarcodeToProduct(product.id, scannedCode);
          }}
          title={c.detail.scannerTitle(product.name)}
          subtitle={c.detail.scannerSubtitle}
        />
      )}

      {/* Confirm Delete Product Modal */}
      <ConfirmDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        title={product.isArchived ? c.detail.confirmRestoreTitle : c.detail.confirmArchiveTitle}
        itemName={`${product.name} (${product.code})`}
        itemTypeLabel={c.detail.itemType}
        description={
          product.isArchived
            ? c.detail.confirmRestoreDesc(product.name)
            : c.detail.confirmArchiveDesc(product.name)
        }
        warningMessage={product.isArchived ? undefined : c.detail.archiveWarning}
        confirmText={product.isArchived ? c.detail.confirmRestore : c.detail.confirmArchive}
        loadingText={product.isArchived ? c.detail.loadingRestore : c.detail.loadingArchive}
        isLoading={isDeleting}
      />
    </PageContainer>
  );
};
