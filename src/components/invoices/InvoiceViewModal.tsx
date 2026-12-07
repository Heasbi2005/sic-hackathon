import { apiFetch } from '../../services/api';
import { InvoiceNotes, InvoiceNotesField } from './InvoiceNotes';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Printer,
  FileText,
  Calendar,
  Building,
  User,
  Package,
  Layers,
  Tag,
  Percent,
  CheckCircle2,
  DollarSign,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Download,
  Receipt,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatEGP, formatDateArabic } from '../../utils/inventory';
import { PurchaseInvoice, StockOutInvoice, InventoryReturn } from '../../types/inventory';
import { exportInvoicePdf, printInvoicePdf, PrintableInvoice, PrintProfileName } from '../../utils/pdfExport';
import { useInventory } from '../../context/InventoryContext';
import { useAuth } from '../../context/AuthContext';
import { getInvoicePaymentSnapshot } from '../../utils/accounting';
import { brandConfig } from '../../config/brand';

export type { PrintableInvoice };

interface InvoiceViewModalProps {
  invoice: PrintableInvoice | null;
  onClose: () => void;
  onDelete?: (invoice: PrintableInvoice) => void;
  storeName?: string;
}

export const InvoiceViewModal: React.FC<InvoiceViewModalProps> = ({
  invoice,
  onClose,
  onDelete,
  storeName = 'مخازن Hesabi',
}) => {
  const { showToast, paymentVouchers, refreshData, updateDocumentNotes, appSettings } = useInventory();
  const [printProfile, setPrintProfile] = useState<PrintProfileName>(
    () => (appSettings?.defaultPrintProfile as PrintProfileName) || 'A4'
  );
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const { currentUser } = useAuth();
  const [notesDraft,setNotesDraft]=useState('');
  const [savedNotes,setSavedNotes]=useState<string|undefined>(undefined);
  const [legacyPaid,setLegacyPaid]=useState('');
  const [isSavingNotes,setIsSavingNotes]=useState(false);
  useEffect(()=>{setNotesDraft(invoice?.data.notes || '');setSavedNotes(invoice?.data.notes);},[invoice?.data.id,invoice?.data.notes]);

  if (!invoice) return null;

  // Render content based on invoice type
  const renderHeader = () => {
    if (invoice.type === 'purchase') {
      const d = invoice.data;
      return {
        badge: 'فاتورة توريد واستلام بضاعة',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        icon: <ArrowDownLeft className="w-5 h-5 text-emerald-600" />,
        number: d.invoiceNumber,
        date: d.date,
        partyLabel: 'شركة التوريد / المورد',
        partyName: d.supplierName,
        secondaryLabel: d.delegateName ? 'المندوب المسلّم' : undefined,
        secondaryValue: d.delegateName ? `${d.delegateName} ${d.delegatePhone ? `(${d.delegatePhone})` : ''}` : undefined,
        status: d.paymentStatus === 'paid' ? 'مدفوعة بالكامل' : d.paymentStatus === 'credit' ? 'آجل - فلوس علينا للمورد' : d.paymentStatus === 'overpaid' ? 'دفعة زيادة - فلوس لينا' : 'سداد جزئي',
      };
    }
    if (invoice.type === 'stock_out') {
      const d = invoice.data;
      return {
        badge: 'إذن صرف وفاتورة توزيع',
        badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        icon: <ArrowUpRight className="w-5 h-5 text-indigo-600" />,
        number: d.invoiceNumber,
        date: d.date,
        partyLabel: 'العميل / السوبرماركت المستلم',
        partyName: d.customerName,
        secondaryLabel: d.customerPhone ? 'رقم الهاتف' : undefined,
        secondaryValue: d.customerPhone,
        status: d.paymentStatus === 'paid' ? 'مسددة بالكامل' : d.paymentStatus === 'credit' ? 'آجل - فلوس لينا عند العميل' : d.paymentStatus === 'overpaid' ? 'دفعة زيادة - فلوس علينا للعميل' : 'سداد جزئي',
      };
    }
    if (invoice.type === 'supplier_return') {
      const d = invoice.data;
      return {
        badge: 'سند إشعار خصم مرتجع لمورد',
        badgeColor: 'bg-rose-100 text-rose-800 border-rose-200',
        icon: <RotateCcw className="w-5 h-5 text-rose-600" />,
        number: d.id,
        date: d.timestamp,
        partyLabel: 'المورد المسترجع إليه',
        partyName: d.party,
        secondaryLabel: d.originalReference ? 'مرجع فاتورة التوريد' : undefined,
        secondaryValue: d.originalReference,
        status: 'معتمد ومخصوم من المخزون',
      };
    }
    // customer return
    const d = invoice.data;
    return {
      badge: 'سند استلام مرتجع عميل',
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-200',
      icon: <RotateCcw className="w-5 h-5 text-amber-600" />,
      number: d.id,
      date: d.timestamp,
      partyLabel: 'العميل المرتجع منه',
      partyName: d.party,
      secondaryLabel: d.originalReference ? 'مرجع فاتورة الصرف/البيع' : undefined,
      secondaryValue: d.originalReference,
      status: d.disposition === 'resaleable' ? 'صالح - أُعيد للبيع' : d.disposition === 'damaged' ? 'تالف - حُجز في مخزن التوالف' : 'تحت الفحص',
    };
  };


  const headerInfo = renderHeader();
  const financialInvoice = invoice.type === 'purchase' || invoice.type === 'stock_out' ? invoice.data : null;
  const paymentSnapshot = financialInvoice ? getInvoicePaymentSnapshot(financialInvoice) : null;
  const linkedVouchers = financialInvoice
    ? paymentVouchers.filter(voucher =>
        voucher.allocations.some(allocation => allocation.invoiceId === financialInvoice.id)
      )
    : [];

  const handleExportPdf = async () => {
    if (!invoice || isExportingPdf) return;
    setIsExportingPdf(true);
    const docTitle = `فاتورة_${headerInfo.number}_${headerInfo.partyName || 'مستند'}`;
    try {
      await exportInvoicePdf({...invoice,data:{...invoice.data,notes:savedNotes}} as PrintableInvoice, {
        fileName: docTitle,
        profile: printProfile,
        storeName,
      });
      showToast('تم تصدير الفاتورة كملف PDF بنجاح');
    } catch (err) {
      console.error('Invoice PDF export failed:', err);
      showToast('تعذر إنشاء ملف PDF. أعد المحاولة أو استخدم زر الطباعة.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    printInvoicePdf({...invoice,data:{...invoice.data,notes:savedNotes}} as PrintableInvoice, {
      profile: printProfile,
      storeName,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      dir="rtl"
    >
      <div className="relative bg-white rounded-3xl shadow-2xl max-w-4xl w-full my-auto overflow-hidden border border-slate-200 printable-area">
        {/* Chrome Action Bar (Hidden in Print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">منظومة طباعة وتصدير الفواتير PDF</h2>
              <p className="text-xs text-slate-300 font-mono" dir="ltr">{headerInfo.number}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto justify-end">
            {/* Format Selector */}
            <div className="flex items-center gap-1 p-1 bg-white/10 rounded-xl text-xs font-bold text-white">
              <button
                type="button"
                onClick={() => setPrintProfile('A4')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  printProfile === 'A4' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                }`}
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPrintProfile('STANDARD_WIDE')}
                 className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                   printProfile === 'STANDARD_WIDE' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                 }`}
               >
                 مستند عريض رسمي
              </button>
              <button
                type="button"
                 onClick={() => setPrintProfile('THERMAL_80')}
                 className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                   printProfile === 'THERMAL_80' ? 'bg-white text-slate-900 shadow-xs' : 'hover:bg-white/10'
                }`}
              >
                حراري (80mm)
              </button>
            </div>

            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
              title="تصدير وحفظ الفاتورة كملف PDF"
            >
              <Download className={`w-4 h-4 ${isExportingPdf ? 'animate-bounce' : ''}`} />
              <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}</span>
            </button>

            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
              title="طباعة فورية على الطابعة"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة</span>
            </button>

            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(invoice);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-600/90 hover:bg-rose-600 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
                title="إلغاء وحذف هذا المستند نهائياً"
              >
                <Trash2 className="w-4 h-4" />
                <span>حذف وإلغاء</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Content Area */}
        {printProfile === 'THERMAL_80' ? (
          /* 80mm Thermal Slip Layout */
          <div className="p-6 bg-slate-50 flex justify-center">
            <div className="w-full max-w-[340px] bg-white border border-dashed border-slate-300 p-5 rounded-xl font-mono text-xs space-y-3 text-slate-900 leading-relaxed shadow-xs">
              <div className="text-center pb-3 border-b border-dashed border-slate-300 space-y-1">
                <img
                  src={brandConfig.logoSrc || '/assets/hesabi-logo.svg'}
                  alt="Hesabi"
                  className="w-10 h-10 mx-auto object-contain mb-1"
                />
                <h3 className="font-bold text-sm font-sans">{storeName}</h3>
                <div className="font-bold text-indigo-700 pt-1">{headerInfo.badge}</div>
                <div className="text-slate-800 font-bold">{headerInfo.number}</div>
                <div className="text-[10px] text-slate-500">{new Date(headerInfo.date).toLocaleString('ar-EG-u-nu-latn')}</div>
                <div className="text-[11px] font-sans pt-1">
                  <strong>{headerInfo.partyLabel}:</strong> {headerInfo.partyName}
                </div>
              </div>

              {/* Items in thermal slip */}
              <div className="py-2 border-b border-dashed border-slate-300 divide-y divide-dashed divide-slate-200">
                {invoice.type === 'purchase' && invoice.data.items.map((it, i) => (
                  <div key={i} className="py-1.5 flex justify-between">
                    <div>
                      <span className="font-bold font-sans block">{it.productName}</span>
                      <span className="text-[10px] text-slate-500">{it.pieces} ق × {it.unitCost?.toFixed(2)} ج</span>
                    </div>
                    <span className="font-bold">{(it.subtotalNet || (it.pieces * (it.unitCost || 0))).toFixed(2)}</span>
                  </div>
                ))}

                {invoice.type === 'stock_out' && invoice.data.items.map((it, i) => (
                  <div key={i} className="py-1.5 flex justify-between">
                    <div>
                      <span className="font-bold font-sans block">{it.productName}</span>
                      <span className="text-[10px] text-slate-500">{it.pieces} ق × {it.netUnitPrice?.toFixed(2)} ج</span>
                    </div>
                    <span className="font-bold">{it.lineNetTotal?.toFixed(2)}</span>
                  </div>
                ))}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="py-2 text-center font-sans">
                    <span className="font-bold block">{invoice.data.productName}</span>
                    <span className="text-xs text-slate-600">الكمية المسترجعة: {invoice.data.quantity} قطعة</span>
                  </div>
                )}
              </div>

              {/* Totals in thermal */}
              <div className="py-2 border-b border-dashed border-slate-300 space-y-1 text-xs">
                {invoice.type === 'purchase' && (
                  <>
                    <div className="flex justify-between">
                      <span className="font-sans">الإجمالي قبل الخصم:</span>
                      <span>{invoice.data.totalGross?.toFixed(2)} ج</span>
                    </div>
                    {invoice.data.totalDiscounts > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">إجمالي الخصم:</span>
                        <span>-{invoice.data.totalDiscounts?.toFixed(2)} ج</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                      <span className="font-sans">الصافي النهائي:</span>
                      <span>{invoice.data.netTotal?.toFixed(2)} ج.م</span>
                    </div>
                  </>
                )}

                {invoice.type === 'stock_out' && (
                  <>
                    <div className="flex justify-between">
                      <span className="font-sans">الإجمالي:</span>
                      <span>{invoice.data.subtotal?.toFixed(2)} ج</span>
                    </div>
                    {invoice.data.totalDiscount > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">إجمالي الخصومات:</span>
                        <span>-{invoice.data.totalDiscount?.toFixed(2)} ج</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                      <span className="font-sans">الصافي المطلوب:</span>
                      <span>{invoice.data.finalTotal?.toFixed(2)} ج.م</span>
                    </div>
                  </>
                )}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="flex justify-between font-bold text-sm">
                    <span className="font-sans">قيمة المرتجع:</span>
                    <span>{invoice.data.totalRefundAmount?.toFixed(2)} ج.م</span>
                  </div>
                )}
              </div>

              <div className="pt-2 text-center text-[10px] text-slate-500 space-y-0.5 font-sans">
                <p>شكراً لتعاملكم معنا · البضاعة المباعة ترد وتستبدل طبقاً للشروط</p>
                <p className="font-mono text-[9px] text-slate-400" dir="ltr">Hesabi · 2026</p>
              </div>
            </div>
          </div>
        ) : (
          /* Official legal-landscape printable invoice preview */
          <div className="p-6 sm:p-8 bg-white text-slate-900 space-y-6">
            {/* Top Organization Header */}
            <div className="border-b-2 border-slate-800 pb-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <img
                  src={brandConfig.logoSrc || '/assets/hesabi-logo.svg'}
                  alt="Hesabi"
                  className="w-14 h-14 rounded-2xl object-contain border border-slate-200 p-1 bg-slate-50 shadow-2xs"
                />
                <div>
                  <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                    {storeName}
                  </h1>
                  <p className="text-xs text-slate-600 font-semibold mt-0.5">
                    منظومة إدارة مخازن التوزيع والسلع الاستهلاكية (FMCG فائقة الدقة المالية)
                  </p>
                  <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 font-medium">
                    <span>سجل تجاري: 28491 / بطاقة ضريبية: 928-114</span>
                  </div>
                </div>
              </div>

              <div className="text-left font-mono" dir="ltr">
                <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold border mb-1.5 ${headerInfo.badgeColor}`} dir="rtl">
                  {headerInfo.badge}
                </span>
                <div className="text-sm font-black text-slate-800 tracking-wider">{headerInfo.number}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {new Date(headerInfo.date).toLocaleDateString('ar-EG-u-nu-latn', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            </div>

            {/* Document Parties & Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
              <div>
                <span className="block text-[11px] font-bold text-slate-500 mb-1">{headerInfo.partyLabel}</span>
                <span className="text-sm font-black text-slate-900">{headerInfo.partyName}</span>
              </div>

              {headerInfo.secondaryLabel && (
                <div>
                  <span className="block text-[11px] font-bold text-slate-500 mb-1">{headerInfo.secondaryLabel}</span>
                  <span className="text-sm font-bold text-slate-800">{headerInfo.secondaryValue}</span>
                </div>
              )}

              <div>
                <span className="block text-[11px] font-bold text-slate-500 mb-1">حالة السداد والاعتماد</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  {headerInfo.status}
                </span>
              </div>
            </div>

            {/* Line Items Table */}
            {invoice.type === 'purchase' && (
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">م</th>
                      <th className="p-3">الصنف والكود</th>
                      <th className="p-3 text-center">الكمية</th>
                      <th className="p-3 text-center">سعر الشراء الأصلي</th>
                      <th className="p-3 text-center">الخصم المحفوظ</th>
                      <th className="p-3 text-center">صافي سعر الوحدة</th>
                      <th className="p-3 text-left">الإجمالي الصافي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.data.items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-slate-50/50">
                        <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{it.productName}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            SKU: {it.productCode} {it.barcode ? `| باركود: ${it.barcode}` : ''}
                            {it.batchNumber ? ` | تشغيلة: ${it.batchNumber}` : ''}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          {it.quantityMode === 'cartons' && it.cartons > 0 ? (
                            <>
                              <span className="font-bold text-slate-900">
                                {it.cartons} كرتونة × {it.piecesPerCarton || 1}
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                = {it.quantity ?? it.pieces} قطعة
                              </span>
                            </>
                          ) : (
                            <span className="font-bold text-slate-900">{it.quantity ?? it.pieces} قطعة</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-bold text-slate-700">
                          {formatEGP(it.originalUnitPrice || it.unitCost)}
                          {it.quantityMode === 'cartons' && it.cartonPrice ? (
                            <span className="block text-[10px] font-normal text-slate-500">
                              سعر الكرتونة: {formatEGP(it.cartonPrice)}
                            </span>
                          ) : null}
                        </td>
                        <td className="p-3 text-center">
                          {it.discountAmount > 0 ? (
                            <div>
                              <span className="font-bold text-rose-600">-{formatEGP(it.discountAmount)}</span>
                              <span className="block text-[10px] text-slate-500">({it.discountPercentage}%)</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-slate-900">
                          {formatEGP(it.netUnitPrice)}
                        </td>
                        <td className="p-3 text-left font-mono font-black text-slate-900">
                          {formatEGP(it.subtotalNet)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {invoice.type === 'stock_out' && (
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">م</th>
                      <th className="p-3">الصنف والكود</th>
                      <th className="p-3 text-center">التشغيلة</th>
                      <th className="p-3 text-center">الكمية المصروفة</th>
                      <th className="p-3 text-center">سعر البيع للوحدة</th>
                      <th className="p-3 text-center">الخصم الممنوح</th>
                      <th className="p-3 text-center">صافي البيع</th>
                      <th className="p-3 text-left">إجمالي الصافي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.data.items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-slate-50/50">
                        <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{it.productName}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            SKU: {it.productCode} {it.barcode ? `| باركود: ${it.barcode}` : ''}
                          </div>
                        </td>
                        <td className="p-3 text-center font-mono text-slate-600">
                          {it.batchNumber || '—'}
                        </td>
                        <td className="p-3 text-center">
                          <span className="font-bold text-slate-900">{it.pieces} قطعة</span>
                          {it.cartons > 0 && <span className="block text-[10px] text-slate-500">({it.cartons} كرتونة)</span>}
                        </td>
                        <td className="p-3 text-center font-bold text-slate-700">
                          {formatEGP(it.originalUnitPrice)}
                        </td>
                        <td className="p-3 text-center">
                          {it.discountAmount > 0 ? (
                            <div>
                              <span className="font-bold text-rose-600">-{formatEGP(it.discountAmount)}</span>
                              <span className="block text-[10px] text-slate-500">({it.discountPercentage}%)</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-slate-900">
                          {formatEGP(it.netUnitPrice)}
                        </td>
                        <td className="p-3 text-left font-mono font-black text-slate-900">
                          {formatEGP(it.lineNetTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {financialInvoice && paymentSnapshot && (
              <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h3 className="text-xs font-black text-slate-800">الموقف المالي وسجل فواتير السداد المرتبطة</h3>
                </div>
                <div className="grid grid-cols-2 gap-2 p-4 text-xs sm:grid-cols-5">
                  <div><span className="block text-[10px] text-slate-500">الصافي الأصلي</span><strong className="font-mono">{formatEGP(paymentSnapshot.originalNetTotal)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">المرتجعات</span><strong className="font-mono text-rose-600">-{formatEGP(paymentSnapshot.returnedAmount)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">الصافي بعد المرتجع</span><strong className="font-mono">{formatEGP(paymentSnapshot.adjustedNetTotal)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">المدفوع المحدث</span><strong className="font-mono text-emerald-700">{paymentSnapshot.paymentDataIncomplete?'غير متاح':formatEGP(paymentSnapshot.amountPaid)}</strong></div>
                  <div><span className="block text-[10px] text-slate-500">المتبقي</span><strong className={`font-mono ${paymentSnapshot.remainingAmount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{paymentSnapshot.paymentDataIncomplete?'غير متاح':formatEGP(Math.abs(paymentSnapshot.remainingAmount))}</strong></div>
                </div>
                {linkedVouchers.length > 0 ? (
                  <div className="overflow-x-auto border-t border-slate-200">
                    <table className="w-full min-w-[620px] text-right text-[11px]">
                      <thead className="bg-slate-50 text-slate-500"><tr><th className="p-2.5">فاتورة السداد</th><th className="p-2.5">التاريخ والوقت</th><th className="p-2.5">الاتجاه</th><th className="p-2.5">المبلغ المخصص</th><th className="p-2.5">الرصيد بعد الدفعة</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {linkedVouchers.map(voucher => {
                          const allocation = voucher.allocations.find(item => item.invoiceId === financialInvoice.id);
                          return <tr key={voucher.id}><td className="p-2.5 font-mono font-bold text-indigo-700">{voucher.voucherNumber}{voucher.status==='void'?' — ملغي':''}</td><td className="p-2.5 text-slate-500">{new Date(voucher.date).toLocaleString('ar-EG-u-nu-latn')}</td><td className={`p-2.5 font-bold ${voucher.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}>{voucher.direction}</td><td className="p-2.5 font-mono">{formatEGP(allocation?.amount || 0)}</td><td className="p-2.5 font-mono">{formatEGP(allocation?.balanceAfter || 0)}</td></tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="border-t border-slate-200 p-3 text-center text-[11px] text-slate-500">لا توجد فواتير سداد لاحقة مرتبطة بهذه الفاتورة.</p>
                )}
              </section>
            )}

            {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="block font-bold text-slate-500">الصنف المسترجع:</span>
                    <span className="text-sm font-bold text-slate-900">{invoice.data.productName}</span>
                  </div>
                  <div>
                    <span className="block font-bold text-slate-500">الكمية المسترجعة:</span>
                    <span className="text-sm font-bold text-slate-900 font-mono">{invoice.data.quantity} قطعة</span>
                  </div>
                </div>
                <div>
                  <span className="block font-bold text-slate-500">سبب الإرجاع:</span>
                  <span className="text-slate-600">{invoice.data.reason}</span>
                </div>
              </div>
            )}

            {(invoice.type==='purchase' || invoice.type==='stock_out') && getInvoicePaymentSnapshot(invoice.data).paymentDataIncomplete && <div className="rounded-xl bg-amber-50 p-3 space-y-2"><p>مبلغ الدفعة التاريخية غير مسجل. أدخل المبلغ الفعلي من المستند الأصلي.</p>{currentUser?.role==='admin' && <><label>المدفوع التاريخي المؤكد<input aria-label="المدفوع التاريخي المؤكد" type="number" min="0" step="0.01" value={legacyPaid} onChange={event=>setLegacyPaid(event.target.value)} className="border rounded p-2" /></label><button disabled={legacyPaid===''} onClick={async()=>{const response=await apiFetch(`/api/inventory/legacy-payment/${invoice.type}/${invoice.data.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({paidAmount:Number(legacyPaid),paymentMethod:'cash'})});const result=await response.json();if(response.ok){await refreshData();showToast('تم تسجيل المبلغ التاريخي؛ أعد فتح الفاتورة لعرض الرصيد');}else showToast(result.error,'error');}}>حفظ المبلغ الفعلي</button></>}</div>}
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
              <InvoiceNotes notes={savedNotes} />
              {currentUser?.role==='admin' && <><InvoiceNotesField value={notesDraft} onChange={setNotesDraft} /><button type="button" disabled={isSavingNotes} onClick={async()=>{setIsSavingNotes(true);try{const result=await updateDocumentNotes(invoice.type,invoice.data.id,notesDraft);if(result.success){setSavedNotes(notesDraft.trim() || undefined);showToast('تم حفظ الملاحظات');}else showToast(result.error || 'تعذر حفظ الملاحظات','error');}catch{showToast('تعذر حفظ الملاحظات','error');}finally{setIsSavingNotes(false);}}} className="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-xs text-white disabled:opacity-50">{isSavingNotes?'جارٍ الحفظ…':'حفظ الملاحظات'}</button></>}
            </div>

            {/* Financial Totals Summary Card */}
            <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-6 pt-3">
              {/* Signatures for Egyptian wholesale documentation */}
              <div className="grid grid-cols-2 gap-8 text-center text-xs text-slate-500 w-full sm:w-auto">
                <div className="border-t border-slate-300 pt-2 min-w-[130px]">
                  <span className="font-bold text-slate-700">أمين المستودع</span>
                  <div className="h-8"></div>
                </div>
                <div className="border-t border-slate-300 pt-2 min-w-[130px]">
                  <span className="font-bold text-slate-700">المستلم المعتمد</span>
                  <div className="h-8"></div>
                </div>
              </div>

              {/* Totals Box */}
              <div className="bg-slate-100 rounded-2xl p-4 sm:p-5 w-full sm:w-80 space-y-2 border border-slate-200 text-xs">
                {invoice.type === 'purchase' && (
                  <>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>الإجمالي قبل الخصومات:</span>
                      <span className="font-bold tabular-nums">{formatEGP(invoice.data.totalGross)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600">
                      <span>إجمالي الخصومات المحفوظة:</span>
                      <span className="font-bold tabular-nums">-{formatEGP(invoice.data.totalDiscounts)}</span>
                    </div>
                    <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-base font-black text-slate-900">
                      <span>الصافي النهائي للمورد:</span>
                      <span className="text-emerald-700 tabular-nums">{formatEGP(invoice.data.netTotal)}</span>
                    </div>
                  </>
                )}

                {invoice.type === 'stock_out' && (
                  <>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>الإجمالي قبل الخصم:</span>
                      <span className="font-bold tabular-nums">{formatEGP(invoice.data.subtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600">
                      <span>إجمالي الخصومات:</span>
                      <span className="font-bold tabular-nums">-{formatEGP(invoice.data.totalDiscount)}</span>
                    </div>
                    {invoice.data.additionalCharges !== undefined && invoice.data.additionalCharges > 0 && (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>مصاريف إضافية (نقل/تعتيق):</span>
                        <span className="font-bold tabular-nums">+{formatEGP(invoice.data.additionalCharges)}</span>
                      </div>
                    )}
                    <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-base font-black text-slate-900">
                      <span>إجمالي الفاتورة المطلوب:</span>
                      <span className="text-indigo-700 tabular-nums">{formatEGP(invoice.data.finalTotal)}</span>
                    </div>
                  </>
                )}

                {(invoice.type === 'supplier_return' || invoice.type === 'customer_return') && (
                  <div className="flex items-center justify-between text-base font-black text-slate-900">
                    <span>إجمالي قيمة السند المعتمد:</span>
                    <span className="text-indigo-700 tabular-nums">
                      {formatEGP(invoice.data.totalRefundAmount || 0)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Official Footer Note */}
            <div className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">
              تم استخراج هذا المستند آلياً عبر نظام Hesabi لإدارة المخازن والتوزيع • جميع الحقوق محفوظة 2026
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
