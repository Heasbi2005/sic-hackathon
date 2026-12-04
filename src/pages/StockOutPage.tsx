import { useScannerWorkflow } from '../utils/useScannerWorkflow';
import { beginNewScannedProduct } from '../utils/barcodeWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { DiscountInput } from '../components/common/DiscountInput';
import { InvoiceViewModal, PrintableInvoice } from '../components/invoices/InvoiceViewModal';
import {
  ArrowUpRight,
  Plus,
  Trash2,
  Camera,
  CheckCircle2,
  AlertCircle,
  Printer,
  Search,
  Tag,
  Percent,
  Layers,
  Calendar,
  Building,
  Store,
  FileSpreadsheet,
  AlertTriangle,
  Receipt,
  Eye,
  History,
  X,
  Phone,
  DollarSign,
  Truck,
} from 'lucide-react';
import { formatEGP } from '../utils/inventory';
import {
  calculateLineItem,
  calculateInvoiceTotals,
  generateInvoiceNumber,
  round2,
} from '../utils/invoice';
import { Product, StockOutInvoice, StockOutInvoiceItem } from '../types/inventory';

interface EditableStockOutItem {
  tempKey: string;
  productId: string;
  productName: string;
  productCode: string;
  barcode: string;
  unit: string;
  quantityMode: 'cartons' | 'pieces';
  cartons: number;
  pieces: number;
  piecesPerCarton: number;
  originalUnitPrice: number;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  discountPercentage: number;
  discountAmount: number;
  netUnitPrice: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineNetTotal: number;
  availableStock: number;
  notes?: string;
}

