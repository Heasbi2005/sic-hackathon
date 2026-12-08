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

export const ProductDetailPage: React.FC = () => {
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
  const [adjustReason, setAdjustReason] = useState('جرد دوري ومطابقة فعلية');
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
          <h2 className="text-xl font-bold text-text-heading">الصنف غير موجود</h2>
          <Button variant="primary" size="md" onClick={() => navigate('/inventory/items')}>
            الرجوع للمخزون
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
      showToast('من فضلك اكتب رصيد صحيح أكبر من أو يساوي الصفر', 'error');
      return;
    }

    const res = await stockAdjustment(product.id, qty, adjustReason);
    if (res.success) {
      showToast(`تم تعديل رصيد «${product.name}» إلى ${qty} ${product.unit}`);
      setIsAdjusting(false);
    } else {
      showToast(res.error || 'فشل تعديل الرصيد', 'error');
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
    const config: ReportPdfConfig = {
      title: 'بطاقة صنف وبيان حركة المستودع',
      subtitle: `${product.name} — كود SKU: ${product.code}`,
      badge: 'بطاقة صنف رسمية معتمدة',
      documentNumber: `ITEM-${product.code}`,
      profile: 'STANDARD_WIDE',
      metadata: [
        { label: 'كود SKU', value: product.code },
        { label: 'الباركود الدولي', value: product.barcode || '—' },
        { label: 'التصنيف والماركة', value: `${product.category} · ${product.brand || 'عام'}` },
        { label: 'الشركة الموردة', value: product.supplierName || 'شركة توريد عامة' },
        { label: 'تاريخ الصلاحية', value: remainingExpiry ? formatDateArabic(remainingExpiry) : 'غير محدد' },
        { label: 'موقع التخزين', value: product.location || 'المستودع الرئيسي' },
      ],
      summaryCards: [
        { label: 'الرصيد المتاح للبيع', value: `${product.quantity} قطعة`, hint: `يعادل ${cartonsAvailable} كرتونة` },
        { label: 'المخزون التالف', value: `${product.damagedQuantity || 0} قطعة`, hint: 'معزول ومستبعد' },
        { label: 'متوسط التكلفة', value: formatEGP(product.costPrice), hint: `قيمة المخزون: ${formatEGP(product.quantity * product.costPrice)}` },
        { label: 'سعر الجملة المتوقع', value: formatEGP(product.wholesalePrice || product.salePrice), hint: `القيمة المتوقعة: ${formatEGP(product.quantity * (product.wholesalePrice || product.salePrice))}` },
      ],
      columns: [
        { header: 'التاريخ', key: 'date', align: 'center', width: '15%' },
        { header: 'العملية', key: 'type', align: 'center', width: '15%' },
        { header: 'الكمية', key: 'qty', align: 'center', width: '12%' },
        { header: 'الرصيد بعدها', key: 'stock', align: 'center', width: '14%' },
        { header: 'الطرف / الجهة', key: 'party', align: 'right', width: '24%' },
        { header: 'المرجع والملاحظات', key: 'notes', align: 'right', width: '20%' },
      ],
      rows: productMovements.slice(0, 30).map(m => {
        const lbl = getMovementLabel(m.type);
        return {
          date: formatDateArabic(m.timestamp),
          type: lbl.title,
          qty: `${lbl.sign}${m.quantity} ق`,
          stock: `${m.newStock} ق`,
          party: m.party || '—',
          notes: `${m.reference ? '#' + m.reference : ''} ${m.notes || ''}`.trim() || '—',
        };
      }),
      signatures: [
        { role: 'أمين المخزن', name: 'أمين المستودع' },
        { role: 'المشرف العام والمدير التنفيذي', name: 'المدير العام' },
      ],
      footerNote: 'تم إصدار بطاقة الصنف آلياً عبر نظام Hesabi لإدارة المخازن والمبيعات · 2026',
    };

    try {
      await exportReportPdf(config, `بطاقة_صنف_${product.code}_${exportDate}.pdf`);
      showToast('تم تصدير بطاقة الصنف كملف PDF بنجاح');
    } catch (err) {
      console.error('Product detail PDF export failed:', err);
      showToast('تعذر تصدير ملف PDF، جاري فتح الطباعة', 'info');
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
          <span>قائمة المخزون</span>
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
              تعديل الصنف
            </Button>
          ) : undefined
        }
        secondaryActions={[
          ...(isAdmin
            ? [
                {
                  id: 'receive',
                  label: 'استلام بضاعة',
                  onClick: () => navigate(`/purchases/new?productId=${product.id}`),
                },
                {
                  id: 'sell',
                  label: 'صرف لماركت',
                  onClick: () => navigate(`/sales/new?productId=${product.id}`),
                },
                {
                  id: 'adjust',
                  label: 'تسوية جرد',
                  onClick: () => {
                    setAdjustedQty(product.quantity.toString());
                    setIsAdjusting(prev => !prev);
                  },
                },
              ]
            : []),
          {
            id: 'pdf',
            label: isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF',
            onClick: () => void handleExportProductPdf(),
            loading: isExportingPdf,
          },
          ...(isAdmin
            ? [
                {
                  id: 'archive',
                  label: product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف',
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
          label="الرصيد المتاح"
          value={product.quantity.toLocaleString('en-US')}
          unit={product.unit}
          tone={isOutOfStock ? 'danger' : isLowStock ? 'warning' : 'default'}
          hint={`${cartonsAvailable} كرتونة (${piecesPerCarton} ق)`}
        />
        <StatCard
          label="المخزون التالف"
          value={(product.damagedQuantity || 0).toLocaleString('en-US')}
          unit={product.unit}
          tone={(product.damagedQuantity || 0) > 0 ? 'warning' : 'default'}
        />
        <StatCard
          label="سعر الجملة"
          value={(product.wholesalePrice || product.salePrice).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          unit="ج.م"
          hint={`تكلفة ${formatEGP(product.costPrice)}`}
        />
        <StatCard
          label="حد إعادة الطلب"
          value={product.minStockLimit.toLocaleString('en-US')}
          unit={product.unit}
          hint={
            expiryStatus === 'expired' ? (
              <StatusDot tone="danger" label="منتهي" />
            ) : expiryStatus === 'near' ? (
              <StatusDot tone="warning" label={`متبقي ${daysToExpiry} يوم`} />
            ) : expiryStatus === 'safe' ? (
              <StatusDot tone="success" label="صالح" />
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
          <h2 className="text-base font-bold text-text-heading">تسوية رصيد الصنف</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label={`الرصيد الفعلي الجديد (${product.unit})`}
              type="number"
              min="0"
              value={adjustedQty}
              onChange={e => setAdjustedQty(e.target.value)}
              required
            />
            <div className="sm:col-span-2">
              <Input
                label="سبب التسوية"
                type="text"
                value={adjustReason}
                onChange={e => setAdjustReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="md" onClick={() => setIsAdjusting(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="md">
              حفظ التسوية
            </Button>
          </div>
        </form>
      )}

      {/* Commercial Specifications & Progressive Disclosure */}
      <section className="rounded-lg border border-border-default bg-surface-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-4 border-b border-border-default pb-4">
          <h2 className="text-lg font-bold text-text-heading">البيانات الأساسية</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowMoreSpecs(prev => !prev)}
          >
            {showMoreSpecs ? 'أقل' : 'المزيد'}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-sm text-text-muted">الباركود الرئيسي</span>
            <span className="mt-1 block font-semibold text-text-heading ltr-isolate">
              {product.barcode || '—'}
            </span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">التصنيف</span>
            <span className="mt-1 block font-semibold text-text-heading">{product.category || '—'}</span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">المورد</span>
            <span className="mt-1 block font-semibold text-text-heading">{product.supplierName || '—'}</span>
          </div>
          <div>
            <span className="block text-sm text-text-muted">سعر المستهلك</span>
            <span className="mt-1 block font-semibold text-text-heading tabular-nums">
              {formatEGP(product.salePrice)}
            </span>
          </div>
        </div>

        {showMoreSpecs && (
          <div className="space-y-4 border-t border-border-default pt-4">
            <div className="grid grid-cols-1 gap-4 text-base sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <span className="block text-sm text-text-muted">الماركة</span>
                <span className="mt-1 block font-semibold text-text-heading">{product.brand || '—'}</span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">مكان التخزين</span>
                <span className="mt-1 block font-semibold text-text-heading">{product.location || '—'}</span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">رقم التشغيلة</span>
                <span className="mt-1 block font-semibold text-text-heading ltr-isolate">
                  {product.batchNumber || '—'}
                </span>
              </div>
              <div>
                <span className="block text-sm text-text-muted">تاريخ الصلاحية</span>
                <span className="mt-1 block font-semibold text-text-heading">
                  {remainingExpiry ? formatDateArabic(remainingExpiry) : '—'}
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-text-muted">أكواد باركود إضافية</span>
                {isAdmin && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingBarcode(prev => !prev)}
                  >
                    ربط كود إضافي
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
                    placeholder="كود الكرتونة أو GTIN..."
                    dir="ltr"
                    autoFocus
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => setIsScannerOpen(true)}
                    icon={<Camera className="size-4" />}
                    aria-label="مسح بالكاميرا"
                  />
                  <Button type="submit" variant="primary" size="md">
                    ربط
                  </Button>
                </form>
              )}
            </div>

            {product.description && (
              <div>
                <span className="block text-sm text-text-muted">ملاحظات</span>
                <p className="mt-1 text-base text-text-body">{product.description}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Product Batches Ledger (5 columns, 56px rows, 15px text) */}
      <section className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
        <div className="flex items-center justify-between border-b border-border-default px-6 py-4">
          <h2 className="text-lg font-bold text-text-heading">التشغيلات والصلاحية</h2>
          <span className="text-sm text-text-muted tabular-nums">
            {product.batches && product.batches.length > 0
              ? product.batches.length
              : product.batchNumber
                ? 1
                : 0}{' '}
            تشغيلة
          </span>
        </div>

        {(!product.batches || product.batches.length === 0) && !product.batchNumber ? (
          <p className="p-6 text-center text-base text-text-muted">لا توجد تشغيلات مسجلة</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[15px]">
              <thead className="border-b border-border-default bg-surface-muted text-sm text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">رقم التشغيلة</th>
                  <th className="px-4 py-3 font-semibold">الصلاحية</th>
                  <th className="px-4 py-3 text-end font-semibold">المتبقي</th>
                  <th className="px-4 py-3 text-end font-semibold">التكلفة</th>
                  <th className="px-4 py-3 font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {(product.batches && product.batches.length > 0
                  ? product.batches
                  : [
                      {
                        id: 'fallback-batch',
                        batchNumber: product.batchNumber || 'دفعة أول المدة',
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
                      {batch.expiryDate ? formatDateArabic(batch.expiryDate) : '—'}
                    </td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">
                      {batch.remainingQuantity} {product.unit}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">
                      {formatEGP(batch.unitCost)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusDot
                        tone={batch.remainingQuantity > 0 ? 'success' : 'neutral'}
                        label={batch.remainingQuantity > 0 ? 'نشطة' : 'مستنفذة'}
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
          <h2 className="text-lg font-bold text-text-heading">سجل حركات الصنف</h2>
          <span className="text-sm text-text-muted tabular-nums">{productMovements.length} حركة</span>
        </div>

        {productMovements.length === 0 ? (
          <p className="p-8 text-center text-base text-text-muted">لا توجد حركات مسجلة بعد</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-[15px]">
              <thead className="border-b border-border-default bg-surface-muted text-sm text-text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">العملية</th>
                  <th className="px-4 py-3 text-end font-semibold">الكمية</th>
                  <th className="px-4 py-3 text-end font-semibold">الرصيد بعد</th>
                  <th className="px-4 py-3 font-semibold">الجهة</th>
                  <th className="px-4 py-3 font-semibold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {productMovements.map(m => {
                  const label = getMovementLabel(m.type);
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
                      <td className="px-4 py-3 text-text-muted">{formatDateArabic(m.timestamp)}</td>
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
          title={`مسح باركود إضافي لربطه بـ «${product.name}»`}
          subtitle="امسح باركود الكرتونة أو الـ Pack لربطه فورياً بهذا الصنف"
        />
      )}

      {/* Confirm Delete Product Modal */}
      <ConfirmDeleteModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleConfirmDelete}
        title={product.isArchived ? 'إعادة تفعيل الصنف' : 'تأكيد إيقاف الصنف'}
        itemName={`${product.name} (${product.code})`}
        itemTypeLabel="الصنف"
        description={
          product.isArchived
            ? `هل تريد إعادة تفعيل الصنف «${product.name}» ليظهر في العمليات الجديدة؟`
            : `سيتم إيقاف الصنف «${product.name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`
        }
        warningMessage={product.isArchived ? undefined : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.'}
        confirmText={product.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
        loadingText={product.isArchived ? 'جارٍ التفعيل...' : 'جارٍ الإيقاف...'}
        isLoading={isDeleting}
      />
    </PageContainer>
  );
};
