import { InvoiceViewModal } from '../components/invoices/InvoiceViewModal';
import type { InventoryReturn } from '../types/inventory';
import { InvoiceNotesField, InvoiceNotes } from '../components/invoices/InvoiceNotes';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { getDocumentLabel } from '../domain/documentRegistry';
import { Button } from '../components/ui/Button';
import {
  RotateCcw,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  CheckCircle2,
  Lock,
  Package,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  calculateDiscountLockedCustomerReturn,
  calculateDiscountLockedSupplierReturn,
  roundMoney,
} from '../utils/financialEngine';
import { PurchaseInvoice, PurchaseInvoiceItem } from '../types/inventory';
import { calculateInvoiceReturnEligibility } from '../utils/invoice';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { SearchableInvoiceSelect, InvoiceOptionItem } from '../components/common/SearchableInvoiceSelect';

export const SmartReturnsPage: React.FC = () => {
  const {
    products,
    stockOutInvoices,
    purchaseInvoices,
    returns,
    recordCustomerReturn,
    recordSupplierReturn,
    showToast,
    refreshData,
  } = useInventory();

  // Mode: 'customer' (وارد للمخزن) | 'supplier' (خارج للشركة)
  const [returnDirection, setReturnDirection] = useState<'customer' | 'supplier'>('customer');

  // Customer Return Form State
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [customerReturnQty, setCustomerReturnQty] = useState<number>(0);
  const [customerReturnCartons, setCustomerReturnCartons] = useState<number>(0);
  const [customerReturnLoosePieces, setCustomerReturnLoosePieces] = useState<number>(0);
  const [customerDisposition, setCustomerDisposition] = useState<'GOOD_RESTOCK' | 'DAMAGED_LOSS'>('GOOD_RESTOCK');
  const [customerReturnReason, setCustomerReturnReason] = useState('إرجاع بمعرفة العميل');
  const [customerPartyName, setCustomerPartyName] = useState('عميل نقدي');
  const [customerSettlementMode, setCustomerSettlementMode] = useState<'credit' | 'cash'>('credit');

  // Supplier Return Form State
  const [selectedSupplierInvoiceId, setSelectedSupplierInvoiceId] = useState('');
  const [supplierProductId, setSupplierProductId] = useState('');
  const [supplierReturnQty, setSupplierReturnQty] = useState<number>(0);
  const [supplierReturnCartons, setSupplierReturnCartons] = useState<number>(0);
  const [supplierReturnLoosePieces, setSupplierReturnLoosePieces] = useState<number>(0);
  const [supplierPartyName, setSupplierPartyName] = useState('');
  const [supplierReturnReason, setSupplierReturnReason] = useState('إرجاع للشركة الموردة');
  const [fromDamagedQuarantine, setFromDamagedQuarantine] = useState(false);
  const [supplierSettlementMode, setSupplierSettlementMode] = useState<'credit' | 'cash'>('credit');

  const [customerNotes,setCustomerNotes]=useState('');
  const [supplierNotes,setSupplierNotes]=useState('');
  const [viewReturn,setViewReturn]=useState<InventoryReturn|null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    void refreshData();
  }, []);

  const selectedCustomerInvoice = useMemo(
    () => stockOutInvoices.find(invoice => invoice.id === selectedInvoiceId || invoice.invoiceNumber === selectedInvoiceId),
    [stockOutInvoices, selectedInvoiceId]
  );
  const selectedSupplierInvoice = useMemo(
    () => purchaseInvoices.find(invoice => invoice.id === selectedSupplierInvoiceId || invoice.invoiceNumber === selectedSupplierInvoiceId),
    [purchaseInvoices, selectedSupplierInvoiceId]
  );

  // Auto-clear selected invoice if it is fully returned
  useEffect(() => {
    if (selectedCustomerInvoice) {
      const eligibility = calculateInvoiceReturnEligibility(selectedCustomerInvoice);
      if (eligibility.isFullyReturned || eligibility.totalRemainingPieces <= 0) {
        setSelectedInvoiceId('');
        setSelectedProductId('');
        setCustomerReturnQty(0);
      }
    }
  }, [selectedCustomerInvoice]);

  useEffect(() => {
    if (selectedSupplierInvoice) {
      const eligibility = calculateInvoiceReturnEligibility(selectedSupplierInvoice);
      if (eligibility.isFullyReturned || eligibility.totalRemainingPieces <= 0) {
        setSelectedSupplierInvoiceId('');
        setSupplierProductId('');
        setSupplierReturnQty(0);
      }
    }
  }, [selectedSupplierInvoice]);

  // Only products with remaining returnable quantity > 0 for the selected invoice
  const customerProducts = useMemo(() => {
    if (!selectedCustomerInvoice) return products;
    const eligibleItemProductIds = new Set(
      selectedCustomerInvoice.items
        .filter(item => Math.max(0, item.pieces - (item.returnedQuantity || 0)) > 0)
        .map(item => item.productId)
    );
    return products.filter(product => eligibleItemProductIds.has(product.id));
  }, [products, selectedCustomerInvoice]);

  const supplierProducts = useMemo(() => {
    if (!selectedSupplierInvoice) return products;
    const eligibleItemProductIds = new Set(
      selectedSupplierInvoice.items
        .filter(item => Math.max(0, item.pieces - (item.returnedQuantity || 0)) > 0)
        .map(item => item.productId)
    );
    return products.filter(product => eligibleItemProductIds.has(product.id));
  }, [products, selectedSupplierInvoice]);

  // If currently selected product reached 0 remaining, auto-select next eligible product
  useEffect(() => {
    if (selectedCustomerInvoice && selectedProductId) {
      const currentItem = selectedCustomerInvoice.items.find(it => it.productId === selectedProductId);
      const remaining = currentItem ? Math.max(0, currentItem.pieces - (currentItem.returnedQuantity || 0)) : 0;
      if (remaining <= 0) {
        const next = selectedCustomerInvoice.items.find(it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0);
        setSelectedProductId(next ? next.productId : '');
        setCustomerReturnQty(0);
      }
    }
  }, [selectedCustomerInvoice, selectedProductId]);

  useEffect(() => {
    if (selectedSupplierInvoice && supplierProductId) {
      const currentItem = selectedSupplierInvoice.items.find(it => it.productId === supplierProductId);
      const remaining = currentItem ? Math.max(0, currentItem.pieces - (currentItem.returnedQuantity || 0)) : 0;
      if (remaining <= 0) {
        const next = selectedSupplierInvoice.items.find(it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0);
        setSupplierProductId(next ? next.productId : '');
        setSupplierReturnQty(0);
      }
    }
  }, [selectedSupplierInvoice, supplierProductId]);

  // Full transformed invoices (for informational detection in combobox)
  const allCustomerInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return stockOutInvoices.map(inv => {
      const eligibility = calculateInvoiceReturnEligibility(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.customerName,
        date: inv.date,
        finalTotal: (inv as any).finalTotal ?? inv.netTotal,
        netTotal: inv.netTotal,
        totalPieces: eligibility.totalOriginalPieces,
        remainingPieces: eligibility.totalRemainingPieces,
        returnedAmount: inv.returnedAmount || 0,
        returnStatus: eligibility.returnStatus,
        isFullyReturned: eligibility.isFullyReturned,
        items: inv.items?.map(it => ({
          barcode: it.barcode,
          productName: it.productName,
          productId: it.productId,
          pieces: it.pieces,
          returnedQuantity: it.returnedQuantity || 0,
          remainingPieces: Math.max(0, it.pieces - (it.returnedQuantity || 0)),
        })),
      };
    });
  }, [stockOutInvoices]);

  // Search dropdown results: EXCLUDE fully returned invoices!
  const customerInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return allCustomerInvoiceOptions.filter(inv => !inv.isFullyReturned && (inv.remainingPieces ?? 1) > 0);
  }, [allCustomerInvoiceOptions]);

  const allSupplierInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return purchaseInvoices.map(inv => {
      const eligibility = calculateInvoiceReturnEligibility(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.supplierName,
        date: inv.date,
        finalTotal: (inv as any).finalTotal ?? inv.netTotal,
        netTotal: inv.netTotal,
        totalPieces: eligibility.totalOriginalPieces,
        remainingPieces: eligibility.totalRemainingPieces,
        returnedAmount: inv.returnedAmount || 0,
        returnStatus: eligibility.returnStatus,
        isFullyReturned: eligibility.isFullyReturned,
        items: inv.items?.map(it => ({
          barcode: it.barcode,
          productName: it.productName,
          productId: it.productId,
          pieces: it.pieces,
          returnedQuantity: it.returnedQuantity || 0,
          remainingPieces: Math.max(0, it.pieces - (it.returnedQuantity || 0)),
        })),
      };
    });
  }, [purchaseInvoices]);

  // Search dropdown results: EXCLUDE fully returned invoices!
  const supplierInvoiceOptions = useMemo<InvoiceOptionItem[]>(() => {
    return allSupplierInvoiceOptions.filter(inv => !inv.isFullyReturned && (inv.remainingPieces ?? 1) > 0);
  }, [allSupplierInvoiceOptions]);

  // -------------------------------------------------------------
  // CUSTOMER RETURN: HISTORICAL SNAPSHOT CALCULATION
  // -------------------------------------------------------------
  const customerHistoricalSnapshot = useMemo(() => {
    if (!selectedProductId) return null;

    const prod = products.find(p => p.id === selectedProductId);
    if (!prod) return null;

    let baseSell = prod.salePrice || prod.wholesalePrice || 0;
    let netSell = prod.salePrice || prod.wholesalePrice || 0;
    let discountPercent = 0;
    let costAtSale = prod.costPrice || 0;
    let maxReturnable = Math.max(1, customerReturnQty);
    let invoiceNum = '';
    let invoiceDiscountPerPiece = 0;
    let originalItemId = '';

    if (selectedInvoiceId) {
      const inv = stockOutInvoices.find(i => i.id === selectedInvoiceId || i.invoiceNumber === selectedInvoiceId);
      if (inv) {
        invoiceNum = inv.invoiceNumber;
        const item = inv.items.find(it => it.productId === selectedProductId);
        if (item) {
          baseSell = item.originalUnitPrice;
          netSell = item.netUnitPrice;
          discountPercent = item.discountPercentage || 0;
          invoiceDiscountPerPiece = item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
          costAtSale = item.unitCostAtSale ?? prod.costPrice ?? costAtSale;
          originalItemId = item.id;
          const alreadyRet = item.returnedQuantity || 0;
          maxReturnable = Math.max(0, item.pieces - alreadyRet);
        }
      }
    } else {
      const latest = [...stockOutInvoices]
        .filter(inv => inv.items.some(item => item.productId === selectedProductId))
        .filter(inv => !customerPartyName.trim() || inv.customerName.trim().toLowerCase() === customerPartyName.trim().toLowerCase())
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const item = latest?.items.find(line => line.productId === selectedProductId);
      if (item) {
        invoiceNum = latest!.invoiceNumber;
        baseSell = item.originalUnitPrice;
        netSell = item.netUnitPrice;
        discountPercent = item.discountPercentage || 0;
        invoiceDiscountPerPiece = item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
        costAtSale = item.unitCostAtSale ?? prod.costPrice ?? costAtSale;
      }
    }

    const calc = calculateDiscountLockedCustomerReturn({
      returnedPieces: customerReturnQty,
      originalBaseUnitPrice: baseSell,
      originalNetUnitPrice: netSell,
      originalUnitCostAtSale: costAtSale,
      originalSoldPieces: maxReturnable,
      alreadyReturnedPieces: 0,
      disposition: customerDisposition,
    });

    return {
      product: prod,
      baseSell,
      netSell,
      discountPercent,
      costAtSale,
      maxReturnable,
      invoiceNum,
      invoiceDiscountPerPiece,
      effectiveDiscountPercent: baseSell > 0 ? ((baseSell - netSell) / baseSell) * 100 : 0,
      originalItemId,
      ...calc,
    };
  }, [selectedProductId, selectedInvoiceId, customerReturnQty, customerDisposition, customerPartyName, products, stockOutInvoices]);

  // -------------------------------------------------------------
  // SUPPLIER RETURN: HISTORICAL SNAPSHOT CALCULATION
  // -------------------------------------------------------------
  const supplierHistoricalSnapshot = useMemo(() => {
    if (!supplierProductId) return null;

    const prod = products.find(p => p.id === supplierProductId);
    if (!prod) return null;

    let baseBuy = prod.costPrice || 0;
    let netCost = prod.costPrice || 0;
    let discountPercent = 0;
    let maxReturnable = fromDamagedQuarantine ? (prod.damagedQuantity || 0) : prod.quantity;
    let invoiceNum = '';
    let invoiceDiscountPerPiece = 0;
    let originalItemId = '';

    if (selectedSupplierInvoiceId) {
      const inv = purchaseInvoices.find((i: PurchaseInvoice) => i.id === selectedSupplierInvoiceId || i.invoiceNumber === selectedSupplierInvoiceId);
      if (inv) {
        invoiceNum = inv.invoiceNumber;
        const item = inv.items.find((it: PurchaseInvoiceItem) => it.productId === supplierProductId);
        if (item) {
          baseBuy = item.originalUnitPrice || item.unitCost;
          netCost = item.netUnitPrice;
          discountPercent = item.discountPercentage || 0;
          invoiceDiscountPerPiece = item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
          originalItemId = item.id;
          const alreadyRet = item.returnedQuantity || 0;
          maxReturnable = Math.max(0, item.pieces - alreadyRet);
        }
      }
    } else {
      const supplierName = supplierPartyName.trim().toLowerCase();
      const latest = [...purchaseInvoices]
        .filter(inv => inv.items.some(item => item.productId === supplierProductId))
        .filter(inv => !supplierName || inv.supplierName.trim().toLowerCase() === supplierName)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
      const item = latest?.items.find(line => line.productId === supplierProductId);
      if (item) {
        invoiceNum = latest!.invoiceNumber;
        baseBuy = item.originalUnitPrice || item.unitCost;
        netCost = item.netUnitPrice;
        discountPercent = item.discountPercentage || 0;
        invoiceDiscountPerPiece = item.pieces > 0 ? (item.distributedInvoiceDiscountAmount || 0) / item.pieces : 0;
      }
    }

    const calc = calculateDiscountLockedSupplierReturn({
      returnedPieces: supplierReturnQty,
      originalBaseUnitPrice: baseBuy,
      originalNetUnitCost: netCost,
      originalSupplierDiscountPercent: discountPercent,
      fromDamagedQuarantine,
    });

    return {
      product: prod,
      baseBuy,
      netCost,
      discountPercent,
      maxReturnable,
      invoiceNum,
      invoiceDiscountPerPiece,
      effectiveDiscountPercent: baseBuy > 0 ? ((baseBuy - netCost) / baseBuy) * 100 : 0,
      originalItemId,
      ...calc,
    };
  }, [supplierProductId, selectedSupplierInvoiceId, supplierReturnQty, fromDamagedQuarantine, supplierPartyName, products, purchaseInvoices]);

  // Submit Customer Return
  const handleSubmitCustomerReturn = async () => {
    if (!selectedProductId || customerReturnQty <= 0) {
      showToast('يرجى اختيار الصنف وتحديد كمية أكبر من الصفر', 'error');
      return;
    }

    if (customerHistoricalSnapshot && customerReturnQty > customerHistoricalSnapshot.maxReturnable && selectedInvoiceId) {
      showToast(`الكمية المرتجعة (${customerReturnQty}) تتجاوز المتبقي في الفاتورة (${customerHistoricalSnapshot.maxReturnable})`, 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await recordCustomerReturn({
        productId: selectedProductId,
        quantity: customerReturnQty,
        party: customerPartyName.trim() || 'عميل نقدي',
        reason: customerReturnReason.trim(),
        notes: customerNotes.trim() || undefined,
        disposition: customerDisposition === 'GOOD_RESTOCK' ? 'resaleable' : 'damaged',
        originalInvoiceId: selectedInvoiceId || undefined,
        originalItemId: customerHistoricalSnapshot?.originalItemId || undefined,
        piecesPerCarton: customerHistoricalSnapshot?.product.piecesPerCarton || 1,
        cartons: customerReturnCartons,
        loosePieces: customerReturnLoosePieces,
        settlementMode: customerSettlementMode,
      });

      if (res.success) {
        showToast('تم تسجيل مرتجع العميل وتثبيت الخصم التاريخي بنجاح لمنع أي خسارة!', 'success');
        setCustomerNotes('');
        await refreshData();

        if (res.isFullyReturned || !selectedInvoiceId) {
          // Invoice is depleted or unlinked: clear invoice selection
          setSelectedInvoiceId('');
          setSelectedProductId('');
          setCustomerReturnQty(0);
          setCustomerReturnCartons(0);
          setCustomerReturnLoosePieces(0);
        } else {
          // Invoice is still eligible (partial return)
          const updatedInv = res.invoice;
          const currentLine = updatedInv?.items?.find((it: any) => it.productId === selectedProductId);
          const remainingLinePieces = currentLine ? Math.max(0, currentLine.pieces - (currentLine.returnedQuantity || 0)) : 0;
          if (remainingLinePieces > 0) {
            setCustomerReturnQty(0);
            setCustomerReturnCartons(0);
            setCustomerReturnLoosePieces(0);
          } else {
            // Depleted current line, try to advance to another eligible line in same invoice
            const nextLine = updatedInv?.items?.find((it: any) => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0);
            if (nextLine) {
              setSelectedProductId(nextLine.productId);
              setCustomerReturnQty(0);
              setCustomerReturnCartons(0);
              setCustomerReturnLoosePieces(0);
            } else {
              setSelectedInvoiceId('');
              setSelectedProductId('');
              setCustomerReturnQty(0);
              setCustomerReturnCartons(0);
              setCustomerReturnLoosePieces(0);
            }
          }
        }
      } else {
        showToast(res.error || 'فشل تسجيل المرتجع', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submit Supplier Return
  const handleSubmitSupplierReturn = async () => {
    if (!supplierProductId || supplierReturnQty <= 0) {
      showToast('يرجى اختيار الصنف وتحديد الكمية', 'error');
      return;
    }
    if (supplierHistoricalSnapshot && supplierReturnQty > supplierHistoricalSnapshot.maxReturnable) {
      showToast(`الكمية المرتجعة (${supplierReturnQty}) تتجاوز المتاح للإرجاع (${supplierHistoricalSnapshot.maxReturnable})`, 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const prod = products.find(p => p.id === supplierProductId);
      const supplierName = supplierPartyName.trim() || prod?.supplierName || prod?.brand || 'المورد الرئيسي';

      const res = await recordSupplierReturn({
        productId: supplierProductId,
        quantity: supplierReturnQty,
        supplierName,
        reason: supplierReturnReason.trim(),
        notes: supplierNotes.trim() || undefined,
        originalInvoiceId: selectedSupplierInvoiceId || undefined,
        originalItemId: supplierHistoricalSnapshot?.originalItemId || undefined,
        piecesPerCarton: supplierHistoricalSnapshot?.product.piecesPerCarton || 1,
        cartons: supplierReturnCartons,
        loosePieces: supplierReturnLoosePieces,
        fromDamagedQuarantine,
        settlementMode: supplierSettlementMode,
      });

      if (res.success) {
        showToast('تم تسجيل مرتجع الشركة وإعادة خصم المورد بدقة تامة!', 'success');
        setSupplierNotes('');
        await refreshData();

        if (res.isFullyReturned || !selectedSupplierInvoiceId) {
          // Invoice is depleted or unlinked: clear invoice selection
          setSelectedSupplierInvoiceId('');
          setSupplierProductId('');
          setSupplierReturnQty(0);
          setSupplierReturnCartons(0);
          setSupplierReturnLoosePieces(0);
        } else {
          // Invoice is still eligible (partial return)
          const updatedInv = res.invoice;
          const currentLine = updatedInv?.items?.find((it: any) => it.productId === supplierProductId);
          const remainingLinePieces = currentLine ? Math.max(0, currentLine.pieces - (currentLine.returnedQuantity || 0)) : 0;
          if (remainingLinePieces > 0) {
            setSupplierReturnQty(0);
            setSupplierReturnCartons(0);
            setSupplierReturnLoosePieces(0);
          } else {
            // Depleted current line, try to advance to another eligible line in same invoice
            const nextLine = updatedInv?.items?.find((it: any) => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0);
            if (nextLine) {
              setSupplierProductId(nextLine.productId);
              setSupplierReturnQty(0);
              setSupplierReturnCartons(0);
              setSupplierReturnLoosePieces(0);
            } else {
              setSelectedSupplierInvoiceId('');
              setSupplierProductId('');
              setSupplierReturnQty(0);
              setSupplierReturnCartons(0);
              setSupplierReturnLoosePieces(0);
            }
          }
        }
      } else {
        showToast(res.error || 'فشل تسجيل المرتجع للشركة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const packSize = returnDirection === 'customer'
    ? Math.max(1, customerHistoricalSnapshot?.product.piecesPerCarton || 1)
    : Math.max(1, supplierHistoricalSnapshot?.product.piecesPerCarton || 1);

  return (
    <PageContainer>
      {/* Page Header */}
      <PageHeader
        title="مرتجعات المبيعات والمشتريات"
        description="إرجاع البضاعة بالخصم التاريخي الصافي لحماية أرباحك ومنع سداد أي مبالغ إضافية"
        actions={
          <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setReturnDirection('customer')}
              className={`flex items-center justify-center gap-2 h-11 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                returnDirection === 'customer'
                  ? 'bg-emerald-50 border-2 border-emerald-500 text-emerald-800 shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="whitespace-nowrap">{getDocumentLabel('sales_return')}</span>
            </button>

            <button
              type="button"
              onClick={() => setReturnDirection('supplier')}
              className={`flex items-center justify-center gap-2 h-11 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                returnDirection === 'supplier'
                  ? 'bg-indigo-50 border-2 border-indigo-600 text-indigo-900 shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ArrowUpRight className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="whitespace-nowrap">{getDocumentLabel('purchase_return')}</span>
            </button>
          </div>
        }
      />

      {/* ========================================================= */}
      {/* SECTION 1: CUSTOMER RETURN (وارد للمخزن)                   */}
      {/* ========================================================= */}
      {returnDirection === 'customer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Input Form (7 cols / 60% on desktop) */}
          <div className="col-span-12 lg:col-span-7 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                بيانات المرتجع من العميل
              </h3>
              <span className="text-[11px] font-bold text-slate-500">حقول قياسية بارتفاع 48px</span>
            </div>

            {/* Field 1: Invoice Combobox Selection (No overlap with field below) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                ربط بفاتورة بيع سابقة (موصى به لاسترجاع الخصم التاريخي بدقة):
              </label>
              <SearchableInvoiceSelect
                invoices={customerInvoiceOptions}
                allInvoices={allCustomerInvoiceOptions}
                selectedInvoiceId={selectedInvoiceId}
                direction="customer"
                placeholder="ابحث برقم الفاتورة، اسم العميل، أو باركود الصنف..."
                emptyLabel="— إرجاع حر بدون تحديد فاتورة (سيتم تطبيق آخر خصم مسجل) —"
                onSelectInvoice={invId => {
                  setSelectedInvoiceId(invId);
                  const inv = stockOutInvoices.find(i => i.id === invId);
                  if (inv) {
                    const firstEligible = inv.items.find(it => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0) || inv.items[0];
                    if (firstEligible) {
                      setSelectedProductId(firstEligible.productId);
                    }
                    setCustomerPartyName(inv.customerName);
                    setCustomerReturnCartons(0);
                    setCustomerReturnLoosePieces(0);
                    setCustomerReturnQty(0);
                  } else {
                    setSelectedProductId('');
                  }
                }}
              />
            </div>

            {/* Field 2: Product Search & Combobox (Separated by clean 20px rhythm) */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                الصنف المرتجع <span className="text-rose-500">*</span>
              </label>
              <SearchableProductSelect
                includeArchived
                products={customerProducts}
                selectedProductId={selectedProductId}
                onSelectProduct={p => {
                  setSelectedProductId(p.id);
                  setCustomerReturnCartons(0);
                  setCustomerReturnLoosePieces(0);
                  setCustomerReturnQty(0);
                }}
                placeholder="ابحث بالاسم أو الباركود عن الصنف المرتجع..."
                showStockInfo={true}
                showPriceInfo={true}
              />
            </div>

            {/* Field 3: Anti-CLS Fixed Geometry Unit & Quantity Box */}
            <div className="p-4 bg-slate-50/70 rounded-2xl border border-slate-200/90 space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-indigo-600" />
                  الكمية المرتجعة (تخطيط ثابت لمنع اهتزاز الشاشة)
                </span>
                <span className="text-[11px] text-slate-500 font-mono">
                  العبوة: {packSize} قطعة / كرتونة
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {/* Cartons Input */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">كراتين</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={customerReturnCartons || ''}
                    placeholder="0"
                    onChange={e => {
                      const cartons = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setCustomerReturnCartons(cartons);
                      setCustomerReturnQty(cartons * packSize + customerReturnLoosePieces);
                    }}
                    className="w-full h-12 rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all tabular-nums text-center"
                  />
                </div>

                {/* Loose Pieces Input */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">قطع فرط</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={customerReturnLoosePieces || ''}
                    placeholder="0"
                    onChange={e => {
                      const loose = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setCustomerReturnLoosePieces(loose);
                      setCustomerReturnQty(customerReturnCartons * packSize + loose);
                    }}
                    className="w-full h-12 rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all tabular-nums text-center"
                  />
                </div>

                {/* Packaging Specification Badge (Fixed Height, No jumping) */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">سعة الكرتونة</span>
                  <div className="w-full h-12 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center font-mono text-xs font-bold text-slate-700 tabular-nums">
                    {packSize} قطعة
                  </div>
                </div>

                {/* Total Pieces Computed Badge */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-indigo-700">إجمالي القطع</span>
                  <div className="w-full h-12 rounded-xl border border-indigo-200 bg-indigo-50/70 flex items-center justify-center font-mono text-sm font-black text-indigo-700 tabular-nums whitespace-nowrap">
                    {customerReturnQty} قطعة
                  </div>
                </div>
              </div>
            </div>

            {/* Field 4: Customer Name Input */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                اسم العميل
              </label>
              <input
                type="text"
                value={customerPartyName}
                onChange={e => setCustomerPartyName(e.target.value)}
                readOnly={Boolean(selectedInvoiceId)}
                className={`w-full h-12 px-3.5 rounded-xl border text-xs sm:text-sm font-medium transition-all ${
                  selectedInvoiceId
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-slate-50/60 border-slate-200 text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15'
                }`}
              />
            </div>

            {/* Field 5: Segmented Disposition Selector (سليمة / تالفة) */}
            <div className="space-y-2">
              <label className="block text-sm font-semibold text-slate-700">
                حالة البضاعة المرتجعة من العميل:
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setCustomerDisposition('GOOD_RESTOCK')}
                  className={`h-12 flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer select-none ${
                    customerDisposition === 'GOOD_RESTOCK'
                      ? 'bg-emerald-50 border-2 border-emerald-500 text-emerald-800 font-bold shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="truncate">سليمة (تعود للرصيد المتاح)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCustomerDisposition('DAMAGED_LOSS')}
                  className={`h-12 flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm transition-all cursor-pointer select-none ${
                    customerDisposition === 'DAMAGED_LOSS'
                      ? 'bg-rose-50 border-2 border-rose-500 text-rose-800 font-bold shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                  <span className="truncate">تالفة (تحول لتوالف الشركة)</span>
                </button>
              </div>
            </div>

            {/* Field 6: Settlement Mode */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                تسوية أي مبلغ زائد بعد خصم الفلوس المتبقية على العميل:
              </label>
              <select
                value={customerSettlementMode}
                onChange={event => setCustomerSettlementMode(event.target.value as 'credit' | 'cash')}
                className="w-full h-12 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all duration-200 cursor-pointer"
              >
                <option value="credit">تسجيلها فلوس علينا للعميل (من غير صرف نقدي الآن)</option>
                <option value="cash">صرف الفائض نقداً من الخزينة</option>
              </select>
            </div>

            {/* Field 7: Return Reason */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                سبب الإرجاع (اختياري)
              </label>
              <input
                type="text"
                placeholder="تغيير طلب، تاريخ انتهاء، كسر في الكرتونة..."
                value={customerReturnReason}
                onChange={e => setCustomerReturnReason(e.target.value)}
                className="w-full h-12 px-3.5 bg-slate-50/60 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all duration-200"
              />
            </div>
                  <InvoiceNotesField value={customerNotes} onChange={setCustomerNotes} />

            {/* Primary Action Button: 48px height, rounded-xl, font-bold */}
            <button
              type="button"
              onClick={handleSubmitCustomerReturn}
              disabled={isSubmitting || !selectedProductId || customerReturnQty <= 0 || Boolean(selectedInvoiceId && customerHistoricalSnapshot && customerHistoricalSnapshot.maxReturnable <= 0)}
              className="w-full h-12 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60 disabled:pointer-events-none text-white font-bold text-sm sm:text-base rounded-xl shadow-md shadow-indigo-500/20 transition-all cursor-pointer flex items-center justify-center gap-2.5"
            >
              {isSubmitting ? (
                <>
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                  <span>جاري التأكيد والقيد...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>تأكيد وحفظ مرتجع العميل بالخصم المقفول</span>
                </>
              )}
            </button>

            {selectedInvoiceId && customerHistoricalSnapshot?.maxReturnable === 0 && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-bold text-rose-700 animate-in fade-in">
                تم إرجاع كامل كمية هذا الصنف من هذه الفاتورة مسبقاً
              </p>
            )}
          </div>

          {/* Historical Discount Card (5 cols / 40% on desktop, sticky top-6, fixed min-h-[340px]) */}
          <div className="col-span-12 lg:col-span-5 sticky top-6 space-y-4">
            <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden min-h-[340px] flex flex-col justify-between transition-all duration-200 ease-in-out">
              {customerHistoricalSnapshot ? (
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-600" />
                      <span className="font-extrabold text-sm text-slate-900">بطاقة كشف الخصم التاريخي</span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full text-[11px] font-bold whitespace-nowrap">
                      قفل السعر لمنع الخسارة
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs text-slate-600">
                    <div className="flex justify-between items-center py-1 border-b border-slate-50">
                      <span>الصنف:</span>
                      <span className="font-extrabold text-slate-900 truncate max-w-[200px]" title={customerHistoricalSnapshot.product.name}>
                        {customerHistoricalSnapshot.product.name}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50">
                      <span>السعر الأساسي قبل الخصم:</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {customerHistoricalSnapshot.baseSell.toFixed(2)} ج
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50">
                      <span>سعر الكرتونة الأساسي ({packSize} قطعة):</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {(customerHistoricalSnapshot.baseSell * packSize).toFixed(2)} ج
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50 text-emerald-700">
                      <span>خصم الصنف وقت البيع:</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        {customerHistoricalSnapshot.discountPercent.toFixed(1)}% (-{customerHistoricalSnapshot.originalUnitDiscount.toFixed(2)} ج)
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50 text-slate-600">
                      <span>نصيب القطعة من خصم الفاتورة العام:</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        -{customerHistoricalSnapshot.invoiceDiscountPerPiece.toFixed(2)} ج
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50 text-indigo-700">
                      <span>الخصم التاريخي الفعلي:</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        {customerHistoricalSnapshot.effectiveDiscountPercent.toFixed(2)}%
                      </span>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                      <span className="font-extrabold text-slate-900">صافي سعر القطعة المعتمد للمرتجع:</span>
                      <span className="font-mono font-black text-indigo-700 tabular-nums whitespace-nowrap">
                        {customerHistoricalSnapshot.lockedNetUnitPrice.toFixed(2)} ج
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-xs">
                      <span>صافي سعر الكرتونة المقفول:</span>
                      <span className="font-mono font-bold text-indigo-700 tabular-nums whitespace-nowrap">
                        {(customerHistoricalSnapshot.lockedNetUnitPrice * packSize).toFixed(2)} ج
                      </span>
                    </div>

                    {selectedInvoiceId && (
                      <div className="flex justify-between items-center font-bold text-slate-900 pt-1">
                        <span>أقصى كمية قابلة للإرجاع من الفاتورة:</span>
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          {customerHistoricalSnapshot.maxReturnable} قطعة
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Final Calculation Result Box */}
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 mt-4">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-600 font-semibold">المبلغ المسترد للعميل ({customerReturnQty} قطعة):</span>
                      <span className="font-mono text-xl font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {customerHistoricalSnapshot.totalRefundAmount.toLocaleString('en-US')} ج
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      * تم قفل الحساب على السعر الصافي ({customerHistoricalSnapshot.lockedNetUnitPrice.toFixed(2)} ج) بدلاً من الأساسي ({customerHistoricalSnapshot.baseSell.toFixed(2)} ج) لضمان عدم رد مليم واحد زائد للعميل!
                    </p>
                  </div>
                </div>
              ) : (
                /* Empty / Locked State with identical fixed min-height to guarantee zero layout shift */
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mb-3 text-slate-400">
                    <Lock className="w-8 h-8" />
                  </div>
                  <h4 className="text-sm font-extrabold text-slate-800 mb-1">
                    بطاقة الخصم التاريخي المعتمد
                  </h4>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    اختر صنفاً أو اربط بفاتورة سابقة لاستخراج الخصم التاريخي فوراً وقفل حسابات الاسترجاع.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SECTION 2: SUPPLIER RETURN (خارج للشركة)                   */}
      {/* ========================================================= */}
      {returnDirection === 'supplier' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Form (7 cols / 60% on desktop) */}
          <div className="col-span-12 lg:col-span-7 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
                مرتجع بضاعة إلى الشركة / المورد
              </h3>
              <span className="text-[11px] font-bold text-slate-500">حقول قياسية بارتفاع 48px</span>
            </div>

            {/* Field 1: Purchase Invoice Selector */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                فاتورة التوريد الأصلية (اختياري لقفل شروط الشراء):
              </label>
              <SearchableInvoiceSelect
                invoices={supplierInvoiceOptions}
                allInvoices={allSupplierInvoiceOptions}
                selectedInvoiceId={selectedSupplierInvoiceId}
                direction="supplier"
                placeholder="ابحث برقم الفاتورة، اسم الشركة، أو باركود الصنف..."
                emptyLabel="— اختيار حر للصنف (سيتم استرجاع متوسط تكلفة الشراء) —"
                onSelectInvoice={invId => {
                  setSelectedSupplierInvoiceId(invId);
                  const inv = purchaseInvoices.find((i: PurchaseInvoice) => i.id === invId);
                  if (inv) {
                    const firstEligible = inv.items.find((it: PurchaseInvoiceItem) => Math.max(0, it.pieces - (it.returnedQuantity || 0)) > 0) || inv.items[0];
                    if (firstEligible) {
                      setSupplierProductId(firstEligible.productId);
                    }
                    setSupplierPartyName(inv.supplierName);
                    setSupplierReturnCartons(0);
                    setSupplierReturnLoosePieces(0);
                    setSupplierReturnQty(0);
                  } else {
                    setSupplierProductId('');
                  }
                }}
              />
            </div>

            {/* Field 2: Product Selector */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                الصنف المراد إرجاعه للشركة <span className="text-rose-500">*</span>
              </label>
              <SearchableProductSelect
                includeArchived
                products={supplierProducts}
                selectedProductId={supplierProductId}
                onSelectProduct={p => {
                  setSupplierProductId(p.id);
                  if (p.brand || p.supplierName) {
                    setSupplierPartyName(p.brand || p.supplierName || '');
                  }
                  setSupplierReturnCartons(0);
                  setSupplierReturnLoosePieces(0);
                  setSupplierReturnQty(0);
                }}
                placeholder="ابحث بالاسم أو الباركود عن الصنف المراد إرجاعه..."
                showStockInfo={true}
                showPriceInfo={true}
              />
            </div>

            {/* Field 3: Anti-CLS Fixed Geometry Unit & Quantity Box */}
            <div className="p-4 bg-slate-50/70 rounded-2xl border border-slate-200/90 space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-indigo-600" />
                  الكمية المرتجعة للشركة (تخطيط ثابت لمنع اهتزاز الشاشة)
                </span>
                <span className="text-[11px] text-slate-500 font-mono">
                  العبوة: {packSize} قطعة / كرتونة
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">كراتين</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={supplierReturnCartons || ''}
                    placeholder="0"
                    onChange={e => {
                      const cartons = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setSupplierReturnCartons(cartons);
                      setSupplierReturnQty(cartons * packSize + supplierReturnLoosePieces);
                    }}
                    className="w-full h-12 rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all tabular-nums text-center"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">قطع فرط</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={supplierReturnLoosePieces || ''}
                    placeholder="0"
                    onChange={e => {
                      const loose = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      setSupplierReturnLoosePieces(loose);
                      setSupplierReturnQty(supplierReturnCartons * packSize + loose);
                    }}
                    className="w-full h-12 rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all tabular-nums text-center"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-600">سعة الكرتونة</span>
                  <div className="w-full h-12 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center font-mono text-xs font-bold text-slate-700 tabular-nums">
                    {packSize} قطعة
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-indigo-700">إجمالي القطع</span>
                  <div className="w-full h-12 rounded-xl border border-indigo-200 bg-indigo-50/70 flex items-center justify-center font-mono text-sm font-black text-indigo-700 tabular-nums whitespace-nowrap">
                    {supplierReturnQty} قطعة
                  </div>
                </div>
              </div>
            </div>

            {/* Field 4: Supplier Name Input */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                الشركة / المورد
              </label>
              <input
                type="text"
                placeholder="اسم الشركة المستلمة"
                value={supplierPartyName}
                onChange={e => setSupplierPartyName(e.target.value)}
                readOnly={Boolean(selectedSupplierInvoiceId)}
                className={`w-full h-12 px-3.5 rounded-xl border text-xs sm:text-sm font-medium transition-all ${
                  selectedSupplierInvoiceId
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-slate-50/60 border-slate-200 text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15'
                }`}
              />
            </div>

            {/* Field 5: From Damaged Quarantine Toggle */}
            <label className="p-3.5 bg-amber-50/70 rounded-xl border border-amber-200 flex items-center gap-3 cursor-pointer text-xs text-slate-800 transition-colors hover:bg-amber-50">
              <input
                type="checkbox"
                checked={fromDamagedQuarantine}
                onChange={e => setFromDamagedQuarantine(e.target.checked)}
                className="w-4 h-4 accent-amber-600 rounded-md cursor-pointer"
              />
              <span className="font-bold">
                هذا المرتجع مسحوب من «رصيد التوالف» (يقوم النظام تلقائياً بإلغاء خسارة التالف لتعويض المورد لنا عنها!)
              </span>
            </label>

            {/* Field 6: Settlement Mode */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                تسوية رصيد المورد الناتج عن المرتجع:
              </label>
              <select
                value={supplierSettlementMode}
                onChange={event => setSupplierSettlementMode(event.target.value as 'credit' | 'cash')}
                className="w-full h-12 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all duration-200 cursor-pointer"
              >
                <option value="credit">خصمها من الفلوس علينا للمورد / تسجيل فلوس لينا</option>
                <option value="cash">استرداد الفائض نقداً من المورد</option>
              </select>
            </div>

            {/* Field 7: Reason */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">
                سبب الإرجاع للمورد
              </label>
              <input
                type="text"
                placeholder="بضاعة راكدة، استبدال أصناف، تعويض توالف..."
                value={supplierReturnReason}
                onChange={e => setSupplierReturnReason(e.target.value)}
                className="w-full h-12 px-3.5 bg-slate-50/60 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-hidden transition-all duration-200"
              />
            </div>
                  <InvoiceNotesField value={supplierNotes} onChange={setSupplierNotes} />

            {/* Action button */}
            <button
              type="button"
              onClick={handleSubmitSupplierReturn}
              disabled={isSubmitting || !supplierProductId || supplierReturnQty <= 0 || Boolean(selectedSupplierInvoiceId && supplierHistoricalSnapshot && supplierHistoricalSnapshot.maxReturnable <= 0)}
              className="w-full h-12 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60 disabled:pointer-events-none text-white font-bold text-sm sm:text-base rounded-xl shadow-md shadow-indigo-500/20 transition-all cursor-pointer flex items-center justify-center gap-2.5"
            >
              {isSubmitting ? (
                <>
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                  <span>جاري التأكيد والقيد...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>تأكيد خصم المرتجع من حساب الشركة</span>
                </>
              )}
            </button>

            {selectedSupplierInvoiceId && supplierHistoricalSnapshot?.maxReturnable === 0 && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-bold text-rose-700 animate-in fade-in">
                تم إرجاع كامل كمية هذا الصنف من فاتورة التوريد مسبقاً
              </p>
            )}
          </div>

          {/* Supplier Historical Cost Card (5 cols / 40%, sticky top-6, fixed min-h-[340px]) */}
          <div className="col-span-12 lg:col-span-5 sticky top-6 space-y-4">
            <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden min-h-[340px] flex flex-col justify-between transition-all duration-200 ease-in-out">
              {supplierHistoricalSnapshot ? (
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-indigo-600" />
                      <span className="font-extrabold text-sm text-slate-900">كشف شروط المورد الأصلية</span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full text-[11px] font-bold whitespace-nowrap">
                      خصم المورد مستبعد
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs text-slate-600">
                    <div className="flex justify-between items-center py-1 border-b border-slate-50">
                      <span>الصنف:</span>
                      <span className="font-extrabold text-slate-900 truncate max-w-[200px]" title={supplierHistoricalSnapshot.product.name}>
                        {supplierHistoricalSnapshot.product.name}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50">
                      <span>سعر الشراء الأساسي للمورد:</span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {supplierHistoricalSnapshot.baseBuy.toFixed(2)} ج
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-slate-50 text-indigo-700">
                      <span>خصم المورد الأصلي المستبعد:</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        {supplierHistoricalSnapshot.discountPercent.toFixed(1)}% (-{supplierHistoricalSnapshot.unitSupplierDiscount.toFixed(2)} ج)
                      </span>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                      <span className="font-extrabold text-slate-900">صافي تكلفة القطعة المعتمد للمرتجع:</span>
                      <span className="font-mono font-black text-indigo-700 tabular-nums whitespace-nowrap">
                        {supplierHistoricalSnapshot.lockedNetUnitCost.toFixed(2)} ج
                      </span>
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 mt-4">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-600 font-semibold">المبلغ المخصوم من الفلوس علينا للشركة:</span>
                      <span className="font-mono text-xl font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                        {supplierHistoricalSnapshot.totalSupplierCredit.toLocaleString('en-US')} ج
                      </span>
                    </div>
                    {fromDamagedQuarantine && (
                      <p className="text-[11px] text-amber-700 font-bold leading-relaxed">
                        تم إلغاء خسارة التالف بقيمة {supplierHistoricalSnapshot.reversedDamagedLossAmount.toLocaleString('en-US')} ج لتعويض الشركة لنا عنها!
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mb-3 text-slate-400">
                    <Lock className="w-8 h-8" />
                  </div>
                  <h4 className="text-sm font-extrabold text-slate-800 mb-1">
                    كشف شروط المورد والتكلفة
                  </h4>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    اختر صنفاً أو حدد فاتورة توريد سابقة لعرض التكلفة الصافية المعتمدة للمرتجع.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Returns History Table (Section 5: Data Tables & Mobile Adaptation) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs p-5 sm:p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
          <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-slate-500" />
            سجل المرتجعات الذكية المحفوظة
          </h3>
          <span className="text-xs font-semibold text-slate-500">
            إجمالي العمليات: {returns.length}
          </span>
        </div>

        {returns.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-8">لا توجد عمليات مرتجعات مسجلة حتى الآن</p>
        ) : (
          <>
            {/* Desktop / Tablet Table View (Sticky header, min-height 52px per row, tabular numbers) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-start text-xs min-w-[750px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 backdrop-blur sticky top-0 z-10 text-slate-600 font-bold">
                    <th className="py-3 px-4">رقم المرتجع</th>
                    <th className="py-3 px-4">النوع</th>
                    <th className="py-3 px-4">الجهة / الطرف</th>
                    <th className="py-3 px-4">الصنف</th>
                    <th className="py-3 px-4 text-center">الكمية</th>
                    <th className="py-3 px-4">السعر الصافي المقفول</th>
                    <th className="py-3 px-4 font-bold text-slate-900">إجمالي المبلغ</th>
                    <th className="py-3 px-4 text-center">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {returns.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors h-[52px]">
                      <td className="py-3.5 px-4 font-mono font-bold text-indigo-600 whitespace-nowrap"><button type="button" className="min-h-11 underline" onClick={()=>setViewReturn(r)}>{r.id} · عرض / طباعة</button></td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {r.direction === 'customer' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap bg-emerald-100 text-emerald-800 border border-emerald-200">
                            مرتجع عميل (وارد)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap bg-indigo-100 text-indigo-800 border border-indigo-200">
                            مرتجع لمورد (صادر)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">{r.party}</td>
                      <td className="py-3.5 px-4 text-slate-900 font-bold truncate max-w-[200px]" title={r.productName}>
                        {r.productName}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 text-center tabular-nums whitespace-nowrap">
                        {r.quantity} قطعة
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {(r.netRefundUnitRate || 0).toFixed(2)} ج
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {(r.totalRefundAmount || 0).toLocaleString('en-US')} ج
                      </td>
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {r.disposition === 'damaged' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap bg-rose-100 text-rose-800 border border-rose-200">
                            تالف
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap bg-emerald-100 text-emerald-800 border border-emerald-200">
                            سليم
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Data Cards (< 768px) */}
            <div className="md:hidden space-y-3">
              {returns.map(r => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                >
                  {/* Card Header: Return ID + Status Badge */}
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                    <button type="button" className="min-h-11 font-mono font-bold text-xs text-indigo-600 underline" onClick={()=>setViewReturn(r)}>{r.id} · عرض / طباعة</button>
                    <div className="flex items-center gap-1.5">
                      {r.direction === 'customer' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          وارد من عميل
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                          صادر لشركة
                        </span>
                      )}
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        r.disposition === 'damaged' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {r.disposition === 'damaged' ? 'تالف' : 'سليم'}
                      </span>
                    </div>
                  </div>

                  {/* Card Body: Item + Party + Quantity */}
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-slate-900 truncate" title={r.productName}>
                      {r.productName}
                    </div>
                    <div className="flex items-center justify-between text-slate-500 text-[11px]">
                      <span>الطرف: {r.party}</span>
                      <span className="font-mono font-bold text-slate-700">{r.quantity} قطعة</span>
                    </div>
                  </div>

                  {/* Card Footer: Net Locked Price + Total Amount */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs">
                    <span className="text-slate-500 font-medium">
                      سعر الوحدة: <strong className="font-mono text-slate-700">{(r.netRefundUnitRate || 0).toFixed(2)} ج</strong>
                    </span>
                    <span className="font-mono font-black text-sm text-slate-900 tabular-nums whitespace-nowrap">
                      {(r.totalRefundAmount || 0).toLocaleString('en-US')} ج
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {viewReturn && <InvoiceViewModal invoice={{type:viewReturn.direction==='customer'?'customer_return':'supplier_return',data:viewReturn}} onClose={()=>setViewReturn(null)} />}
    </PageContainer>
  );
};