export const StockOutPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    stockOutInvoices,
    createStockOutInvoice,
    lookupBarcode,
    showToast,
    storeName,
  } = useInventory();
  const { navigate, params } = useRouter();

  // Active view tab: 'new_invoice' or 'history'
  const [activeTab, setActiveTab] = useState<'new_invoice' | 'history'>('new_invoice');

  // Invoice header state
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => generateInvoiceNumber('INV-OUT'));
  const [invoiceDate, setInvoiceDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [customerName, setCustomerName] = useState('سوبرماركت كازيون - فرع المعادي');
  const [customerPhone, setCustomerPhone] = useState('01023456789');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [invoiceNotes, setInvoiceNotes] = useState('تسليم طلبيّة التوزيع الأسبوعية بحالة ممتازة');

  // Multi-item rows state
  const [items, setItems] = useState<EditableStockOutItem[]>([]);

  // Additional charges & overall discount
  const [additionalCharges, setAdditionalCharges] = useState<number>(0);
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);

  // Search & add product modal / quick add state
  const [quickSearchTerm, setQuickSearchTerm] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // History & Viewer modal state
  const [historySearchTerm, setHistorySearchTerm] = useState('');
  const [viewingInvoice, setViewingInvoice] = useState<PrintableInvoice | null>(null);

  // Suggested supermarket customers in Egypt
  const sampleCustomers = [
    { name: 'سوبرماركت كازيون - فرع المعادي', phone: '01023456789' },
    { name: 'هايبر وان - فرع الشيخ زايد', phone: '01198765432' },
    { name: 'أولاد رجب - فرع فيصل الرئيسي', phone: '01234567890' },
    { name: 'فتح الله جملة ماركت - المهندسين', phone: '01055443322' },
    { name: 'ماركت الفرجاني - شبرا مصر', phone: '01511223344' },
    { name: 'سوبرماركت خير زمان - مدينة نصر', phone: '01277889900' },
    { name: 'كشك البركة للحلويات - الدقي', phone: '01144332211' },
  ];

  // Initialize with product if passed in URL or first available product
  useEffect(() => {
    if (products.length > 0 && items.length === 0 && !new URLSearchParams(window.location.search).has('createdProductId') && !new URLSearchParams(window.location.search).has('resume')) {
      const operationalProducts = products.filter(product => !product.isArchived);
      const initialProduct = (params.productId && operationalProducts.find(p => p.id === params.productId)) || operationalProducts[0];
      if (initialProduct) {
        addItemRow(initialProduct);
      }
    }
  }, [products, params.productId]);

  // Add Item to Invoice
  const addItemRow = (product: Product) => {
    const pCount = product.piecesPerCarton || 1;
    const pieces = 0;
    const cartons = 0;
    const unitPrice = product.wholesalePrice || product.salePrice || 0;
    const lineCalc = calculateLineItem(pieces, unitPrice, 'percentage', 0);

    const newItem: EditableStockOutItem = {
      tempKey: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: product.id,
      productName: product.name,
      productCode: product.code,
      barcode: product.barcode || '',
      unit: product.unit || 'قطعة',
      quantityMode: 'cartons',
      cartons,
      pieces,
      piecesPerCarton: pCount,
      originalUnitPrice: unitPrice,
      discountType: 'percentage',
      discountValue: 0,
      discountPercentage: lineCalc.discountPercentage,
      discountAmount: lineCalc.lineDiscount,
      netUnitPrice: lineCalc.netUnitPrice,
      lineSubtotal: lineCalc.lineSubtotal,
      lineDiscount: lineCalc.lineDiscount,
      lineNetTotal: lineCalc.lineNetTotal,
      availableStock: product.quantity,
      notes: '',
    };

    setItems(prev => [...prev, newItem]);
    setQuickSearchTerm('');
  };

  // Remove Item from Invoice
  const handleRemoveItem = (tempKey: string) => {
    if (items.length <= 1) {
      showToast('يجب أن تحتوي فاتورة الصرف على صنف واحد على الأقل', 'info');
      return;
    }
    setItems(prev => prev.filter(it => it.tempKey !== tempKey));
  };

  // Handle Cartons Change in Item Row
  const handleCartonsChange = (tempKey: string, val: string) => {
    const numCartons = Math.max(0, Number(val) || 0);
    setItems(prev =>
      prev.map(it => {
        if (it.tempKey !== tempKey) return it;
        const pieces = Math.round(numCartons * it.piecesPerCarton);
        const lineCalc = calculateLineItem(pieces, it.originalUnitPrice, it.discountType, it.discountValue);
        return {
          ...it,
          cartons: numCartons,
          pieces,
          ...lineCalc,
        };
      })
    );
  };

  // Handle Pieces Change in Item Row
  const handlePiecesChange = (tempKey: string, val: string) => {
    const numPieces = Math.max(0, Number(val) || 0);
    setItems(prev =>
      prev.map(it => {
        if (it.tempKey !== tempKey) return it;
        const cartons = round2(numPieces / it.piecesPerCarton);
        const lineCalc = calculateLineItem(numPieces, it.originalUnitPrice, it.discountType, it.discountValue);
        return {
          ...it,
          cartons,
          pieces: numPieces,
          ...lineCalc,
        };
      })
    );
  };

  // Handle Unit Price Change
  const handleUnitPriceChange = (tempKey: string, val: string) => {
    const price = Math.max(0, Number(val) || 0);
    setItems(prev =>
      prev.map(it => {
        if (it.tempKey !== tempKey) return it;
        const lineCalc = calculateLineItem(it.pieces, price, it.discountType, it.discountValue);
        return {
          ...it,
          originalUnitPrice: price,
          ...lineCalc,
        };
      })
    );
  };

  // Handle Discount Type & Value Change
  const handleDiscountChange = (tempKey: string, type: 'percentage' | 'fixed', val: string) => {
    const discVal = Math.max(0, Number(val) || 0);
    setItems(prev =>
      prev.map(it => {
        if (it.tempKey !== tempKey) return it;
        const lineCalc = calculateLineItem(it.pieces, it.originalUnitPrice, type, discVal);
        return {
          ...it,
          discountType: type,
          discountValue: discVal,
          ...lineCalc,
        };
      })
    );
  };

  // Intelligent Barcode & GS1 scan handler
  useScannerWorkflow({items,invoiceNumber,invoiceDate,customerName,customerPhone,paymentStatus,invoiceNotes,additionalCharges,invoiceDiscountType,invoiceDiscountValue},draft=>{setItems(draft.items);setInvoiceNumber(draft.invoiceNumber);setInvoiceDate(draft.invoiceDate);setCustomerName(draft.customerName);setCustomerPhone(draft.customerPhone);setPaymentStatus(draft.paymentStatus);setInvoiceNotes(draft.invoiceNotes);setAdditionalCharges(draft.additionalCharges);setInvoiceDiscountType(draft.invoiceDiscountType);setInvoiceDiscountValue(draft.invoiceDiscountValue);},products,product=>addItemRow(product));

  const handleBarcodeScanned = async (barcode: string) => {
    const result = await lookupBarcode(barcode);
    if(result.error){showToast(result.message || 'تعذر البحث','error');return;}
    if (result.found && result.product) {
      const prod = result.product;
      const existingIdx = items.findIndex(it => it.productId === prod.id);

      if (existingIdx !== -1) {
        // Increment quantity if available in stock
        const existingItem = items[existingIdx];
        if (existingItem.pieces + 1 > existingItem.availableStock) {
          showToast(`تنبيه: لا يمكن زيادة كمية «${prod.name}» لتجاوزها الرصيد المتاح (${existingItem.availableStock})`, 'error');
        } else {
          handlePiecesChange(existingItem.tempKey, String(existingItem.pieces + 1));
          showToast(`تمت زيادة كمية «${prod.name}» في الفاتورة إلى (${existingItem.pieces + 1} قطعة)`);
        }
      } else {
        addItemRow(prod);
        showToast(`تمت إضافة «${prod.name}» إلى بنود فاتورة الصرف بنجاح`);
      }
    } else {
      beginNewScannedProduct(barcode,navigate);
      showToast(result.message || 'لم يتم العثور على صنف مسجل بهذا الباركود في المستودع', 'error');
    }
  };

  // Quick search suggestions
  const searchResults = useMemo(() => {
    if (!quickSearchTerm.trim()) return [];
    const term = quickSearchTerm.toLowerCase().trim();
    return products
      .filter(
        p =>
          p.name.toLowerCase().includes(term) ||
          p.code.toLowerCase().includes(term) ||
          (p.barcode && p.barcode.toLowerCase().includes(term)) ||
          p.brand.toLowerCase().includes(term)
      )
      .slice(0, 6);
  }, [products, quickSearchTerm]);

  // Overall Invoice Totals
  const invoiceTotals = useMemo(() => {
    return calculateInvoiceTotals(
      items,
      invoiceDiscountType,
      invoiceDiscountValue,
      additionalCharges
    );
  }, [items, invoiceDiscountType, invoiceDiscountValue, additionalCharges]);

  // Overdraft Validation: Check if any item requests more than sellable stock
  const overdraftItems = useMemo(() => {
    return items.filter(it => it.pieces > it.availableStock);
  }, [items]);

  // Save & Confirm Invoice
  const handleConfirmInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (items.length === 0) {
      setErrorMessage('يجب إضافة صنف واحد على الأقل في الفاتورة');
      return;
    }

    if (!customerName.trim()) {
      setErrorMessage('من فضلك حدد اسم العميل أو السوبرماركت المستلم');
      return;
    }

    if (overdraftItems.length > 0) {
      const offending = overdraftItems.map(i => `«${i.productName}» (مطلوب: ${i.pieces} | متاح: ${i.availableStock})`).join(', ');
      setErrorMessage(`لا يمكن تأكيد الصرف! الكمية تتجاوز الرصيد المتاح للأصناف التالية: ${offending}`);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createStockOutInvoice({
        invoiceNumber: invoiceNumber.trim() || generateInvoiceNumber('INV-OUT'),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        date: invoiceDate,
        paymentStatus,
        additionalCharges: Number(additionalCharges) || 0,
        invoiceDiscountType,
        invoiceDiscountValue: Number(invoiceDiscountValue) || 0,
        notes: invoiceNotes.trim() || undefined,
        items: items.map(it => ({
          productId: it.productId,
          productName: it.productName,
          quantityMode: it.quantityMode,
          cartons: it.cartons,
          pieces: it.pieces,
          originalUnitPrice: it.originalUnitPrice,
          discountType: it.discountType,
          discountValue: it.discountValue,
          notes: it.notes,
        })) as any,
      });

      if (result.success && result.invoice) {
        showToast(`تم إصدار فاتورة الصرف «${result.invoice.invoiceNumber}» بنجاح!`);
        setViewingInvoice({ type: 'stock_out', data: result.invoice });
        // Reset form for next invoice
        setInvoiceNumber(generateInvoiceNumber('INV-OUT'));
        setAdditionalCharges(0);
        setInvoiceDiscountValue(0);
        if (products.length > 0) {
          setItems([]);
        }
      } else {
        setErrorMessage(result.error || 'فشل إصدار الفاتورة وتحديث المخزون');
      }
    } catch {
      setErrorMessage('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filtered History of Invoices
  const filteredHistory = useMemo(() => {
    if (!historySearchTerm.trim()) return stockOutInvoices;
    const term = historySearchTerm.toLowerCase().trim();
    return stockOutInvoices.filter(
      inv =>
        inv.invoiceNumber.toLowerCase().includes(term) ||
        inv.customerName.toLowerCase().includes(term) ||
        (inv.customerPhone && inv.customerPhone.includes(term))
    );
  }, [stockOutInvoices, historySearchTerm]);

  return (
    <PageContainer>
      {/* 1. Header & Navigation Tabs */}
      <PageHeader
        title="إذن صرف وفاتورة توزيع"
        description="صرف البضائع والطلبيات للعملاء والسوبرماركت وتطبيق الخصومات مع التحديث الفوري للأرصدة"
        actions={
          <div className="flex items-center gap-1.5 bg-[#F5F6FA] p-1 rounded-xl border border-[#DDE3F0] text-xs font-semibold">
            <button
              onClick={() => setActiveTab('new_invoice')}
              className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'new_invoice'
                  ? 'bg-white text-[#5148D8] shadow-xs border border-[#DDE3F0] font-bold'
                  : 'text-[#69738D] hover:text-[#151D3B]'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>فاتورة صرف جديدة</span>
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-[#5148D8] shadow-xs border border-[#DDE3F0] font-bold'
                  : 'text-[#69738D] hover:text-[#151D3B]'
              }`}
            >
              <History className="w-4 h-4" />
              <span>سجل فواتير الصرف</span>
              {stockOutInvoices.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px]">
                  {stockOutInvoices.length}
                </span>
              )}
            </button>
          </div>
        }
      />

      {/* 2. TAB: NEW MULTI-ITEM STOCK ISSUING INVOICE */}
      {activeTab === 'new_invoice' && (
        <form onSubmit={handleConfirmInvoice} className="space-y-6">
          {errorMessage && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-3 animate-in fade-in">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Section A: Customer & Invoice Details */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-slate-800 font-extrabold text-sm sm:text-base">
                <Store className="w-5 h-5 text-indigo-600" />
                <span>بيانات الفاتورة والعميل المستلم</span>
              </div>
              <span className="text-xs font-mono text-slate-400" dir="ltr">{invoiceNumber}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Invoice Number */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رقم إذن الصرف / الفاتورة
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              {/* Date */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  تاريخ الصرف
                </label>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={e => setInvoiceDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              {/* Customer Selection / Input */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم العميل / السوبرماركت
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customerName}
                    onChange={e => setCustomerName(e.target.value)}
                    placeholder="مثال: سوبرماركت كازيون - فرع المعادي"
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  <select
                    onChange={e => {
                      const selected = sampleCustomers.find(c => c.name === e.target.value);
                      if (selected) {
                        setCustomerName(selected.name);
                        setCustomerPhone(selected.phone);
                      }
                    }}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    <option value="">عملاء FMCG مسجلون</option>
                    {sampleCustomers.map(c => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Customer Phone */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رقم الهاتف للتواصل
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={e => setCustomerPhone(e.target.value)}
                  placeholder="010XXXXXXXX"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Payment Status */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  حالة سداد الفاتورة
                </label>
                <select
                  value={paymentStatus}
                  onChange={e => setPaymentStatus(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="paid">مسددة بالكامل (نقداً / فوري)</option>
                  <option value="credit">آجل - فلوس لينا عند العميل</option>
                  <option value="partial">سداد جزئي</option>
                </select>
              </div>

              {/* Notes */}
              <div className="lg:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  ملاحظات الصرف والتحميل
                </label>
                <input
                  type="text"
                  value={invoiceNotes}
                  onChange={e => setInvoiceNotes(e.target.value)}
                  placeholder="ملاحظات التسليم، سيارة النقل، رقم إذن السائق..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section B: Multi-Product Invoice Lines */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-slate-800 font-extrabold text-sm sm:text-base">
                <Layers className="w-5 h-5 text-indigo-600" />
                <span>بنود أصناف الفاتورة ({items.length} أصناف)</span>
              </div>

              {/* Quick Add Search & Barcode Button */}
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={quickSearchTerm}
                    onChange={e => setQuickSearchTerm(e.target.value)}
                    placeholder="ابحث بالاسم أو الباركود لإضافة صنف..."
                    className="w-64 sm:w-80 pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {/* Autocomplete Dropdown */}
                  {searchResults.length > 0 && (
                    <div className="absolute z-20 top-full mt-1.5 w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden divide-y divide-slate-100 animate-in fade-in">
                      {searchResults.map(p => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addItemRow(p)}
                          className="w-full p-2.5 text-right hover:bg-indigo-50 flex items-center justify-between transition-colors cursor-pointer"
                        >
                          <div>
                            <div className="font-bold text-xs text-slate-900">{p.name}</div>
                            <div className="text-[10px] text-slate-500">
                              SKU: {p.code} | متاح: {p.quantity} قطعة
                            </div>
                          </div>
                          <span className="text-xs font-bold text-indigo-600">
                            {formatEGP(p.wholesalePrice || p.salePrice)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setIsScannerOpen(true)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                  title="مسح باركود بالكاميرا"
                >
                  <Camera className="w-4 h-4 text-slate-600" />
                  <span className="hidden sm:inline">باركود</span>
                </button>
              </div>
            </div>

            {/* Desktop Product Lines Table */}
            <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-xs text-right border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3 w-10">م</th>
                    <th className="p-3 min-w-[220px]">الصنف والمخزون المتاح</th>
                    <th className="p-3 text-center min-w-[130px]">الكمية المصروفة</th>
                    <th className="p-3 text-center min-w-[100px]">سعر البيع الأصلي</th>
                    <th className="p-3 text-center min-w-[140px]">الخصم</th>
                    <th className="p-3 text-center min-w-[100px]">الصافي للوحدة</th>
                    <th className="p-3 text-left min-w-[110px]">إجمالي الصافي</th>
                    <th className="p-3 text-center w-12">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it, idx) => {
                    const isOverdraft = it.pieces > it.availableStock;
                    return (
                      <tr
                        key={it.tempKey}
                        className={`transition-colors ${
                          isOverdraft ? 'bg-rose-50/80' : 'hover:bg-slate-50/50'
                        }`}
                      >
                        <td className="p-3 font-bold text-slate-400">{idx + 1}</td>

                        {/* Product Info & Sellable Stock */}
                        <td className="p-3">
                          <div className="font-bold text-slate-900">{it.productName}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            SKU: {it.productCode} {it.barcode ? `| ${it.barcode}` : ''}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                isOverdraft
                                  ? 'bg-rose-100 text-rose-800'
                                  : it.availableStock <= 10
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              المتاح للبيع: {it.availableStock} قطعة
                            </span>
                            {isOverdraft && (
                              <span className="text-[10px] text-rose-700 font-bold flex items-center gap-0.5">
                                <AlertTriangle className="w-3 h-3" />
                                عجز: {it.pieces - it.availableStock}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Quantity (Cartons & Pieces) */}
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <div className="w-20">
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={it.pieces}
                                onChange={e => handlePiecesChange(it.tempKey, e.target.value)}
                                className={`w-full px-2 py-1.5 rounded-lg text-center font-bold text-xs border ${
                                  isOverdraft
                                    ? 'border-rose-400 bg-rose-50 text-rose-800'
                                    : 'border-slate-200 bg-white text-slate-900'
                                }`}
                                title="الكمية بالقطع"
                              />
                              <span className="block text-[10px] text-slate-400 mt-0.5">قطعة</span>
                            </div>

                            <span className="text-slate-300 font-bold">=</span>

                            <div className="w-16">
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={it.cartons}
                                onChange={e => handleCartonsChange(it.tempKey, e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg text-center font-bold text-xs border border-slate-200 bg-white text-slate-800"
                                title="الكمية بالكرتونة"
                              />
                              <span className="block text-[10px] text-slate-400 mt-0.5">كرتونة</span>
                            </div>
                          </div>
                        </td>

                        {/* Original Unit Price */}
                        <td className="p-3 text-center">
                          <input
                            type="number"
                            min="0"
                            step="0.25"
                            value={it.originalUnitPrice}
                            onChange={e => handleUnitPriceChange(it.tempKey, e.target.value)}
                            className="w-20 px-2 py-1.5 rounded-lg text-center font-bold text-xs border border-slate-200 bg-white text-slate-900"
                          />
                          <span className="block text-[10px] text-slate-400 mt-0.5">ج.م</span>
                        </td>

                        {/* Discount (% or Fixed) */}
                        <td className="p-3 text-center">
                          <div className="mx-auto w-24">
                            <DiscountInput
                              value={it.discountValue}
                              type={it.discountType}
                              onChangeValue={raw => handleDiscountChange(it.tempKey, it.discountType, raw)}
                              onToggleType={() =>
                                handleDiscountChange(
                                  it.tempKey,
                                  it.discountType === 'percentage' ? 'fixed' : 'percentage',
                                  it.discountValue.toString()
                                )
                              }
                              ariaLabel={`خصم ${it.productName}`}
                            />
                          </div>
                          {it.lineDiscount > 0 && (
                            <span className="block text-[10px] font-bold text-rose-600 mt-0.5">
                              خصم: -{formatEGP(it.lineDiscount)}
                            </span>
                          )}
                        </td>

                        {/* Net Unit Price */}
                        <td className="p-3 text-center font-bold text-slate-800">
                          {formatEGP(it.netUnitPrice)}
                        </td>

                        {/* Line Net Total */}
                        <td className="p-3 text-left font-black text-slate-900 tabular-nums">
                          {formatEGP(it.lineNetTotal)}
                        </td>

                        {/* Remove Action */}
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(it.tempKey)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="حذف البند"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Product Lines Cards */}
            <div className="md:hidden space-y-3">
              {items.map((it, idx) => {
                const isOverdraft = it.pieces > it.availableStock;
                return (
                  <div
                    key={it.tempKey}
                    className={`p-3.5 bg-white rounded-2xl border transition-all shadow-2xs space-y-3 ${
                      isOverdraft ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold font-mono flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-xs text-slate-900">{it.productName}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
                          SKU: {it.productCode}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(it.tempKey)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center cursor-pointer"
                        title="حذف البند"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isOverdraft
                            ? 'bg-rose-100 text-rose-800'
                            : it.availableStock <= 10
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        المتاح للبيع: {it.availableStock} قطعة
                      </span>
                      {isOverdraft && (
                        <span className="text-[10px] text-rose-700 font-bold flex items-center gap-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          عجز: {it.pieces - it.availableStock}
                        </span>
                      )}
                    </div>

                    {/* Quantity Inputs */}
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-2 gap-2 text-center">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">الكمية (قطع)</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={it.pieces}
                          onChange={e => handlePiecesChange(it.tempKey, e.target.value)}
                          className={`w-full h-10 px-2 rounded-xl text-center font-bold font-mono text-sm border ${
                            isOverdraft
                              ? 'border-rose-400 bg-rose-50 text-rose-800'
                              : 'border-slate-300 bg-white text-slate-900'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">الكمية (كرتونة)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={it.cartons}
                          onChange={e => handleCartonsChange(it.tempKey, e.target.value)}
                          className="w-full h-10 px-2 rounded-xl text-center font-bold font-mono text-sm border border-slate-300 bg-white text-slate-800"
                        />
                      </div>
                    </div>

                    {/* Price & Discount Inputs */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">سعر البيع الأصلي</label>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={it.originalUnitPrice}
                          onChange={e => handleUnitPriceChange(it.tempKey, e.target.value)}
                          className="w-full h-11 px-2.5 rounded-xl text-center font-bold font-mono text-xs border border-slate-300 bg-white text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">الخصم</label>
                        <DiscountInput
                          value={it.discountValue}
                          type={it.discountType}
                          size="lg"
                          onChangeValue={raw => handleDiscountChange(it.tempKey, it.discountType, raw)}
                          onToggleType={() =>
                            handleDiscountChange(
                              it.tempKey,
                              it.discountType === 'percentage' ? 'fixed' : 'percentage',
                              it.discountValue.toString()
                            )
                          }
                          ariaLabel={`خصم ${it.productName}`}
                        />
                      </div>
                    </div>

                    {/* Line Totals Pill */}
                    <div className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between text-xs font-bold border border-slate-200">
                      <div>
                        <span className="text-[10px] text-slate-400 block">صافي الوحدة:</span>
                        <span className="font-mono text-slate-800">{formatEGP(it.netUnitPrice)}</span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">إجمالي السطر:</span>
                        <span className="font-mono font-black text-indigo-700 text-sm">{formatEGP(it.lineNetTotal)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add More Items Button */}
            <div className="flex justify-start">
              <button
                type="button"
                onClick={() => {
                  if (products.length > 0) {
                    addItemRow(products[0]);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة بند صنف آخر</span>
              </button>
            </div>
          </div>

          {/* Section C: Financial Totals & Confirmation */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Additional Charges and Overall Invoice Discount */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4 lg:col-span-1">
              <div className="flex items-center gap-2 text-slate-800 font-extrabold text-sm border-b border-slate-100 pb-2">
                <Tag className="w-4 h-4 text-indigo-600" />
                <span>خصومات ومصاريف إضافية</span>
              </div>

              {/* Additional Charges */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  مصاريف إضافية (شحن، تعتيق، خدمة نقل)
                </label>
                <div className="relative">
                  <Truck className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={additionalCharges}
                    onChange={e => setAdditionalCharges(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Invoice-level Discount */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  خصم تجاري إضافي على إجمالي الفاتورة
                </label>
                <DiscountInput
                  value={invoiceDiscountValue}
                  type={invoiceDiscountType}
                  fullWidth
                  onChangeValue={raw => setInvoiceDiscountValue(Math.max(0, Number(raw) || 0))}
                  onToggleType={() =>
                    setInvoiceDiscountType(prev => (prev === 'percentage' ? 'fixed' : 'percentage'))
                  }
                  ariaLabel="خصم إجمالي الفاتورة"
                />
              </div>
            </div>

            {/* Financial Summary & Confirm Card */}
            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-3xl p-6 lg:col-span-2 shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Receipt className="w-5 h-5 text-indigo-400" />
                    <span>ملخص الحسابات الإجمالية للفاتورة</span>
                  </h3>
                  <span className="text-xs text-indigo-200 font-mono">
                    إجمالي القطع: {invoiceTotals.totalPieces} قطعة
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                  <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                    <span className="block text-[11px] text-slate-300">الإجمالي قبل الخصم</span>
                    <span className="text-base font-bold tabular-nums">
                      {formatEGP(invoiceTotals.totalGross)}
                    </span>
                  </div>

                  <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                    <span className="block text-[11px] text-rose-300">إجمالي الخصومات</span>
                    <span className="text-base font-bold text-rose-400 tabular-nums">
                      -{formatEGP(invoiceTotals.totalDiscounts)}
                    </span>
                  </div>

                  <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                    <span className="block text-[11px] text-slate-300">مصاريف إضافية</span>
                    <span className="text-base font-bold text-indigo-300 tabular-nums">
                      +{formatEGP(additionalCharges)}
                    </span>
                  </div>

                  <div className="bg-white/10 p-3 rounded-2xl border border-indigo-400/30">
                    <span className="block text-[11px] text-indigo-200 font-bold">الصافي النهائي للفاتورة</span>
                    <span className="text-lg font-black text-emerald-400 tabular-nums">
                      {formatEGP(invoiceTotals.netTotal)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-300">
                  {overdraftItems.length > 0 ? (
                    <span className="text-rose-400 font-bold flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" />
                      يوجد عجز في رصيد {overdraftItems.length} صنف بالمخزن. يرجى تعديل الكميات.
                    </span>
                  ) : (
                    <span>
                      سيتم خصم الأصناف من رصيد المستودع وتوثيق إذن الصرف المحاسبي تلقائياً.
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || overdraftItems.length > 0}
                  className={`w-full sm:w-auto px-6 py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer ${
                    overdraftItems.length > 0
                      ? 'bg-slate-700 text-slate-400 cursor-not-allowed'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white active:scale-95'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSubmitting ? 'جاري تأكيد وحفظ الفاتورة...' : 'تأكيد وحفظ فاتورة الصرف'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* 3. TAB: HISTORY OF STOCK ISSUING INVOICES */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">سجل فواتير الصرف والتوزيع السابقة</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                استعراض وطباعة الفواتير وأذون الصرف متعددة الأصناف
              </p>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={historySearchTerm}
                onChange={e => setHistorySearchTerm(e.target.value)}
                placeholder="ابحث برقم الفاتورة أو اسم العميل..."
                className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Receipt className="w-12 h-12 mx-auto mb-3 stroke-1 text-slate-300" />
              <p className="font-bold text-sm text-slate-700">لا توجد فواتير صرف سابقة مطابقة</p>
              <p className="text-xs text-slate-400 mt-1">
                يمكنك إنشاء فاتورة صرف جديدة وسوف تظهر هنا برقمها وبنودها
              </p>
            </div>
          ) : (
            <>
              {/* Desktop History Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">رقم الفاتورة</th>
                      <th className="p-3">التاريخ</th>
                      <th className="p-3">العميل / السوبرماركت</th>
                      <th className="p-3 text-center">الأصناف</th>
                      <th className="p-3 text-center">إجمالي القطع</th>
                      <th className="p-3 text-center">الخصم الممنوح</th>
                      <th className="p-3 text-left">الصافي النهائي</th>
                      <th className="p-3 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHistory.map(inv => (
                      <tr key={inv.id} className="hover:bg-slate-50/50">
                        <td className="p-3 font-mono font-bold text-indigo-700" dir="ltr">
                          {inv.invoiceNumber}
                        </td>
                        <td className="p-3 text-slate-600">
                          {new Date(inv.date).toLocaleDateString('ar-EG-u-nu-latn', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </td>
                        <td className="p-3">
                          <span className="font-bold text-slate-900">{inv.customerName}</span>
                          {inv.customerPhone && (
                            <span className="block text-[10px] text-slate-400 font-mono">
                              {inv.customerPhone}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center font-bold text-slate-700">
                          {inv.itemsCount || inv.items.length} أصناف
                        </td>
                        <td className="p-3 text-center font-bold text-slate-900">
                          {inv.totalPieces} قطعة
                        </td>
                        <td className="p-3 text-center text-rose-600 font-bold">
                          {inv.totalDiscount > 0 ? `-${formatEGP(inv.totalDiscount)}` : '—'}
                        </td>
                        <td className="p-3 text-left font-black text-slate-900 tabular-nums">
                          {formatEGP(inv.finalTotal)}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => setViewingInvoice({ type: 'stock_out', data: inv })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>معاينة وطباعة</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile History Cards */}
              <div className="md:hidden space-y-3">
                {filteredHistory.map(inv => (
                  <div
                    key={inv.id}
                    className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-indigo-700 text-xs">
                        {inv.invoiceNumber}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {new Date(inv.date).toLocaleDateString('ar-EG-u-nu-latn', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    <div>
                      <div className="font-bold text-slate-900 text-xs">{inv.customerName}</div>
                      {inv.customerPhone && (
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">{inv.customerPhone}</div>
                      )}
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 block">الأصناف والقطع:</span>
                        <span className="font-bold text-slate-800">
                          {inv.itemsCount || inv.items.length} أصناف · {inv.totalPieces} قطعة
                        </span>
                      </div>
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 block">الصافي النهائي:</span>
                        <span className="font-mono font-black text-indigo-700 text-sm">
                          {formatEGP(inv.finalTotal)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setViewingInvoice({ type: 'stock_out', data: inv })}
                      className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 min-h-[38px] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة الفاتورة وطباعتها</span>
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Barcode Scanner Modal */}
      {isScannerOpen && (
        <BarcodeScanner
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScanSuccess={handleBarcodeScanned}
        />
      )}

      {/* Invoice Viewer & Print Modal */}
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
