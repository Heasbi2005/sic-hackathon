import { earliestRemainingExpiry, expiryDays } from '../utils/expiry';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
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

  const product = products.find(p => p.id === params.productId);

  if (!product) {
    return (
      <div className="max-w-2xl mx-auto my-12 text-center p-8 bg-white rounded-2xl border border-slate-200">
        <Boxes className="w-12 h-12 text-slate-400 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-800">الصنف غير موجود أو تم حذفه</h2>
        <p className="text-sm text-slate-500 mt-1 mb-4">
          تأكد من رقم الصنف أو ارجع لصفحة المخزون الرئيسية
        </p>
        <button
          onClick={() => navigate('/inventory')}
          className="px-4 py-2 bg-indigo-600 text-white rounded-xl font-semibold text-sm hover:bg-indigo-700"
        >
          الرجوع للمخزون
        </button>
      </div>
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
      navigate('/inventory');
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
        { role: 'أمين المخزن', name: 'أحمد محمود رضوان' },
        { role: 'المشرف العام والمدير التنفيذي', name: 'م/ وائل بهنسي' },
      ],
      footerNote: 'تم إصدار بطاقة الصنف آلياً عبر نظام V-Inventory لإدارة المخازن والمبيعات · AI Village 2026',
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
    <div className="space-y-6 max-w-5xl mx-auto" dir="rtl">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <button
              onClick={() => navigate('/inventory')}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              قائمة المخزون
            </button>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-semibold text-indigo-600">{product.name}</span>
          </div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {product.name}
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-mono">
              {product.code}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleExportProductPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition-colors cursor-pointer shadow-xs active:scale-95 disabled:opacity-50"
            title="تصدير وتحميل بطاقة الصنف وسجل حركته كملف PDF"
          >
            <Download className={`w-4 h-4 text-indigo-600 ${isExportingPdf ? 'animate-bounce' : ''}`} />
            <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير بطاقة الصنف PDF'}</span>
          </button>

          {isAdmin ? (
            <>
              <button
                onClick={() => navigate(`/stock-in?productId=${product.id}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>استلام بضاعة</span>
              </button>

              <button
                onClick={() => navigate(`/stock-out?productId=${product.id}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>صرف لماركت</span>
              </button>

              <button
                onClick={() => navigate(`/products/${product.id}/edit`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-colors cursor-pointer"
              >
                <Edit2 className="w-4 h-4" />
                <span>تعديل الصنف</span>
              </button>

              <button
                onClick={() => {
                  setAdjustedQty(product.quantity.toString());
                  setIsAdjusting(prev => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                <Sliders className="w-4 h-4" />
                <span>تسوية جرد</span>
              </button>

              <button
                onClick={() => setIsDeleteModalOpen(true)}
                disabled={isDeleting}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                title={product.isArchived ? 'إعادة تفعيل الصنف' : 'إيقاف الصنف'}
              >
                {product.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
              </button>
            </>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold">
              <ShieldCheck className="w-4 h-4 text-slate-500" />
              <span>حساب مشاهد (للاطلاع والقراءة فقط)</span>
            </div>
          )}
        </div>
      </div>

      {/* Stock Level Card */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Quantity Available */}
        <div className={`p-5 rounded-2xl border ${
          isOutOfStock
            ? 'bg-rose-50 border-rose-200'
            : isLowStock
            ? 'bg-amber-50 border-amber-200'
            : 'bg-white border-slate-200'
        }`}>
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span>الرصيد المتاح للبيع:</span>
            {isOutOfStock ? (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">منتهي</span>
            ) : isLowStock ? (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">قرب يخلص</span>
            ) : (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">متوفر</span>
            )}
          </div>
          <div className="text-3xl font-extrabold text-slate-900 tabular-nums">
            {product.quantity} <span className="text-base font-normal text-slate-500">{product.unit}</span>
          </div>
          <p className="text-xs text-slate-600 mt-2 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-indigo-600" />
            يعادل: <strong>{cartonsAvailable}</strong> كرتونة ({piecesPerCarton} قطعة/كرتونة)
          </p>
        </div>

        {/* Damaged / Quarantine Stock */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500 mb-1">المخزون التالف والمعزول:</div>
          <div className="text-3xl font-extrabold text-amber-600 tabular-nums">
            {product.damagedQuantity || 0} <span className="text-base font-normal text-slate-500">{product.unit}</span>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            مرتجعات تالفة أو كراتين مكسورة تحت التسوية مع المورد
          </p>
        </div>

        {/* Wholesale Price */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500 mb-1">سعر بيع الجملة للقطعة:</div>
          <div className="text-2xl font-extrabold text-indigo-600 tabular-nums">
            {formatEGP(product.wholesalePrice || product.salePrice)}
          </div>
          <p className="text-xs text-slate-500 mt-2">
            سعر الكرتونة جملة: <strong>{formatEGP((product.wholesalePrice || product.salePrice) * piecesPerCarton)}</strong>
          </p>
        </div>

        {/* Reorder Limit */}
        <div className="p-5 rounded-2xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500 mb-1">حد إعادة الطلب (الأمان):</div>
          <div className="text-2xl font-extrabold text-slate-800 tabular-nums">
            {product.minStockLimit} <span className="text-base font-normal text-slate-500">{product.unit}</span>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            تكلفة الشراء: <strong>{formatEGP(product.costPrice)}</strong> / {product.unit}
          </p>
        </div>
      </div>

      {/* Stock Adjustment Inline Form (Toggleable) */}
      {isAdjusting && (
        <form onSubmit={handleApplyAdjustment} className="p-5 bg-indigo-50/70 border border-indigo-200 rounded-2xl space-y-4 animate-in fade-in duration-150">
          <div className="flex items-center gap-2 text-indigo-900 font-bold text-sm">
            <Sliders className="w-4 h-4 text-indigo-600" />
            <span>تسوية رصيد الصنف بعد الجرد الفعلي</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                الرصيد الفعلي الجديد ({product.unit})
              </label>
              <input
                type="number"
                min="0"
                value={adjustedQty}
                onChange={e => setAdjustedQty(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                سبب التسوية والملاحظات
              </label>
              <input
                type="text"
                value={adjustReason}
                onChange={e => setAdjustReason(e.target.value)}
                placeholder="مثال: جرد دوري شهري / كسر أثناء التستيف"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAdjusting(false)}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs"
            >
              حفظ التسوية وتحديث الرصيد
            </button>
          </div>
        </form>
      )}

      {/* Product Details Specs Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
          المواصفات والبيانات التجارية
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-y-4 gap-x-6 text-sm">
          <div className="sm:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between">
              <span className="block text-xs text-slate-400">الباركود التجاري والأكواد الإضافية:</span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsAddingBarcode(prev => !prev)}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>ربط كود إضافي</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5 mt-1.5">
              <div className="flex items-center gap-2">
                <Barcode className="w-4 h-4 text-indigo-500" />
                <span className="font-mono font-bold text-slate-900" dir="ltr">
                  {product.barcode || 'غير مسجل'}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">رئيسي</span>
              </div>

              {Array.isArray(product.additionalBarcodes) && product.additionalBarcodes.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {product.additionalBarcodes.map((addBar, idx) => (
                    <span key={idx} className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200" dir="ltr">
                      {addBar}
                    </span>
                  ))}
                </div>
              )}

              {/* Inline Add Barcode Box */}
              {isAddingBarcode && (
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    if (!newBarcodeVal.trim()) return;
                    await linkBarcodeToProduct(product.id, newBarcodeVal.trim());
                    setNewBarcodeVal('');
                    setIsAddingBarcode(false);
                  }}
                  className="mt-2 p-2 bg-slate-50 rounded-xl border border-indigo-100 flex items-center gap-1.5 text-xs"
                >
                  <input
                    type="text"
                    value={newBarcodeVal}
                    onChange={e => setNewBarcodeVal(e.target.value)}
                    placeholder="كود الكرتونة أو GTIN..."
                    className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    dir="ltr"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                    title="مسح بالكاميرا"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs"
                  >
                    ربط
                  </button>
                </form>
              )}
            </div>
          </div>

          <div>
            <span className="block text-xs text-slate-400">الماركة / الشركة المنتجة:</span>
            <span className="font-semibold text-slate-800 mt-1 block">
              {product.brand || 'غير محدد'}
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">التصنيف:</span>
            <span className="font-semibold text-slate-800 mt-1 block">
              {product.category}
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">وحدة التخزين والقياس:</span>
            <span className="font-semibold text-slate-800 mt-1 block">
              {product.unit} (الكرتونة = {piecesPerCarton} قطعة)
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">المورد المعتمد:</span>
            <span className="font-semibold text-slate-800 mt-1 block">
              {product.supplierName || 'غير مسجل'}
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">مكان التخزين بالمخزن:</span>
            <span className="font-semibold text-slate-800 mt-1 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              {product.location}
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">رقم التشغيلة / الدفعة (Batch/Lot):</span>
            <span className="font-mono font-semibold text-slate-800 mt-1 block">
              {product.batchNumber || 'غير محدد'}
            </span>
          </div>

          <div>
            <span className="block text-xs text-slate-400">تاريخ انتهاء الصلاحية:</span>
            <div className="flex items-center gap-2 mt-1">
              <span className="font-semibold text-slate-800">
                {remainingExpiry ? formatDateArabic(remainingExpiry) : 'غير مسجل'}
              </span>
              {expiryStatus === 'expired' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">منتهي</span>
              )}
              {expiryStatus === 'near' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  متبقي {daysToExpiry} يوم
                </span>
              )}
              {expiryStatus === 'safe' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">صالح</span>
              )}
            </div>
          </div>

          <div>
            <span className="block text-xs text-slate-400">سعر بيع المستهلك (القطاعي):</span>
            <span className="font-semibold text-slate-800 mt-1 block">
              {formatEGP(product.salePrice)}
            </span>
          </div>
        </div>

        {product.description && (
          <div className="pt-3 border-t border-slate-100">
            <span className="block text-xs text-slate-400 mb-1">وصف الصنف وملاحظات:</span>
            <p className="text-sm text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100">
              {product.description}
            </p>
          </div>
        )}
      </div>

      {/* Product Batches Ledger (سجل التشغيلات والدفعات وتواريخ الصلاحية) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                سجل تشغيلات وتواريخ الصلاحية (Product Batches)
              </h2>
              <p className="text-xs text-slate-500">
                تتبع مستقل لأرقام الـ Lot، وتواريخ الصلاحية، والرصيد المتبقي لكل تشغيلة
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-100">
            {product.batches && product.batches.length > 0 ? product.batches.length : (product.batchNumber ? 1 : 0)} تشغيلة
          </span>
        </div>

        {(!product.batches || product.batches.length === 0) && !product.batchNumber ? (
          <div className="p-6 text-center text-slate-400 text-xs">
            لا توجد تشغيلات مسجلة بشكل منفصل لهذا الصنف حالياً. يتم تسجيل التشغيلات آلياً عند استلام فواتير التوريد.
          </div>
        ) : (
          <>
            {/* Desktop Batches Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">رقم التشغيلة (Lot)</th>
                    <th className="py-3 px-4 font-bold">تاريخ الصلاحية</th>
                    <th className="py-3 px-4 font-bold">الكمية المستلمة</th>
                    <th className="py-3 px-4 font-bold">الرصيد المتبقي</th>
                    <th className="py-3 px-4 font-bold">سعر التكلفة</th>
                    <th className="py-3 px-4 font-bold">مرجع الشحنة</th>
                    <th className="py-3 px-4 font-bold">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {product.batches && product.batches.length > 0 ? (
                    product.batches.map(batch => (
                      <tr key={batch.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 font-mono font-bold text-indigo-700" dir="ltr">
                          {batch.batchNumber}
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-bold">
                          {batch.expiryDate ? formatDateArabic(batch.expiryDate) : '—'}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {batch.receivedQuantity} {product.unit}
                        </td>
                        <td className="py-3 px-4 font-bold text-emerald-600">
                          {batch.remainingQuantity} {product.unit}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700">
                          {formatEGP(batch.unitCost)}
                        </td>
                        <td className="py-3 px-4 text-slate-500 font-mono">
                          {batch.purchaseInvoiceNumber || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            batch.remainingQuantity > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {batch.remainingQuantity > 0 ? 'نشطة ومتوفرة' : 'مستنفذة'}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 font-mono font-bold text-indigo-700" dir="ltr">
                        {product.batchNumber || 'دفعة أول المدة'}
                      </td>
                      <td className="py-3 px-4 text-slate-700 font-bold">
                        {remainingExpiry ? formatDateArabic(remainingExpiry) : '—'}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">
                        {product.quantity} {product.unit}
                      </td>
                      <td className="py-3 px-4 font-bold text-emerald-600">
                        {product.quantity} {product.unit}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {formatEGP(product.costPrice)}
                      </td>
                      <td className="py-3 px-4 text-slate-500 font-mono">
                        رصيد افتتاحي
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          نشطة
                        </span>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Batches Cards */}
            <div className="sm:hidden p-3 space-y-3">
              {(product.batches && product.batches.length > 0 ? product.batches : [{
                id: 'fallback-batch',
                batchNumber: product.batchNumber || 'دفعة أول المدة',
                expiryDate: product.expiryDate || '',
                receivedQuantity: product.quantity,
                remainingQuantity: product.quantity,
                unitCost: product.costPrice,
                purchaseInvoiceNumber: 'رصيد افتتاحي'
              }]).map(batch => (
                <div
                  key={batch.id}
                  className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-indigo-700">{batch.batchNumber}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      batch.remainingQuantity > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {batch.remainingQuantity > 0 ? 'نشطة ومتوفرة' : 'مستنفذة'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">الصلاحية:</span>
                      <span className="font-bold text-slate-700">
                        {batch.expiryDate ? formatDateArabic(batch.expiryDate) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">المتبقي:</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {batch.remainingQuantity} {product.unit}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">التكلفة:</span>
                      <span className="font-mono font-bold text-slate-800">
                        {formatEGP(batch.unitCost)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">المرجع:</span>
                      <span className="font-mono text-slate-600">
                        {batch.purchaseInvoiceNumber || '—'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Product Movements Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">
              سجل حركات المخزون لهذا الصنف
            </h2>
          </div>
          <span className="text-xs text-slate-500 font-semibold">
            {productMovements.length} حركة مسجلة
          </span>
        </div>

        {productMovements.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            لسه مفيش أي حركات استلام أو صرف مسجلة لهذا الصنف بعد
          </div>
        ) : (
          <>
            {/* Desktop Movements Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold">نوع الحركة</th>
                    <th className="py-3 px-4 font-bold">الكمية</th>
                    <th className="py-3 px-4 font-bold">الرصيد بعد الحركة</th>
                    <th className="py-3 px-4 font-bold">الجهة / العميل</th>
                    <th className="py-3 px-4 font-bold">رقم الإذن / الفاتورة</th>
                    <th className="py-3 px-4 font-bold">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {productMovements.map(m => {
                    const label = getMovementLabel(m.type);
                    const isPositive = m.quantity > 0;
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold ${label.badgeClass}`}>
                            {label.title}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold font-mono text-sm">
                          <span className={isPositive ? 'text-emerald-600' : 'text-rose-600'}>
                            {isPositive ? `+${m.quantity}` : m.quantity} {product.unit}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold font-mono text-slate-900">
                          {m.newStock} {product.unit}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {m.party || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500">
                          {m.reference || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          {formatDateArabic(m.timestamp)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Movements Cards */}
            <div className="sm:hidden p-3 space-y-3">
              {productMovements.map(m => {
                const label = getMovementLabel(m.type);
                const isPositive = m.quantity > 0;
                return (
                  <div
                    key={m.id}
                    className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] ${label.badgeClass}`}>
                        {label.title}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {formatDateArabic(m.timestamp)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-slate-400 block">الكمية:</span>
                        <span className={`font-mono font-bold text-sm ${isPositive ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {isPositive ? `+${m.quantity}` : m.quantity} {product.unit}
                        </span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">الرصيد بعد الحركة:</span>
                        <span className="font-mono font-bold text-slate-900 text-sm">
                          {m.newStock} {product.unit}
                        </span>
                      </div>
                    </div>

                    {(m.party || m.reference) && (
                      <div className="pt-1.5 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-600">
                        <span>الجهة: <strong className="text-slate-800">{m.party || '—'}</strong></span>
                        <span className="font-mono text-slate-500">{m.reference || ''}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Barcode Scanner Modal for linking */}
      {isScannerOpen && (
        <BarcodeScanner
          unknownAction="callback"
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={async (scannedCode) => {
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
        description={product.isArchived
          ? `هل تريد إعادة تفعيل الصنف «${product.name}» ليظهر في العمليات الجديدة؟`
          : `سيتم إيقاف الصنف «${product.name}» مع الاحتفاظ بالفواتير والحركات القديمة. يجب أن يكون رصيده صفراً.`}
        warningMessage={product.isArchived ? undefined : 'الإيقاف لا يحذف التاريخ ولا يغيّر رصيد الخزينة.'}
        confirmText={product.isArchived ? 'إعادة التفعيل' : 'إيقاف الصنف'}
        loadingText={product.isArchived ? 'جارٍ التفعيل...' : 'جارٍ الإيقاف...'}
        isLoading={isDeleting}
      />
    </div>
  );
};
