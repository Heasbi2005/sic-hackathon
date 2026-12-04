import { useScannerWorkflow } from '../utils/useScannerWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import {
  RotateCcw,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Search,
  FileText,
  User,
  Truck,
  Layers,
  History,
  Tag,
  Percent,
  Receipt,
  Eye,
  AlertCircle,
  HelpCircle,
  Building,
  Camera,
  Printer,
  Download,
  Trash2,
} from 'lucide-react';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { formatDateArabic, formatEGP, getReturnDispositionLabel } from '../utils/inventory';
import { exportReportPdf, printCustomReportPdf, ReportPdfConfig } from '../utils/pdfExport';
import { ConfirmDeleteModal } from '../components/common/ConfirmDeleteModal';
import { ReturnDisposition, InventoryReturn } from '../types/inventory';
import { round2 } from '../utils/invoice';

export const ReturnsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    returns,
    suppliers,
    invoices,
    stockOutInvoices,
    recordCustomerReturn,
    recordSupplierReturn,
    deleteReturn,
    storeName,
    showToast,
    lookupBarcode,
  } = useInventory();
  const { navigate } = useRouter();

  const isAdmin = currentUser?.role === 'admin';

  const [activeTab, setActiveTab] = useState<'customer' | 'supplier' | 'history'>('customer');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [returnToDelete, setReturnToDelete] = useState<InventoryReturn | null>(null);
  const [isDeletingReturn, setIsDeletingReturn] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleConfirmDeleteReturn = async () => {
    if (!returnToDelete) return;
    setIsDeletingReturn(true);
    await deleteReturn(returnToDelete.id);
    setIsDeletingReturn(false);
    setReturnToDelete(null);
  };

  // Customer Return Form State
  const [selectedSalesInvoiceId, setSelectedSalesInvoiceId] = useState<string>('');
  const [custItemId, setCustItemId] = useState<string>('');
  const [custProductId, setCustProductId] = useState<string>(products[0]?.id || '');
  const [custQuantity, setCustQuantity] = useState('0');
  const [custParty, setCustParty] = useState('سوبرماركت أولاد رجب - فرع فيصل');
  const [custReason, setCustReason] = useState('كرتونة مضغوطة وتلف أثناء شحن المندوب');
  const [custDisposition, setCustDisposition] = useState<ReturnDisposition>('damaged');
  const [custOriginalRef, setCustOriginalRef] = useState('');
  const [custBatch, setCustBatch] = useState('');
  const [custNotes, setCustNotes] = useState('');
  const [custError, setCustError] = useState('');

  // Supplier Return Form State
  const [selectedPurchaseInvoiceId, setSelectedPurchaseInvoiceId] = useState<string>('');
  const [supItemId, setSupItemId] = useState<string>('');
  const [supProductId, setSupProductId] = useState<string>(products[0]?.id || '');
  const [supQuantity, setSupQuantity] = useState('0');
  const [supParty, setSupParty] = useState(suppliers[0]?.name || 'شركة بيبسيكو مصر (شيبسي ومشروبات)');
  const [supReason, setSupReason] = useState('عيب تصنيع في لحام العبوة وتسريب هواء');
  const [supOriginalRef, setSupOriginalRef] = useState('');
  const [supBatch, setSupBatch] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [supError, setSupError] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [historySearchTerm, setHistorySearchTerm] = useState('');
  const [viewingVoucher, setViewingVoucher] = useState<PrintableInvoice | null>(null);

  // Scanner Handler
  const handleScanReturnItem = async (scannedCode: string) => {
    setIsScannerOpen(false);
    const result = await lookupBarcode(scannedCode);
    if (result.found && result.product) {
      if (activeTab === 'customer') {
        setCustProductId(result.product.id);
        if (result.parsed?.gs1Data?.batchNumber) {
          setCustBatch(result.parsed.gs1Data.batchNumber);
        }
      } else {
        setSupProductId(result.product.id);
        if (result.parsed?.gs1Data?.batchNumber) {
          setSupBatch(result.parsed.gs1Data.batchNumber);
        }
      }
      showToast(`تم التعرف على الصنف المرتجع: «${result.product.name}» وتحديده`);
    } else {
      showToast(result.message || 'لم يتم العثور على صنف مسجل بهذا الباركود', 'error');
    }
  };

  useScannerWorkflow({activeTab,selectedSalesInvoiceId,custItemId,custProductId,custQuantity,custParty,custReason,custDisposition,custOriginalRef,custBatch,custNotes,selectedPurchaseInvoiceId,supItemId,supProductId,supQuantity,supParty,supReason,supOriginalRef,supBatch,supNotes},draft=>{setActiveTab(draft.activeTab);setSelectedSalesInvoiceId(draft.selectedSalesInvoiceId);setCustItemId(draft.custItemId);setCustProductId(draft.custProductId);setCustQuantity(draft.custQuantity);setCustParty(draft.custParty);setCustReason(draft.custReason);setCustDisposition(draft.custDisposition);setCustOriginalRef(draft.custOriginalRef);setCustBatch(draft.custBatch);setCustNotes(draft.custNotes);setSelectedPurchaseInvoiceId(draft.selectedPurchaseInvoiceId);setSupItemId(draft.supItemId);setSupProductId(draft.supProductId);setSupQuantity(draft.supQuantity);setSupParty(draft.supParty);setSupReason(draft.supReason);setSupOriginalRef(draft.supOriginalRef);setSupBatch(draft.supBatch);setSupNotes(draft.supNotes);},products,product=>{if(activeTab==='customer')setCustProductId(product.id);else setSupProductId(product.id);});

  // Selected Sales Invoice & Item
  const activeSalesInvoice = useMemo(() => {
    return stockOutInvoices.find(inv => inv.id === selectedSalesInvoiceId);
  }, [stockOutInvoices, selectedSalesInvoiceId]);

  const activeSalesItem = useMemo(() => {
    if (!activeSalesInvoice) return null;
    return activeSalesInvoice.items.find(it => it.id === custItemId) || activeSalesInvoice.items[0] || null;
  }, [activeSalesInvoice, custItemId]);

  // When sales invoice is selected, populate party and items
  const handleSalesInvoiceSelect = (invId: string) => {
    setSelectedSalesInvoiceId(invId);
    const inv = stockOutInvoices.find(i => i.id === invId);
    if (inv) {
      setCustParty(inv.customerName);
      setCustOriginalRef(inv.invoiceNumber);
      if (inv.items.length > 0) {
        const first = inv.items[0];
        setCustItemId(first.id);
        setCustProductId(first.productId);

        setCustQuantity('0');
        if (first.batchNumber) setCustBatch(first.batchNumber);
      }
    } else {
      setSelectedSalesInvoiceId('');
      setCustItemId('');
    }
  };

  const handleSalesItemSelect = (itemId: string) => {
    setCustItemId(itemId);
    if (activeSalesInvoice) {
      const item = activeSalesInvoice.items.find(it => it.id === itemId);
      if (item) {
        setCustProductId(item.productId);

        setCustQuantity('0');
        if (item.batchNumber) setCustBatch(item.batchNumber);
      }
    }
  };

  // Selected Purchase Invoice & Item
  const activePurchaseInvoice = useMemo(() => {
    return invoices.find(inv => inv.id === selectedPurchaseInvoiceId);
  }, [invoices, selectedPurchaseInvoiceId]);

  const activePurchaseItem = useMemo(() => {
    if (!activePurchaseInvoice) return null;
    return activePurchaseInvoice.items.find(it => it.id === supItemId) || activePurchaseInvoice.items[0] || null;
  }, [activePurchaseInvoice, supItemId]);

  const handlePurchaseInvoiceSelect = (invId: string) => {
    setSelectedPurchaseInvoiceId(invId);
    const inv = invoices.find(i => i.id === invId);
    if (inv) {
      setSupParty(inv.supplierName);
      setSupOriginalRef(inv.invoiceNumber);
      if (inv.items.length > 0) {
        const first = inv.items[0];
        setSupItemId(first.id);
        setSupProductId(first.productId);

        setSupQuantity('0');
        if (first.batchNumber) setSupBatch(first.batchNumber);
      }
    } else {
      setSelectedPurchaseInvoiceId('');
      setSupItemId('');
    }
  };

  const handlePurchaseItemSelect = (itemId: string) => {
    setSupItemId(itemId);
    if (activePurchaseInvoice) {
      const item = activePurchaseInvoice.items.find(it => it.id === itemId);
      if (item) {
        setSupProductId(item.productId);

        setSupQuantity('0');
        if (item.batchNumber) setSupBatch(item.batchNumber);
      }
    }
  };

  // Live calculation for customer refund
  const custRefundCalc = useMemo(() => {
    const qty = Math.max(0, Number(custQuantity) || 0);
    if (activeSalesItem) {
      const origPrice = activeSalesItem.originalUnitPrice;
      const netRate = activeSalesItem.netUnitPrice;
      const unitDisc = Math.max(0, origPrice - netRate);
      const totalDisc = round2(unitDisc * qty);
      const totalRefund = round2(netRate * qty);
      const remaining = Math.max(0, activeSalesItem.pieces - (activeSalesItem.returnedQuantity || 0));
      return {
        origPrice,
        discountPercent: activeSalesItem.discountPercentage,
        unitDiscount: unitDisc,
        totalDiscount: totalDisc,
        netRate,
        totalRefund,
        maxReturnable: remaining,
      };
    }
    const prod = products.find(p => p.id === custProductId);
    const price = prod?.salePrice || prod?.wholesalePrice || 0;
    return {
      origPrice: price,
      discountPercent: 0,
      unitDiscount: 0,
      totalDiscount: 0,
      netRate: price,
      totalRefund: round2(price * qty),
      maxReturnable: 9999,
    };
  }, [activeSalesItem, custProductId, custQuantity, products]);

  // Live calculation for supplier return claim
  const selectedSupProd = products.find(p => p.id === supProductId);
  const supReturnCalc = useMemo(() => {
    const qty = Math.max(0, Number(supQuantity) || 0);
    if (activePurchaseItem) {
      const origCost = activePurchaseItem.originalUnitPrice || activePurchaseItem.unitCost;
      const netCost = activePurchaseItem.netUnitPrice || (activePurchaseItem.pieces > 0 ? round2(activePurchaseItem.subtotalNet / activePurchaseItem.pieces) : origCost);
      const unitDisc = Math.max(0, origCost - netCost);
      const totalDisc = round2(unitDisc * qty);
      const totalClaim = round2(netCost * qty);
      const remainingOnInv = Math.max(0, activePurchaseItem.pieces - (activePurchaseItem.returnedQuantity || 0));
      const inStock = selectedSupProd?.quantity || 0;
      return {
        origCost,
        discountPercent: activePurchaseItem.discountPercentage !== undefined ? activePurchaseItem.discountPercentage : (activePurchaseItem.discountValue || 0),
        unitDiscount: unitDisc,
        totalDiscount: totalDisc,
        netCost,
        totalClaim,
        maxReturnable: Math.min(remainingOnInv, inStock),
        inStock,
      };
    }
    const cost = selectedSupProd?.costPrice || 0;
    const inStock = selectedSupProd?.quantity || 0;
    return {
      origCost: cost,
      discountPercent: 0,
      unitDiscount: 0,
      totalDiscount: 0,
      netCost: cost,
      totalClaim: round2(cost * qty),
      maxReturnable: inStock,
      inStock,
    };
  }, [activePurchaseItem, selectedSupProd, supQuantity]);

  // Handle Customer Return Submit
  const handleCustomerReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustError('');

    if (!custProductId) {
      setCustError('من فضلك اختار الصنف المرتجع');
      return;
    }
    const qty = Number(custQuantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setCustError('الكمية المرتجعة يجب أن تكون أكبر من الصفر');
      return;
    }

    if (activeSalesItem && qty > custRefundCalc.maxReturnable) {
      setCustError(`الكمية المطلوبة (${qty}) أكبر من الكمية المتبقية القابلة للإرجاع في الفاتورة (${custRefundCalc.maxReturnable})!`);
      return;
    }

    setIsSubmitting(true);
    const res = await recordCustomerReturn({
      productId: custProductId,
      quantity: qty,
      party: custParty.trim(),
      reason: custReason.trim(),
      disposition: custDisposition,
      originalReference: custOriginalRef.trim() || undefined,
      originalInvoiceId: selectedSalesInvoiceId || undefined,
      originalItemId: custItemId || undefined,
      batchNumber: custBatch.trim() || undefined,
      notes: custNotes.trim() || undefined,
    });
    setIsSubmitting(false);

    if (res.success) {
      showToast('تم اعتماد سند مرتجع العميل وتحديث الأرصدة بنجاح');
      if (returns.length > 0) {
        setViewingVoucher({ type: 'customer_return', data: returns[0] });
      }
      setActiveTab('history');
      setCustQuantity('0');
      setCustNotes('');
    } else {
      setCustError(res.error || 'فشل تسجيل المرتجع');
    }
  };

  // Handle Supplier Return Submit
  const handleSupplierReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupError('');

    if (!supProductId) {
      setSupError('من فضلك اختار الصنف المراد إرجاعه للمورد');
      return;
    }
    const qty = Number(supQuantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setSupError('الكمية يجب أن تكون أكبر من الصفر');
      return;
    }

    if (selectedSupProd && qty > selectedSupProd.quantity) {
      setSupError(`الكمية المطلوبة (${qty}) تتجاوز الرصيد المتوفر بالمخزن (${selectedSupProd.quantity})!`);
      return;
    }

    if (activePurchaseItem && qty > supReturnCalc.maxReturnable) {
      setSupError(`الكمية المطلوب إرجاعها (${qty}) تتجاوز الحد المتبقي القابل للإرجاع في الفاتورة (${supReturnCalc.maxReturnable})!`);
      return;
    }

    setIsSubmitting(true);
    const res = await recordSupplierReturn({
      productId: supProductId,
      quantity: qty,
      supplierName: supParty.trim(),
      reason: supReason.trim(),
      originalReference: supOriginalRef.trim() || undefined,
      originalInvoiceId: selectedPurchaseInvoiceId || undefined,
      originalItemId: supItemId || undefined,
      batchNumber: supBatch.trim() || undefined,
      notes: supNotes.trim() || undefined,
    });
    setIsSubmitting(false);

    if (res.success) {
      showToast('تم اعتماد إشعار خصم مرتجع المورد وخصم الكمية من المخزون');
      if (returns.length > 0) {
        setViewingVoucher({ type: 'supplier_return', data: returns[0] });
      }
      setActiveTab('history');
      setSupQuantity('0');
      setSupNotes('');
    } else {
      setSupError(res.error || 'فشل تسجيل المرتجع للمورد');
    }
  };

  const filteredReturns = useMemo(() => {
    if (!historySearchTerm.trim()) return returns;
    const term = historySearchTerm.toLowerCase().trim();
    return returns.filter(
      r =>
        r.productName.toLowerCase().includes(term) ||
        r.party.toLowerCase().includes(term) ||
        r.id.toLowerCase().includes(term) ||
        r.reason.toLowerCase().includes(term)
    );
  }, [returns, historySearchTerm]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16" dir="rtl">
      {/* 1. Page Header & Tab Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-xs">
            <RotateCcw className="w-7 h-7 stroke-[2.2]" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              إدارة المرتجعات واسترداد الخصومات
            </h1>
            <p className="text-sm text-slate-600 font-medium mt-1">
              تسجيل مرتجعات العملاء والموردين مع الحفاظ الدقيق على أسعار الشراء والخصومات الأصلية
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1.5 bg-slate-200/80 p-1.5 rounded-2xl border border-slate-300/80 text-xs font-bold">
          <button
            onClick={() => setActiveTab('customer')}
            className={`px-4 py-2.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'customer'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
            <span>مرتجع من عميل</span>
          </button>
          <button
            onClick={() => setActiveTab('supplier')}
            className={`px-4 py-2.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'supplier'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpRight className="w-4 h-4 text-rose-600" />
            <span>مرتجع إلى مورد</span>
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2.5 rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'history'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-4 h-4 text-slate-500" />
            <span>سجل المرتجعات والسندات</span>
            {returns.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px]">
                {returns.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* 2. TAB: CUSTOMER RETURN (مرتجع عميل) */}
      {activeTab === 'customer' && (
        <form onSubmit={handleCustomerReturnSubmit} className="space-y-6">
          {custError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-3 animate-in fade-in">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{custError}</span>
            </div>
          )}

          {/* Connected Invoice Link Card */}
          <div className="bg-indigo-50/60 rounded-3xl p-6 border border-indigo-100 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 pb-3">
              <div className="flex items-center gap-2 text-indigo-950 font-black text-sm sm:text-base">
                <Receipt className="w-5 h-5 text-indigo-600" />
                <span>الربط بفاتورة المبيعات الأصلية (لاسترجاع الخصم والأسعار آلياً)</span>
              </div>
              <span className="text-xs font-bold text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 shadow-2xs">
                ميزة الحفظ التاريخي للخصومات
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اختر فاتورة البيع / أمر الصرف
                </label>
                <select
                  value={selectedSalesInvoiceId}
                  onChange={e => handleSalesInvoiceSelect(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="">-- إدخال يدوي / بدون فاتورة مسجلة --</option>
                  {stockOutInvoices.map(inv => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} | {inv.customerName} ({new Date(inv.date).toLocaleDateString('ar-EG-u-nu-latn')}) - صافي: {formatEGP(inv.finalTotal)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Item in that invoice */}
              {activeSalesInvoice && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    اختر البند المراد إرجاعه من الفاتورة
                  </label>
                  <select
                    value={custItemId}
                    onChange={e => handleSalesItemSelect(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    {activeSalesInvoice.items.map(it => {
                      const remaining = Math.max(0, it.pieces - (it.returnedQuantity || 0));
                      return (
                        <option key={it.id} value={it.id} disabled={remaining <= 0}>
                          {it.productName} (تم بيع {it.pieces} | المتبقي للإرجاع: {remaining})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Return Form Details */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3">
              تفاصيل الصنف المرتجع والكمية والحالة
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Product (if manual) */}
              {!activeSalesInvoice && (
                <div className="lg:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      الصنف المرتجع
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsScannerOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>مسح باركود الصنف</span>
                    </button>
                  </div>
                  <select
                    value={custProductId}
                    onChange={e => setCustProductId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    {products.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Quantity */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  الكمية المرتجعة (بالقطع)
                </label>
                <input
                  type="number"
                  min="1"
                  max={custRefundCalc.maxReturnable}
                  value={custQuantity}
                  onChange={e => setCustQuantity(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
                {activeSalesItem && (
                  <span className="block text-[10px] text-slate-500 mt-1">
                    الحد الأقصى المتبقي بالفاتورة: {custRefundCalc.maxReturnable} قطعة
                  </span>
                )}
              </div>

              {/* Disposition (Condition) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  حالة البضاعة المرتجعة
                </label>
                <select
                  value={custDisposition}
                  onChange={e => setCustDisposition(e.target.value as ReturnDisposition)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="resaleable">صالحة لإعادة البيع (تُضاف للمخزون الصالح)</option>
                  <option value="damaged">تالفة وهالكة (تُعزل في رصيد التوالف المنفصل)</option>
                  <option value="quarantine">تحت الفحص والمراجعة (Quarantine)</option>
                </select>
              </div>

              {/* Customer Name */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم العميل / السوبرماركت
                </label>
                <input
                  type="text"
                  value={custParty}
                  onChange={e => setCustParty(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              {/* Reason */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  سبب الإرجاع
                </label>
                <input
                  type="text"
                  value={custReason}
                  onChange={e => setCustReason(e.target.value)}
                  placeholder="مثال: كرتونة مضغوطة، خطأ في الطلبية، تلف تغليف..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
            </div>
          </div>

          {/* Refund Value Calculation Preview Card */}
          <div className="bg-gradient-to-l from-slate-900 to-indigo-950 text-white rounded-3xl p-6 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs text-indigo-300 font-bold">الحساب المالي الدقيق للمرتجع</span>
              <div className="flex flex-wrap items-center gap-4 text-xs mt-1 text-slate-300">
                <span>سعر البيع الأصلي: <b className="text-white">{formatEGP(custRefundCalc.origPrice)}</b></span>
                <span>•</span>
                <span>الخصم المطبق: <b className="text-rose-400">-{formatEGP(custRefundCalc.unitDiscount)} ({custRefundCalc.discountPercent}%)</b></span>
                <span>•</span>
                <span>صافي سعر الاسترداد: <b className="text-white">{formatEGP(custRefundCalc.netRate)}</b></span>
              </div>
              <div className="text-lg sm:text-2xl font-black text-emerald-400 mt-2">
                إجمالي المبلغ المسترد للعميل: {formatEGP(custRefundCalc.totalRefund)}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || custRefundCalc.maxReturnable <= 0}
              className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'جاري الحفظ...' : 'تأكيد واعتماد مرتجع العميل'}</span>
            </button>
          </div>
        </form>
      )}

      {/* 3. TAB: SUPPLIER RETURN (مرتجع لمورد) */}
      {activeTab === 'supplier' && (
        <form onSubmit={handleSupplierReturnSubmit} className="space-y-6">
          {supError && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-3 animate-in fade-in">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{supError}</span>
            </div>
          )}

          {/* Connected Purchase Invoice Link Card */}
          <div className="bg-emerald-50/60 rounded-3xl p-6 border border-emerald-100 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-100 pb-3">
              <div className="flex items-center gap-2 text-emerald-950 font-black text-sm sm:text-base">
                <Receipt className="w-5 h-5 text-emerald-600" />
                <span>الربط بفاتورة التوريد الأصلية (لاسترجاع شروط الشراء والخصم تلقائياً)</span>
              </div>
              <span className="text-xs font-bold text-emerald-800 bg-white px-2.5 py-1 rounded-lg border border-emerald-200 shadow-2xs">
                حفظ خصم الشراء الأصلي 100%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اختر فاتورة التوريد الأصلية
                </label>
                <select
                  value={selectedPurchaseInvoiceId}
                  onChange={e => handlePurchaseInvoiceSelect(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-emerald-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="">-- إدخال يدوي / بدون فاتورة مسجلة --</option>
                  {invoices.map(inv => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} | {inv.supplierName} ({new Date(inv.date).toLocaleDateString('ar-EG-u-nu-latn')}) - صافي: {formatEGP(inv.netTotal)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Item in that invoice */}
              {activePurchaseInvoice && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    اختر البند المشتري المراد إرجاعه للمورد
                  </label>
                  <select
                    value={supItemId}
                    onChange={e => handlePurchaseItemSelect(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-emerald-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    {activePurchaseInvoice.items.map(it => {
                      const remaining = Math.max(0, it.pieces - (it.returnedQuantity || 0));
                      return (
                        <option key={it.id} value={it.id} disabled={remaining <= 0}>
                          {it.productName} (المستلم {it.pieces} | المتبقي للإرجاع: {remaining})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* Return Form Details */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 border-b border-slate-100 pb-3">
              تفاصيل الصنف المرتجع للمورد والكمية
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Product (if manual) */}
              {!activePurchaseInvoice && (
                <div className="lg:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      الصنف المراد إرجاعه
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsScannerOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-800 transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>مسح باركود الصنف</span>
                    </button>
                  </div>
                  <select
                    value={supProductId}
                    onChange={e => setSupProductId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    {products.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.code}) | الرصيد المتاح: {p.quantity} قطعة
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Quantity */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  الكمية المرتجعة للمورد (قطع)
                </label>
                <input
                  type="number"
                  min="1"
                  max={supReturnCalc.maxReturnable}
                  value={supQuantity}
                  onChange={e => setSupQuantity(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
                <span className="block text-[10px] text-slate-500 mt-1">
                  المتاح بالمخزن: {supReturnCalc.inStock} قطعة
                  {activePurchaseItem && ` | المتبقي بالفاتورة: ${Math.max(0, activePurchaseItem.pieces - (activePurchaseItem.returnedQuantity || 0))}`}
                </span>
              </div>

              {/* Supplier Name */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم شركة التوريد / المورد
                </label>
                <input
                  type="text"
                  value={supParty}
                  onChange={e => setSupParty(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>

              {/* Reason */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  سبب الإرجاع للمورد
                </label>
                <input
                  type="text"
                  value={supReason}
                  onChange={e => setSupReason(e.target.value)}
                  placeholder="مثال: عيب تصنيع في لحام العبوة، اقتراب الصلاحية..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>

              {/* Batch Number */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رقم التشغيلة / الدفعة
                </label>
                <input
                  type="text"
                  value={supBatch}
                  onChange={e => setSupBatch(e.target.value)}
                  placeholder="LOT-XXXX"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  ملاحظات إشعار الخصم
                </label>
                <input
                  type="text"
                  value={supNotes}
                  onChange={e => setSupNotes(e.target.value)}
                  placeholder="ملاحظات المندوب أو إشعار الخصم..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Supplier Claim Value Calculation Preview Card */}
          <div className="bg-gradient-to-l from-slate-900 to-emerald-950 text-white rounded-3xl p-6 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs text-emerald-300 font-bold">إشعار الخصم المعتمد للمورد</span>
              <div className="flex flex-wrap items-center gap-4 text-xs mt-1 text-slate-300">
                <span>سعر الشراء الأصلي: <b className="text-white">{formatEGP(supReturnCalc.origCost)}</b></span>
                <span>•</span>
                <span>خصم الشراء الأصلي المحفوظ: <b className="text-rose-400">-{formatEGP(supReturnCalc.unitDiscount)} ({supReturnCalc.discountPercent}%)</b></span>
                <span>•</span>
                <span>صافي سعر الوحدة المرتجعة: <b className="text-white">{formatEGP(supReturnCalc.netCost)}</b></span>
              </div>
              <div className="text-lg sm:text-2xl font-black text-emerald-400 mt-2">
                إجمالي الفلوس لينا من مرتجع المورد: {formatEGP(supReturnCalc.totalClaim)}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || supReturnCalc.maxReturnable <= 0}
              className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'جاري الاعتماد...' : 'اعتماد سند الإرجاع للمورد'}</span>
            </button>
          </div>
        </form>
      )}

      {/* 4. TAB: HISTORY & VOUCHERS */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">سجل سندات المرتجعات والتوالف</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                كافة سندات مرتجعات العملاء والموردين مع الخصومات المحفوظة
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isExportingPdf}
                onClick={async () => {
                  if (filteredReturns.length === 0) {
                    showToast('لا توجد سندات مرتجعات مطابقة للتصدير', 'error');
                    return;
                  }
                  setIsExportingPdf(true);
                  const exportDate = new Date().toISOString().slice(0, 10);
                  const totalRefund = filteredReturns.reduce((sum, r) => sum + (r.totalRefundAmount || 0), 0);
                  const totalPieces = filteredReturns.reduce((sum, r) => sum + r.quantity, 0);
                  const custCount = filteredReturns.filter(r => r.direction === 'customer').length;
                  const supCount = filteredReturns.filter(r => r.direction === 'supplier').length;

                  const config: ReportPdfConfig = {
                    title: 'سجل سندات مرتجعات البضائع والتوالف',
                    subtitle: 'مستودع السلع الغذائية والاستهلاكية — إدارة م/ وائل بهنسي',
                    badge: 'سجل مرتجعات معتمد',
                    documentNumber: `RETURNS-${exportDate}`,
                    profile: 'AUTO_WIDE',
                    metadata: [
                      { label: 'تاريخ وساعة التقرير', value: new Date().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'full', timeStyle: 'short' }) },
                      { label: 'المشرف العام', value: 'م/ وائل بهنسي' },
                      { label: 'إجمالي السندات', value: `${filteredReturns.length} سند` },
                      { label: 'مرتجعات العملاء', value: `${custCount} سند` },
                      { label: 'مرتجعات الموردين', value: `${supCount} سند` },
                    ],
                    summaryCards: [
                      { label: 'إجمالي السندات', value: `${filteredReturns.length} سند`, hint: 'عمليات إرجاع مسجلة' },
                      { label: 'إجمالي القطع المرتجعة', value: `${totalPieces.toLocaleString('ar-EG-u-nu-latn')} قطعة`, hint: 'كميات مرتجعة' },
                      { label: 'إجمالي القيمة المستردة', value: formatEGP(totalRefund), hint: 'فلوس المرتجع بعد التسوية' },
                      { label: 'مرتجع عملاء', value: `${custCount} سند`, hint: 'وارد من الماركت' },
                      { label: 'مرتجع موردين', value: `${supCount} سند`, hint: 'صادر لشركات التوريد' },
                    ],
                    columns: [
                      { header: 'رقم السند', key: 'id', align: 'center', width: '13%' },
                      { header: 'الجهة والنوع', key: 'type', align: 'center', width: '14%' },
                      { header: 'التاريخ', key: 'date', align: 'center', width: '11%' },
                      { header: 'الصنف المرتجع', key: 'prod', align: 'right', width: '22%' },
                      { header: 'الطرف', key: 'party', align: 'right', width: '17%' },
                      { header: 'الكمية', key: 'qty', align: 'center', width: '9%' },
                      { header: 'القيمة المستردة', key: 'val', align: 'left', width: '14%' },
                    ],
                    rows: filteredReturns.map(r => ({
                      id: r.id.slice(0, 10),
                      type: r.direction === 'customer' ? 'مرتجع عميل' : 'مرتجع لمورد',
                      date: formatDateArabic(r.timestamp),
                      prod: r.productName,
                      party: r.party || '-',
                      qty: `${r.quantity} ق`,
                      val: formatEGP(r.totalRefundAmount || 0),
                    })),
                    signatures: [
                      { role: 'مسؤول فحص المرتجعات والتوالف', name: 'أحمد محمود رضوان' },
                      { role: 'المراجع المالي', name: 'سامح فؤاد إبراهيم' },
                      { role: 'المشرف العام والمدير التنفيذي', name: 'م/ وائل بهنسي' },
                    ],
                    footerNote: 'تم إصدار التقرير آلياً عبر نظام V-Inventory لإدارة المخازن والمبيعات · AI Village 2026',
                  };

                  try {
                    await exportReportPdf(config, `سجل_مرتجعات_المستودع_${exportDate}.pdf`);
                    showToast('تم تصدير سجل المرتجعات كملف PDF بنجاح');
                  } catch (err) {
                    console.error('Returns PDF export failed:', err);
                    showToast('تعذر تصدير ملف PDF، جاري فتح الطباعة', 'info');
                    printCustomReportPdf(config);
                  } finally {
                    setIsExportingPdf(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-xs rounded-xl transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
                title="تصدير وتحميل سجل المرتجعات بالكامل كملف PDF"
              >
                <Download className={`w-4 h-4 text-indigo-600 ${isExportingPdf ? 'animate-bounce' : ''}`} />
                <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير السجل PDF'}</span>
              </button>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={historySearchTerm}
                  onChange={e => setHistorySearchTerm(e.target.value)}
                  placeholder="ابحث برقم السند أو الصنف أو الطرف..."
                  className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {filteredReturns.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <RotateCcw className="w-12 h-12 mx-auto mb-3 stroke-1 text-slate-300" />
              <p className="font-bold text-sm text-slate-700">لا توجد سجلات مرتجعات مطابقة</p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-xs text-right border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3">رقم السند</th>
                    <th className="p-3">النوع</th>
                    <th className="p-3">الصنف والكود</th>
                    <th className="p-3">الطرف الثاني</th>
                    <th className="p-3 text-center">الكمية</th>
                    <th className="p-3 text-center">الحالة والتصنيف</th>
                    <th className="p-3 text-center">السعر والخصم المحفوظ</th>
                    <th className="p-3 text-left">قيمة السند</th>
                    <th className="p-3 text-center">معاينة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReturns.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50/50">
                      <td className="p-3 font-mono font-bold text-slate-800" dir="ltr">
                        {r.id}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.direction === 'customer'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {r.direction === 'customer' ? 'مرتجع عميل' : 'مرتجع لمورد'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{r.productName}</div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">{r.productCode}</div>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-800">{r.party}</span>
                        {r.originalReference && (
                          <span className="block text-[10px] text-slate-400 font-mono" dir="ltr">
                            ref: {r.originalReference}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center font-bold text-slate-900">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="p-3 text-center">
                        <span className="text-[11px] font-bold text-slate-700">
                          {r.direction === 'customer' && r.disposition
                            ? getReturnDispositionLabel(r.disposition).label
                            : r.reason}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        {r.originalUnitPrice ? (
                          <div>
                            <span className="font-bold text-slate-800">{formatEGP(r.originalUnitPrice)}</span>
                            {r.originalDiscountPercent !== undefined && r.originalDiscountPercent > 0 && (
                              <span className="block text-[10px] font-bold text-rose-600">
                                خصم: {r.originalDiscountPercent}%
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3 text-left font-black text-slate-900 tabular-nums">
                        {formatEGP(r.totalRefundAmount || 0)}
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setViewingVoucher({
                                type: r.direction === 'customer' ? 'customer_return' : 'supplier_return',
                                data: r,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
                            title="معاينة وطباعة سند المرتجع كملف PDF"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>سند</span>
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setReturnToDelete(r)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
                              title="حذف سجل المرتجع وتعديل الأرصدة تلقائياً"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Printable Return Voucher Modal */}
      {viewingVoucher && (
        <InvoiceViewModal
          invoice={viewingVoucher}
          onClose={() => setViewingVoucher(null)}
          onDelete={isAdmin ? (item) => {
            setViewingVoucher(null);
            setReturnToDelete(item.data as InventoryReturn);
          } : undefined}
          storeName={storeName}
        />
      )}

      {/* Confirm Delete Return Modal */}
      {returnToDelete && (
        <ConfirmDeleteModal
          isOpen={Boolean(returnToDelete)}
          onClose={() => setReturnToDelete(null)}
          onConfirm={handleConfirmDeleteReturn}
          isLoading={isDeletingReturn}
          title="تأكيد حذف وإلغاء سجل المرتجع"
          entityName={`مرتجع رقم ${returnToDelete.id} (${returnToDelete.productName} - ${returnToDelete.quantity} ${returnToDelete.unit})`}
          warningMessage={`سيتم حذف هذا المرتجع وإلغاء تأثيره المخزني والمالي (${formatEGP(returnToDelete.totalRefundAmount || 0)}) وإعادة الأرصدة لوضعها السابق.`}
        />
      )}

      {/* Barcode Scanner Modal */}
      {isScannerOpen && (
        <BarcodeScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleScanReturnItem}
          title={activeTab === 'customer' ? 'مسح باركود مرتجع العميل' : 'مسح باركود المرتجع للمورد'}
          subtitle="وجّه الكاميرا إلى باركود العبوة لتحديد الصنف ورقم التشغيلة تلقائياً"
        />
      )}
    </div>
  );
};
