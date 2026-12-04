import { useScannerWorkflow } from '../utils/useScannerWorkflow';
import { beginNewScannedProduct } from '../utils/barcodeWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DiscountInput } from '../components/common/DiscountInput';
import {
  ShoppingCart,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Info,
  Printer,
  Receipt,
  Camera,
  Clock,
  Zap,
  Download,
  FileText,
  PackagePlus,
} from 'lucide-react';
import {
  calculateSaleLineItemWithGuardrail,
  calculateShelfLifeStatus,
  findBestFEFOBatch,
  toTotalPieces,
  toCartonsAndPieces,
  roundMoney,
  SaleLineCalculationInput,
} from '../utils/financialEngine';
import { ProductBatch, Product } from '../types/inventory';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { QuickProductModal } from '../components/common/QuickProductModal';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { exportInvoicePdf, printInvoicePdf, PrintProfileName } from '../utils/pdfExport';

interface SaleRow {
  id: string;
  productId: string;
  productName: string;
  piecesPerCarton: number;
  cartonsCount: number;
  loosePiecesCount: number;
  totalPieces: number;
  baseSellPrice: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  baseBuyPrice: number;
  unitCostWAC: number;
  availableStock: number;
  // Batch & FEFO properties
  selectedBatchId?: string;
  selectedBatchNumber?: string;
  batchExpiryDate?: string;
  isFefoAutoSelected?: boolean;
}

// Safe Web Audio Beep Chime
const playScanChime = () => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Audio context may be restricted before user gesture
  }
};

export const QuickSellPage: React.FC = () => {
  const { products, lookupBarcode, expiryAlertDays, companies, createStockOutInvoice, showToast, refreshData } = useInventory();
  const { navigate } = useRouter();

  // Invoice Metadata
  const [customerName, setCustomerName] = useState('عميل نقدي عام');
  const [customerPhone, setCustomerPhone] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('all');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLossConfirmOpen, setIsLossConfirmOpen] = useState(false);
  const [printedInvoice, setPrintedInvoice] = useState<any>(null);
  const [printProfile, setPrintProfile] = useState<PrintProfileName>('THERMAL_80');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleExportPdf = async () => {
    if (!printedInvoice || isExportingPdf) return;
    setIsExportingPdf(true);
    const docTitle = `فاتورة_صرف_${printedInvoice.invoiceNumber}_${printedInvoice.customerName || 'عميل'}`;
    try {
      await exportInvoicePdf(
        { type: 'stock_out', data: printedInvoice },
        { fileName: docTitle, profile: printProfile }
      );
      showToast('تم تصدير الفاتورة كملف PDF بنجاح');
    } catch (err) {
      console.error('QuickSell PDF export failed:', err);
      showToast('تعذر إنشاء ملف PDF. أعد المحاولة أو استخدم زر الطباعة.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintInvoice = () => {
    if (!printedInvoice) return;
    printInvoicePdf(
      { type: 'stock_out', data: printedInvoice },
      { profile: printProfile }
    );
  };

  // Fast Barcode Input & Scanner modal
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  // Cashier Payment & Change Calculator
  const [cashTendered, setCashTendered] = useState<number | ''>('');

  // Expiration Radar Drawer Toggle
  const [showExpiryRadar, setShowExpiryRadar] = useState(false);

  // Sales Grid Rows
  const [rows, setRows] = useState<SaleRow[]>([
    {
      id: 'srow-1',
      productId: '',
      productName: '',
      piecesPerCarton: 1,
      cartonsCount: 0,
      loosePiecesCount: 0,
      totalPieces: 0,
      baseSellPrice: 0,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 0,
      baseBuyPrice: 0,
      unitCostWAC: 0,
      availableStock: 0,
    },
  ]);
  const [pendingFocusRowId, setPendingFocusRowId] = useState<string | null>(null);

  // General Invoice Discount
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('FIXED');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);

  // Filtered products list for company pills
  const availableProducts = useMemo(() => {
    let list = products.filter(p => p.quantity > 0 || rows.some(row=>row.productId===p.id));
    if (selectedCompanyFilter !== 'all') {
      list = list.filter(
        p =>
          rows.some(row=>row.productId===p.id) || p.supplierId === selectedCompanyFilter ||
          p.brand?.trim().toLowerCase() === selectedCompanyFilter.trim().toLowerCase() ||
          p.supplierName?.trim().toLowerCase() === selectedCompanyFilter.trim().toLowerCase()
      );
    }
    return list;
  }, [products, selectedCompanyFilter, rows]);

  // Expiration Radar Analysis (Items with batches expiring soon or already expired)
  const expiringProducts = useMemo(() => {
    const list: Array<{
      product: (typeof products)[0];
      batch?: ProductBatch;
      shelfLife: ReturnType<typeof calculateShelfLifeStatus>;
    }> = [];

    products.forEach(p => {
      if (p.quantity <= 0) return;
      if (p.batches && p.batches.length > 0) {
        p.batches.forEach(b => {
          if (b.remainingQuantity > 0 && b.expiryDate) {
            const status = calculateShelfLifeStatus(b.expiryDate,expiryAlertDays);
            if (status.status==='expired' || status.status==='critical') {
              list.push({ product: p, batch: b, shelfLife: status });
            }
          }
        });
      } else if (p.expiryDate) {
        const status = calculateShelfLifeStatus(p.expiryDate,expiryAlertDays);
        if (status.status==='expired' || status.status==='critical') {
          list.push({ product: p, shelfLife: status });
        }
      }
    });

    // Sort by most urgent first
    return list.sort((a, b) => a.shelfLife.daysRemaining - b.shelfLife.daysRemaining);
  }, [products,expiryAlertDays]);

  // Helper to update a row
  const updateRow = (id: string, updates: Partial<SaleRow>) => {
    setRows(prev =>
      prev.map(row => {
        if (row.id !== id) return row;
        const updated = { ...row, ...updates };

        const pack = Math.max(1, updated.piecesPerCarton || 1);
        if ('totalPieces' in updates && updates.totalPieces !== undefined) {
          const unpacked = toCartonsAndPieces(updated.totalPieces, pack);
          updated.cartonsCount = unpacked.cartons;
          updated.loosePiecesCount = unpacked.loosePieces;
        } else if ('cartonsCount' in updates || 'loosePiecesCount' in updates || 'piecesPerCarton' in updates) {
          updated.totalPieces = toTotalPieces(updated.cartonsCount, updated.loosePiecesCount, pack);
        }

        return updated;
      })
    );
  };

  // Add Row
  const addRow = () => {
    const newRow: SaleRow = {
      id: `srow-${Date.now()}-${crypto.randomUUID()}`,
      productId: '',
      productName: '',
      piecesPerCarton: 1,
      cartonsCount: 0,
      loosePiecesCount: 0,
      totalPieces: 0,
      baseSellPrice: 0,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 0,
      baseBuyPrice: 0,
      unitCostWAC: 0,
      availableStock: 0,
    };
    setRows(prev => [...prev, newRow]);
    setPendingFocusRowId(newRow.id);
  };

  // After adding a line: smooth-scroll the new row into view and focus its product search.
  useEffect(() => {
    if (!pendingFocusRowId) return;
    const timer = window.setTimeout(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-sale-row="${pendingFocusRowId}"]`)
      );
      const target = candidates.find(el => el.offsetParent !== null) ?? candidates[0];
      if (target) {
        target.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'center',
        });
        const input = target.querySelector<HTMLInputElement>('input[role="combobox"]');
        input?.focus({ preventScroll: true });
      }
      setPendingFocusRowId(null);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [pendingFocusRowId, rows.length]);

  // Remove Row
  const removeRow = (id: string) => {
    if (rows.length <= 1) {
      setRows([
        {
          id: `srow-${Date.now()}`,
          productId: '',
          productName: '',
          piecesPerCarton: 1,
          cartonsCount: 0,
          loosePiecesCount: 0,
          totalPieces: 0,
          baseSellPrice: 0,
          lineDiscountType: 'FIXED',
          lineDiscountValue: 0,
          baseBuyPrice: 0,
          unitCostWAC: 0,
          availableStock: 0,
        },
      ]);
      return;
    }
    setRows(prev => prev.filter(r => r.id !== id));
  };

  // Handle product selection with FEFO automated batch allocation
  const handleSelectProduct = (rowId: string, productIdOrProduct: string | Product, preferredBatchId?: string) => {
    let prod: Product | undefined;
    if (typeof productIdOrProduct === 'object' && productIdOrProduct !== null) {
      prod = productIdOrProduct;
    } else {
      prod = (products ?? []).find(p => p.id === productIdOrProduct);
    }
    if (!prod) return;

    const batches = Array.isArray(prod.batches) ? prod.batches : [];
    // FEFO: Find batch with earliest expiration date
    const bestFefoBatch = findBestFEFOBatch(batches);
    const chosenBatch = preferredBatchId && batches.length > 0
      ? batches.find(b => b.id === preferredBatchId || b.batchNumber === preferredBatchId) || bestFefoBatch
      : bestFefoBatch;

    const effectiveUnitCost = prod.costPrice || 0;

    const effectiveSellPrice = prod.salePrice ?? 0;

    updateRow(rowId, {
      productId: prod.id,
      productName: prod.name,
      piecesPerCarton: prod.piecesPerCarton || 1,
      baseSellPrice: effectiveSellPrice,
      baseBuyPrice: prod.costPrice || 0,
      unitCostWAC: effectiveUnitCost,
      availableStock: prod.quantity,
      selectedBatchId: chosenBatch?.id,
      selectedBatchNumber: chosenBatch?.batchNumber || prod.batchNumber,
      batchExpiryDate: chosenBatch?.expiryDate || prod.expiryDate,
      isFefoAutoSelected: !!chosenBatch,
    });
  };

  // Fast Barcode Direct Scan Handler
  const handleBarcodeScan = async (code: string, rowId?: string) => {
    const query = code.trim();
    if (!query) return;

    const result=await lookupBarcode(query);if(result.error){showToast(result.message || 'تعذر البحث','error');return;}
    const matched=result.product;

    if (!matched) {
      beginNewScannedProduct(query,navigate);
      return;
    }

    if (matched.quantity <= 0) {
      showToast(`الصنف «${matched.name}» رصيده في المستودع صفر!`, 'info');
      return;
    }

    // Check if product is already in the cart
    const existingRow = (rows ?? []).find(r => r.productId === matched.id);
    if (existingRow) {
      // Increment quantity by 1 piece
      if (existingRow.totalPieces + 1 > existingRow.availableStock) {
        showToast(`لا يمكن زيادة الكمية للصنف «${matched.name}»، الرصيد المتاح ${existingRow.availableStock} فقط`, 'info');
      } else {
        updateRow(existingRow.id, { totalPieces: existingRow.totalPieces + 1 });
        playScanChime();
        showToast(`تمت زيادة كمية «${matched.name}» إلى ${existingRow.totalPieces + 1} قطعة`);
      }
    } else {
      // Find an empty row or append new row
      const emptyRow = rows.find(r => r.id === rowId && !r.productId) ?? rows.find(r => !r.productId);
      const targetRowId = emptyRow?.id ?? `srow-${Date.now()}`;

      if (!emptyRow) {
        // Add row then select
        setRows(prev => [
          ...prev,
          {
            id: targetRowId,
            productId: '',
            productName: '',
            piecesPerCarton: matched.piecesPerCarton || 1,
            cartonsCount: 0,
            loosePiecesCount: 0,
            totalPieces: 0,
            baseSellPrice: 0,
            lineDiscountType: 'FIXED',
            lineDiscountValue: 0,
            baseBuyPrice: 0,
            unitCostWAC: 0,
            availableStock: 0,
          },
        ]);
      }

      setTimeout(() => {
        handleSelectProduct(targetRowId, matched, result.parsed?.gs1Data?.batchNumber);
        playScanChime();
        showToast(`تمت إضافة «${matched.name}» إلى الفاتورة حسب الأقرب انتهاءً`);
      }, 50);
    }
  };

  useScannerWorkflow({rows,customerName,customerPhone,invoiceDate,invoiceNotes,paymentStatus,invoiceDiscountType,invoiceDiscountValue,selectedCompanyFilter},draft=>{setRows(draft.rows);setSelectedCompanyFilter(draft.selectedCompanyFilter);setCustomerName(draft.customerName);setCustomerPhone(draft.customerPhone);setInvoiceDate(draft.invoiceDate);setInvoiceNotes(draft.invoiceNotes);setPaymentStatus(draft.paymentStatus);setInvoiceDiscountType(draft.invoiceDiscountType);setInvoiceDiscountValue(draft.invoiceDiscountValue);},products,product=>{
    const empty=(rows ?? []).find(row=>!row.productId);const id=empty?.id || `srow-${Date.now()}`;
    if(!empty)setRows(prev=>[...prev,{...prev[0],id,productId:'',productName:'',lineDiscountType:'FIXED',lineDiscountValue:0}]);
    window.setTimeout(()=>handleSelectProduct(id,product),0);
  });

  // Add Item From Expiry Radar
  const handleAddExpiringItem = (prod: (typeof products)[0], batch?: ProductBatch) => {
    const existingRow = (rows ?? []).find(r => r.productId === prod.id && (!batch || r.selectedBatchId === batch.id));
    if (existingRow) {
      updateRow(existingRow.id, { totalPieces: existingRow.totalPieces + 1 });
    } else {
      const emptyRowIndex = rows.findIndex(r => !r.productId);
      const targetRowId = emptyRowIndex !== -1 ? rows[emptyRowIndex].id : `srow-${Date.now()}`;
      if (emptyRowIndex === -1) {
        setRows(prev => [
          ...prev,
          {
            id: targetRowId,
            productId: '',
            productName: '',
            piecesPerCarton: prod.piecesPerCarton || 1,
            cartonsCount: 0,
            loosePiecesCount: 0,
            totalPieces: 0,
            baseSellPrice: 0,
            lineDiscountType: 'FIXED',
            lineDiscountValue: 0,
            baseBuyPrice: 0,
            unitCostWAC: 0,
            availableStock: 0,
          },
        ]);
      }
      setTimeout(() => {
        handleSelectProduct(targetRowId, prod.id, batch?.id);
        showToast(`تم إدراج «${prod.name}» (دفعة ${batch?.batchNumber || 'قريبة الصلاحية'}) في البيع`);
      }, 50);
    }
  };

  const handleProductCreated = (newProd: Product) => {
    setIsQuickProductModalOpen(false);
    const emptyRow = (rows ?? []).find(r => !r.productId);
    const targetId = emptyRow ? emptyRow.id : `srow-${Date.now()}`;
    if (!emptyRow) {
      setRows(prev => [
        ...prev,
        {
          id: targetId,
          productId: '',
          productName: '',
          piecesPerCarton: newProd.piecesPerCarton || 1,
          cartonsCount: 0,
          loosePiecesCount: 0,
          totalPieces: 0,
          baseSellPrice: newProd.salePrice ?? 0,
          lineDiscountType: 'FIXED',
          lineDiscountValue: 0,
          baseBuyPrice: newProd.costPrice || 0,
          unitCostWAC: newProd.costPrice || 0,
          availableStock: newProd.quantity,
        },
      ]);
    }
    setTimeout(() => {
      handleSelectProduct(targetId, newProd);
      playScanChime();
      showToast(`تمت إضافة «${newProd.name}» إلى الفاتورة`);
    }, 40);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSaveSale();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rows, customerName, invoiceDate, paymentStatus, cashTendered]);

  // Live Calculations with Anti-Loss Guardrail Engine
  const calculatedRows = useMemo(() => {
    return rows.map(r => {
      const calcInput: SaleLineCalculationInput = {
        productId: r.productId,
        productName: r.productName,
        totalPieces: r.totalPieces,
        piecesPerCarton: r.piecesPerCarton,
        cartonsCount: r.cartonsCount,
        loosePiecesCount: r.loosePiecesCount,
        baseSellPrice: r.baseSellPrice,
        lineDiscountType: r.lineDiscountType,
        lineDiscountValue: r.lineDiscountValue,
        baseBuyPrice: r.baseBuyPrice,
        unitCostWAC: r.unitCostWAC,
      };
      return calculateSaleLineItemWithGuardrail(calcInput);
    });
  }, [rows]);

  // Invoice Summary Totals & Profit Ledger
  const invoiceSummary = useMemo(() => {
    const grossTotal = roundMoney(calculatedRows.reduce((sum, r) => sum + r.grossLineTotal, 0));
    const totalLineDiscounts = roundMoney(calculatedRows.reduce((sum, r) => sum + r.lineDiscountAmount, 0));
    const subTotal = Math.max(0, roundMoney(grossTotal - totalLineDiscounts));

    let generalDiscountAmount = 0;
    if (invoiceDiscountType === 'PERCENT') {
      generalDiscountAmount = roundMoney(subTotal * (invoiceDiscountValue / 100));
    } else {
      generalDiscountAmount = roundMoney(Math.min(subTotal, invoiceDiscountValue));
    }

    const finalNetTotal = Math.max(0, roundMoney(subTotal - generalDiscountAmount));
    const totalNetProfit = roundMoney(calculatedRows.reduce((sum, r) => sum + r.lineProfit, 0) - generalDiscountAmount);
    const overallMargin = finalNetTotal > 0 ? roundMoney((totalNetProfit / finalNetTotal) * 100) : 0;
    const hasLossRow = calculatedRows.some(r => r.guardrailStatus === 'loss');

    // Change Calculation
    const tenderedVal = typeof cashTendered === 'number' ? cashTendered : 0;
    const changeDue = tenderedVal > 0 ? roundMoney(tenderedVal - finalNetTotal) : 0;

    return {
      grossTotal,
      totalLineDiscounts,
      subTotal,
      generalDiscountAmount,
      finalNetTotal,
      totalNetProfit,
      overallMargin,
      hasLossRow,
      changeDue,
    };
  }, [calculatedRows, invoiceDiscountType, invoiceDiscountValue, cashTendered]);

  // Submit Sale Invoice
  const handleSaveSale = async (lossAccepted = false) => {
    if (isSubmitting) return;
    const missingQuantity = rows.find(row => row.productId && row.totalPieces <= 0);
    if (missingQuantity) {
      showToast(`أدخل كمية للصنف «${missingQuantity.productName}» قبل حفظ الفاتورة.`, 'error');
      return;
    }
    const validRows = rows.filter(r => r.productId && r.totalPieces > 0);
    if (validRows.length === 0) {
      showToast('يرجى اختيار صنف واحد على الأقل محدد الكمية', 'error');
      return;
    }

    // Check if any quantity exceeds stock
    for (const r of validRows) {
      if (r.totalPieces > r.availableStock) {
        showToast(
          `الكمية المطلوبة للصنف «${r.productName}» (${r.totalPieces} قطعة) تتجاوز الرصيد المتاح (${r.availableStock} قطعة)!`,
          'error'
        );
        return;
      }
    }

    // Loss confirmation guardrail
    if (invoiceSummary.hasLossRow && !lossAccepted) {
      setIsLossConfirmOpen(true);
      return;
    }
    setIsLossConfirmOpen(false);

    // Partial payment validation on submit
    if (paymentStatus === 'partial') {
      const paid = typeof cashTendered === 'number' ? cashTendered : 0;
      if (paid <= 0) {
        showToast('يرجى إدخال المبلغ المدفوع للسداد الجزئي (أكبر من صفر)', 'error');
        return;
      }
      if (paid >= invoiceSummary.finalNetTotal) {
        showToast('المبلغ المدفوع يجب أن يكون أقل من إجمالي الفاتورة، أو اختر «نقدي بالكامل»', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const effectivePaid =
        paymentStatus === 'paid'
          ? invoiceSummary.finalNetTotal
          : paymentStatus === 'credit'
          ? 0
          : (typeof cashTendered === 'number' ? cashTendered : 0);

      const payload = {
        customerName: customerName.trim() || 'عميل نقدي عام',
        customerPhone: customerPhone.trim() || undefined,
        date: invoiceDate,
        notes: invoiceNotes.trim() || undefined,
        paymentStatus,
        paidAmount: effectivePaid,
        amountPaid: effectivePaid,
        initialPaidAmount: effectivePaid,
        remainingAmount: Math.max(0, invoiceSummary.finalNetTotal - effectivePaid),
        invoiceDiscountType: invoiceDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
        invoiceDiscountValue,
        items: validRows.map(r => ({
          productId: r.productId,
          pieces: r.totalPieces,
          cartons: r.cartonsCount,
          piecesPerCarton: r.piecesPerCarton,
          originalUnitPrice: r.baseSellPrice,
          unitPrice: r.baseSellPrice,
          discountType: r.lineDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
          discountValue: r.lineDiscountValue,
          batchNumber: r.selectedBatchNumber,
          notes: r.selectedBatchNumber ? `تشغيلة: ${r.selectedBatchNumber}` : undefined,
        })),
      };

      const res = await createStockOutInvoice(payload);
      if (res.success && res.invoice) {
        showToast('تم حفظ وطباعة فاتورة الصرف بنجاح وتحديث أرصدة وتشغيلات المخزن', 'success');
        setPrintedInvoice(res.invoice);
        // Reset rows
        setRows([
          {
            id: 'srow-1',
            productId: '',
            productName: '',
            piecesPerCarton: 1,
            cartonsCount: 0,
            loosePiecesCount: 0,
            totalPieces: 0,
            baseSellPrice: 0,
            lineDiscountType: 'FIXED',
            lineDiscountValue: 0,
            baseBuyPrice: 0,
            unitCostWAC: 0,
            availableStock: 0,
          },
        ]);
        setCustomerName('عميل نقدي عام');
        setInvoiceDiscountType('FIXED');
        setInvoiceDiscountValue(0);
        setCashTendered('');
        await refreshData();
      } else {
        showToast(res.error || 'فشل حفظ الفاتورة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ في حفظ الفاتورة', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PageContainer>
      {/* Top Header Card */}
      <PageHeader
        title="نقطة البيع (صرف بضاعة)"
        actions={
          expiringProducts.length > 0 ? (
            <Button
              variant="secondary"
              type="button"
              onClick={() => setShowExpiryRadar(prev => !prev)}
            >
              <Clock className="w-4 h-4 text-warning-text" />
              <span>رادار الصلاحية ({expiringProducts.length})</span>
            </Button>
          ) : undefined
        }
      />

      {/* 1. One-Line Smart Customer Header Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 text-xs">
          <div className="flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label="اسم العميل"
              value={customerName}
              onChange={e => setCustomerName(e.target.value)}
              placeholder="اسم العميل (افتراضياً: عميل نقدي عام)..."
              className="w-full h-9 px-3 bg-slate-50 focus:bg-white rounded-lg border border-slate-200 text-xs font-bold text-slate-900 focus:border-indigo-600 focus:outline-hidden transition-all"
            />
          </div>

          <div className="w-full sm:w-44">
            <input
              type="tel"
              aria-label="رقم الهاتف"
              value={customerPhone}
              onChange={e => setCustomerPhone(e.target.value)}
              placeholder="الهاتف (اختياري)..."
              className="w-full h-9 px-3 bg-slate-50 focus:bg-white rounded-lg border border-slate-200 text-xs font-mono font-medium text-slate-900 focus:border-indigo-600 focus:outline-hidden transition-all"
            />
          </div>

          <div className="w-full sm:w-36">
            <input
              type="date"
              aria-label="تاريخ الفاتورة"
              value={invoiceDate}
              onChange={e => setInvoiceDate(e.target.value)}
              className="w-full h-9 px-2.5 bg-slate-50 focus:bg-white rounded-lg border border-slate-200 text-xs font-mono font-medium text-slate-900 focus:border-indigo-600 focus:outline-hidden transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowNotes(prev => !prev)}
            className={`h-9 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
              showNotes || invoiceNotes
                ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{invoiceNotes ? 'ملاحظة مسجلة' : '+ ملاحظة'}</span>
          </button>
        </div>

        {showNotes && (
          <div className="pt-2 border-t border-slate-100 animate-in fade-in">
            <input
              type="text"
              value={invoiceNotes}
              onChange={e => setInvoiceNotes(e.target.value)}
              placeholder="أدخل ملاحظات الفاتورة هنا..."
              className="w-full h-8 px-3 bg-slate-50 focus:bg-white rounded-lg border border-slate-200 text-xs text-slate-800 focus:border-indigo-600 focus:outline-hidden"
            />
          </div>
        )}
      </div>

      {/* Expiry Radar Drawer / Alert Banner */}
      {showExpiryRadar && expiringProducts.length > 0 && (
        <div className="bg-warning-bg/60 border border-warning/30 rounded-2xl p-4 shadow-xs animate-in fade-in">
          <div className="flex items-center justify-between pb-3 border-b border-warning/20 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-warning-text" />
              <span className="font-bold text-xs text-text-heading">
                أصناف قريبة من نهاية الصلاحية — اقترح بيعها وصرفها فوراً للحد من الهالك:
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowExpiryRadar(false)}
              className="text-xs font-bold text-text-muted hover:text-text-heading cursor-pointer"
            >
              إخفاء الرادار ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-48 overflow-y-auto">
            {expiringProducts.map(({ product, batch, shelfLife }, i) => (
              <div
                key={`${product.id}-${batch?.id || i}`}
                className="bg-white p-3 rounded-xl border border-border-default flex items-center justify-between gap-2 shadow-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-xs text-text-heading block truncate">{product.name}</span>
                  <div className="flex items-center gap-2 text-[10px] text-text-muted font-mono mt-0.5">
                    <span>رصيد: {batch?.remainingQuantity ?? product.quantity} ق</span>
                    <span>·</span>
                    <span className={shelfLife.textClass}>{shelfLife.label}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddExpiringItem(product, batch)}
                  className="px-2.5 py-1.5 bg-warning hover:bg-warning-text text-white rounded-lg text-[11px] font-bold shrink-0 transition-colors cursor-pointer"
                >
                  + بيع الآن
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sales Items Grid with High-Density Layout & FEFO Batch Controls */}
      <div className="bg-white rounded-2xl border border-border-default shadow-xs overflow-hidden">
        <div className="p-3.5 bg-surface-muted border-b border-border-default flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-info inline-block" />
            <span className="font-bold text-xs text-text-heading">
              قائمة أصناف الصرف (حساب الهامش الربحي والتكلفة الصافية لحظياً)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsQuickProductModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              صنف جديد
            </button>
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              مسح باركود بالكاميرا
            </button>
          </div>
        </div>

        <div className="@container p-3 space-y-3 pb-8 sm:p-4">
          {rows.map((row, idx) => {
            const calc = calculatedRows[idx];
            const selectedProd = (products ?? []).find(p => p.id === row.productId);
            const shelfLife = calculateShelfLifeStatus(row.batchExpiryDate || selectedProd?.expiryDate,expiryAlertDays);

            return (
              <div
                key={row.id}
                data-sale-row={row.id}
                className={`p-3.5 bg-white rounded-2xl border transition-all shadow-xs space-y-3 ${
                  calc.guardrailStatus === 'loss'
                    ? 'border-danger/50 bg-danger-bg/30'
                    : calc.guardrailStatus === 'supplier_discount_dependent'
                    ? 'border-warning/50 bg-warning-bg/30'
                    : 'border-border-default'
                }`}
              >
                {/* Card Header: Item Number, Profit Pill, Delete Button */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border-default/60">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-info/10 text-info text-xs font-bold font-mono flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="text-xs font-bold text-text-heading wrap-anywhere">
                      {selectedProd ? selectedProd.name : `سطر صنف #${idx + 1}`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {calc.guardrailStatus === 'profitable' && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        +{calc.profitMarginPercent.toFixed(0)}% ربح
                      </span>
                    )}
                    {calc.guardrailStatus === 'supplier_discount_dependent' && (
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                        +{calc.profitMarginPercent.toFixed(0)}% ربح
                      </span>
                    )}
                    {calc.guardrailStatus === 'loss' && (
                      <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-300 px-2 py-0.5 rounded-full animate-pulse">
                        أقل من التكلفة!
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      className="p-2 text-text-muted hover:text-danger-text hover:bg-rose-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center transition-colors cursor-pointer"
                      title="حذف السطر"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 @3xl:grid-cols-2 @3xl:items-start">
                  {/* Product Search & Selection */}
                  <div className="min-w-0 space-y-2">
                    <SearchableProductSelect
                      products={availableProducts}
                      selectedProductId={row.productId}
                      onSelectProduct={p => handleSelectProduct(row.id, p)}
                      placeholder="ابحث بالاسم، الباركود، أو اختر الصنف..."
                      showStockInfo={true}
                      showPriceInfo={true}
                      quickCreateOnEnter={true}
                      autoFocus={pendingFocusRowId === row.id}
                    />

                    <input
                      type="text"
                      aria-label="باركود الصنف"
                      placeholder="اكتب أو امسح الباركود..."
                      className="w-full min-w-0 rounded-xl border border-border-default bg-surface-muted px-3 py-2 text-xs"
                      onKeyDown={event => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        const input = event.currentTarget;
                        void handleBarcodeScan(input.value, row.id);
                        input.value = '';
                      }}
                    />

                    {/* Stock, Buy Price & WAC Snapshot */}
                    {selectedProd && (
                      <div className="mt-2 p-2 bg-surface-muted rounded-xl text-[11px] space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-text-muted">
                          <span>المتاح: <strong className="text-text-heading">{selectedProd.quantity} ق</strong></span>
                          <span>شراء: <strong className="text-text-heading">{(row.baseBuyPrice || selectedProd.costPrice).toFixed(2)} ج</strong></span>
                          <span>متوسط التكلفة: <strong className="text-info">{row.unitCostWAC.toFixed(2)} ج</strong></span>
                        </div>

                        {/* FEFO Batch Dropdown */}
                        {selectedProd.batches && selectedProd.batches.length > 0 && (
                          <div className="pt-1.5 border-t border-border-default flex items-center justify-between flex-wrap gap-1">
                            <span className="text-text-muted font-bold text-[10px]">التشغيلة:</span>
                            <select
                              value={row.selectedBatchId || ''}
                              onChange={e => handleSelectProduct(row.id, selectedProd.id, e.target.value)}
                              className="flex-1 min-w-0 max-w-full px-2 py-1 bg-white rounded-lg border border-border-default font-mono text-text-heading text-xs"
                            >
                              {selectedProd.batches
                                .filter(b => b.remainingQuantity > 0)
                                .map(b => (
                                  <option key={b.id} value={b.id}>
                                    {b.batchNumber} ({b.remainingQuantity} ق
                                    {b.expiryDate ? ` - ${b.expiryDate.slice(0, 7)}` : ''})
                                  </option>
                                ))}
                            </select>
                            {row.batchExpiryDate && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] ${shelfLife.badgeClass}`}>
                                {shelfLife.label}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 space-y-2">
                    {/* Quantity Steppers (Cartons & Loose Pieces) */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {/* Cartons Stepper */}
                      <div className="p-2 bg-surface-muted rounded-xl border border-border-default">
                        <span className="block text-[11px] font-bold text-text-muted text-center mb-1">
                          كرتونة
                        </span>
                        <div className="flex items-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.id, {
                                cartonsCount: Math.max(0, (row.cartonsCount || 0) - 1),
                              })
                            }
                            className="w-7 shrink-0 sm:w-10 h-10 bg-white hover:bg-slate-200 text-text-heading rounded-s-lg text-lg font-bold flex items-center justify-center border border-border-default cursor-pointer"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            placeholder="0"
                            value={row.cartonsCount || ''}
                            onChange={e => updateRow(row.id, { cartonsCount: Number(e.target.value) })}
                            className="w-full min-w-0 h-10 text-center bg-white border-y border-border-default font-mono text-text-heading text-sm font-bold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.id, {
                                cartonsCount: (row.cartonsCount || 0) + 1,
                              })
                            }
                            className="w-7 shrink-0 sm:w-10 h-10 bg-white hover:bg-slate-200 text-text-heading rounded-e-lg text-lg font-bold flex items-center justify-center border border-border-default cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Loose Pieces Stepper */}
                      <div className="p-2 bg-surface-muted rounded-xl border border-border-default">
                        <span className="block text-[11px] font-bold text-text-muted text-center mb-1">
                          قطع فردية
                        </span>
                        <div className="flex items-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.id, {
                                loosePiecesCount: Math.max(0, (row.loosePiecesCount || 0) - 1),
                              })
                            }
                            className="w-7 shrink-0 sm:w-10 h-10 bg-white hover:bg-slate-200 text-text-heading rounded-s-lg text-lg font-bold flex items-center justify-center border border-border-default cursor-pointer"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            placeholder="0"
                            value={row.loosePiecesCount || ''}
                            onChange={e => updateRow(row.id, { loosePiecesCount: Number(e.target.value) })}
                            className="w-full min-w-0 h-10 text-center bg-white border-y border-border-default font-mono text-text-heading text-sm font-bold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.id, {
                                loosePiecesCount: (row.loosePiecesCount || 0) + 1,
                              })
                            }
                            className="w-7 shrink-0 sm:w-10 h-10 bg-white hover:bg-slate-200 text-text-heading rounded-e-lg text-lg font-bold flex items-center justify-center border border-border-default cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="text-center font-mono text-xs font-bold text-info bg-info-bg py-1 rounded-lg">
                      إجمالي الكمية: {row.totalPieces} قطعة
                    </div>

                    {/* Price & Discount Inputs */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-text-muted mb-1">سعر البيع للقطعة</label>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={row.baseSellPrice || ''}
                          onChange={e => updateRow(row.id, { baseSellPrice: Number(e.target.value) })}
                          className="w-full h-11 px-2.5 bg-white rounded-xl border border-border-default font-mono font-bold text-text-heading text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-text-muted mb-1">الخصم</label>
                        <DiscountInput
                          value={row.lineDiscountValue || ''}
                          type={row.lineDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                          size="lg"
                          onChangeValue={raw =>
                            updateRow(row.id, { lineDiscountValue: Math.max(0, Number(raw) || 0) })
                          }
                          onToggleType={() =>
                            updateRow(row.id, {
                              lineDiscountType: row.lineDiscountType === 'PERCENT' ? 'FIXED' : 'PERCENT',
                            })
                          }
                          ariaLabel={`خصم ${row.productName}`}
                        />
                      </div>
                    </div>

                  </div>
                </div>

                {/* Row Financial Totals */}
                <div className="p-2.5 bg-surface-muted rounded-xl flex items-center justify-between text-xs font-bold border border-border-default">
                  <div>
                    <span className="text-text-muted block text-[10px]">صافي بيع القطعة:</span>
                    <span className="font-mono text-text-heading">{calc.finalNetUnitPrice.toFixed(2)} ج.م</span>
                  </div>
                  <div className="text-end">
                    <span className="text-text-muted block text-[10px]">إجمالي السطر:</span>
                    <span className="font-mono text-info text-sm">{calc.finalNetLineTotal.toLocaleString('en-US')} ج.م</span>
                  </div>
                </div>

                {/* Anti-Loss Guardrail Alert */}
                {calc.guardrailStatus === 'loss' && (
                  <div className="p-2.5 bg-danger-bg border border-danger/30 rounded-xl text-danger-text text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block">تحذير: أقل من التكلفة ({calc.lineProfit.toFixed(2)} ج.م)</strong>
                      <span className="text-[11px] text-danger-text/80">
                        سعر البيع ({calc.finalNetUnitPrice.toFixed(2)}) أقل من متوسط التكلفة ({calc.unitCostWAC.toFixed(2)})
                      </span>
                    </div>
                  </div>
                )}
                {calc.guardrailStatus === 'supplier_discount_dependent' && (
                  <div className="p-2.5 bg-warning-bg border border-warning/30 rounded-xl text-warning-text text-xs flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block">صافي الربح المتوقع (+{calc.lineProfit.toFixed(2)} ج)</strong>
                      <span className="text-[11px] text-warning-text/80">
                        هامش الربح الصافي: {calc.profitMarginPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="scroll-mb-40 p-3 pt-1 sm:p-4 sm:pt-1">
          <button
            type="button"
            onClick={addRow}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            <Plus aria-hidden="true" className="h-5 w-5" />
            <span>إضافة سطر صنف جديد</span>
          </button>
        </div>

      </div>

      {/* 4. Sticky Settlement Command Bar */}
      <div className="sticky bottom-0 lg:bottom-4 bg-white/95 backdrop-blur border-t lg:border border-slate-200 p-3 sm:p-4 rounded-b-xl lg:rounded-xl shadow-lg z-20">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-start justify-between gap-4">
          {/* Right: Quick Financial Breakdown */}
          <div className="min-w-0 space-y-2">
            <div className="flex items-center flex-wrap gap-3 sm:gap-5 text-xs font-medium">
              <div className="text-start">
                <span className="block text-[10px] text-slate-500">الإجمالي قبل الخصم</span>
                <span className="font-mono font-bold text-slate-800 tabular-nums text-sm">
                  {invoiceSummary.grossTotal.toLocaleString('en-US')} ج.م
                </span>
              </div>

              <div className="text-start">
                <span className="block text-[10px] text-slate-500">خصم إضافي</span>
                <div className="mt-0.5 w-32">
                  <DiscountInput
                    value={invoiceDiscountValue || ''}
                    type={invoiceDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                    fullWidth
                    onChangeValue={raw => setInvoiceDiscountValue(Math.max(0, Number(raw) || 0))}
                    onToggleType={() => setInvoiceDiscountType(prev => (prev === 'PERCENT' ? 'FIXED' : 'PERCENT'))}
                    ariaLabel="خصم إضافي على الفاتورة"
                  />
                </div>
              </div>

              <div className="text-start">
                <span className="block text-[10px] text-slate-500">متوسط الربح</span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold tabular-nums mt-0.5 ${
                    invoiceSummary.totalNetProfit >= 0
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-300'
                  }`}
                >
                  {invoiceSummary.overallMargin.toFixed(1)}%
                </span>
              </div>

              <div className="text-start border-s border-slate-200 ps-3 sm:ps-4">
                <span className="block text-[10px] text-indigo-600 font-bold">الصافي النهائي للدفع</span>
                <span className="font-mono text-xl sm:text-2xl font-bold text-indigo-950 tabular-nums">
                  {invoiceSummary.finalNetTotal.toLocaleString('en-US')}{' '}
                  <span className="text-xs font-sans text-indigo-700">ج.م</span>
                </span>
              </div>
            </div>
            {paymentStatus === 'partial' && (
              <div className="flex items-center gap-1.5 animate-in fade-in duration-150">
                <input
                  aria-label="المبلغ المدفوع"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0"
                  value={cashTendered}
                  onChange={e => {
                    const val = e.target.value;
                    setCashTendered(val === '' ? '' : Math.max(0, Number(val)));
                  }}
                  className="w-28 h-10 px-2 bg-white rounded-lg border border-slate-300 font-mono text-xs font-bold text-slate-900 text-center focus:border-indigo-600 focus:outline-hidden"
                />
                <span className="text-[11px] font-mono text-amber-700 font-bold whitespace-nowrap">
                  (متبقي:{' '}
                  {Math.max(
                    0,
                    invoiceSummary.finalNetTotal - (typeof cashTendered === 'number' ? cashTendered : 0)
                  ).toFixed(1)}
                  )
                </span>
              </div>
            )}
          </div>

          {/* Left: 3 Segmented Settlement Buttons & Primary Save Button */}
          <div className="flex items-center flex-wrap gap-2 justify-end">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setPaymentStatus('paid');
                  setCashTendered(invoiceSummary.finalNetTotal);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  paymentStatus === 'paid' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                نقدي بالكامل
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentStatus('credit');
                  setCashTendered(0);
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  paymentStatus === 'credit' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                آجل بالكامل
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentStatus('partial');
                  setCashTendered('');
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  paymentStatus === 'partial' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                سداد جزئي
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleSaveSale()}
              disabled={isSubmitting}
              className="h-11 px-6 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-98"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'جاري الاعتماد...' : 'حفظ واعتماد الفاتورة (Ctrl+Enter)'}</span>
            </button>
          </div>
        </div>
      </div>

      <QuickProductModal
        isOpen={isQuickProductModalOpen}
        onClose={() => setIsQuickProductModalOpen(false)}
        onProductCreated={handleProductCreated}
        invoiceType="sales"
      />

      {/* Dual printable receipt modal (legal landscape & 80mm POS thermal) */}
      {printedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-xl border border-border-default p-6 space-y-4 my-8" dir="rtl">
            {/* Header with Format Toggle */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-border-default no-print">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-info" />
                <span className="font-bold text-sm text-text-heading">معاينة وطباعة الفاتورة</span>
              </div>

              {/* Format Switcher */}
              <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-xl border border-border-default text-xs font-bold w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setPrintProfile('THERMAL_80')}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                    printProfile === 'THERMAL_80' ? 'bg-white text-text-heading shadow-xs border border-border-default' : 'text-text-muted'
                  }`}
                >
                  إيصال كاشير حراري (80mm)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintProfile('STANDARD_WIDE')}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                    printProfile === 'STANDARD_WIDE' ? 'bg-white text-text-heading shadow-xs border border-border-default' : 'text-text-muted'
                  }`}
                >
                  فاتورة رسمية عريضة
                </button>
              </div>
            </div>

            {/* Printable Content Area */}
            <div className="printable-area">
              {printProfile === 'THERMAL_80' ? (
                /* 80mm Thermal Receipt Layout */
                <div className="w-full max-w-[320px] mx-auto p-4 bg-white border border-dashed border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] leading-relaxed">
                  <div className="text-center pb-3 border-b border-dashed border-slate-300 space-y-1">
                    <img
                      src="/assets/aistudio/vhublogoBG_7454c07d.png"
                      alt="AI Village Logo"
                      className="w-10 h-10 mx-auto object-contain mb-1"
                    />
                    <h2 className="font-bold text-sm text-slate-900 font-sans">متجر V-Inventory</h2>
                    <p className="text-[10px] text-slate-600 font-sans">تحت إدارة م/ وائل بهنسي</p>
                    <p className="text-[10px] text-slate-500 font-sans">تطوير منصات AI Village</p>
                    <p className="font-bold text-xs pt-1">{printedInvoice.invoiceNumber}</p>
                    <p className="text-[10px] text-slate-500">{new Date(printedInvoice.date).toLocaleString('ar-EG-u-nu-latn')}</p>
                    <p className="text-[10px] text-slate-700 font-sans">العميل: {printedInvoice.customerName}</p>
                  </div>

                  <div className="py-2.5 border-b border-dashed border-slate-300 divide-y divide-dashed divide-slate-200">
                    {printedInvoice.items.map((it: any, idx: number) => (
                      <div key={idx} className="py-1.5 flex justify-between items-start">
                        <div className="text-start max-w-[190px]">
                          <span className="font-bold font-sans block text-xs">{it.productName}</span>
                          <span className="text-[10px] text-slate-500">
                            {it.pieces} ق × {it.netUnitPrice.toFixed(2)} ج.م
                          </span>
                        </div>
                        <span className="font-bold text-end">{it.lineNetTotal.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-sans">الإجمالي:</span>
                      <span>{printedInvoice.subtotal.toFixed(2)} ج.م</span>
                    </div>
                    {printedInvoice.totalDiscount > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">إجمالي الخصم:</span>
                        <span>-{printedInvoice.totalDiscount.toFixed(2)} ج.م</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                      <span className="font-sans">الصافي المطلوب:</span>
                      <span>{printedInvoice.finalTotal.toFixed(2)} ج.م</span>
                    </div>
                  </div>

                  <div className="pt-3 text-center text-[10px] text-slate-500 space-y-1 font-sans">
                    <p>شكراً لتعاملكم معنا — البضاعة المباعة ترد وتستبدل طبقاً للشروط</p>
                    <p className="font-mono text-[9px] text-slate-400" dir="ltr">V-Inventory · AI Village 2026</p>
                  </div>
                </div>
              ) : (
                /* Formal legal-landscape invoice preview */
                <div className="p-6 bg-white border border-slate-200 rounded-2xl space-y-5 text-slate-900 text-xs">
                  {/* Top Branding Strip */}
                  <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                    <div className="flex items-center gap-3">
                      <img
                        src="/assets/aistudio/vhublogoBG_7454c07d.png"
                        alt="AI Village"
                        className="w-12 h-12 object-contain rounded-xl border border-slate-200 p-1"
                      />
                      <div>
                        <h2 className="font-black text-lg text-slate-900">نظام V-Inventory للمخازن والتوزيع</h2>
                        <p className="text-[11px] text-slate-600 font-semibold">إدارة المهندس وائل بهنسي · برمجيات AI Village</p>
                        <p className="text-[10px] text-slate-400 font-mono">سجل تجاري / ترخيص مستودعات استهلاكية فائقة الدقة</p>
                      </div>
                    </div>
                    <div className="text-end font-mono">
                      <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md block">
                        فاتورة صرف بضاعة رسمية
                      </span>
                      <span className="font-black text-sm block mt-1">{printedInvoice.invoiceNumber}</span>
                      <span className="text-[11px] text-slate-500 block">
                        التاريخ: {new Date(printedInvoice.date).toLocaleDateString('ar-EG-u-nu-latn')}
                      </span>
                    </div>
                  </div>

                  {/* Customer & Delivery Data */}
                  <div className="grid grid-cols-2 gap-4 p-3 bg-slate-50 rounded-xl">
                    <div>
                      <span className="text-[11px] text-slate-500 block">بيانات العميل المستلم:</span>
                      <span className="font-bold text-slate-900 text-sm block">{printedInvoice.customerName}</span>
                      {printedInvoice.customerPhone && (
                        <span className="font-mono text-slate-600 text-xs block">{printedInvoice.customerPhone}</span>
                      )}
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">حالة السداد والاعتماد:</span>
                      <span className="font-bold text-emerald-700 text-xs block">
                        {printedInvoice.paymentStatus === 'paid' ? 'مسددة بالكامل نقداً' : 'آجل على الحساب'}
                      </span>
                      <span className="text-[10px] text-slate-500 block">المسؤول: {printedInvoice.performedBy || 'مدير النظام'}</span>
                    </div>
                  </div>

                  {/* Items Table */}
                  <table className="w-full text-start text-xs border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="p-2 w-8 text-center">#</th>
                        <th className="p-2">بيان الصنف والماركة</th>
                        <th className="p-2 text-center">التشغيلة</th>
                        <th className="p-2 text-center">الكمية</th>
                        <th className="p-2 text-center">سعر القطعة</th>
                        <th className="p-2 text-center">الخصم</th>
                        <th className="p-2 text-end">إجمالي الصافي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {printedInvoice.items.map((it: any, i: number) => (
                        <tr key={it.id || i}>
                          <td className="p-2 text-center font-mono text-slate-400">{i + 1}</td>
                          <td className="p-2 font-bold text-slate-900">{it.productName}</td>
                          <td className="p-2 text-center font-mono text-slate-600 text-[11px]">
                            {it.batchNumber || '—'}
                          </td>
                          <td className="p-2 text-center font-mono font-bold">{it.pieces} ق</td>
                          <td className="p-2 text-center font-mono">{it.originalUnitPrice?.toFixed(2) || it.netUnitPrice.toFixed(2)} ج</td>
                          <td className="p-2 text-center font-mono text-rose-600">
                            {it.discountAmount > 0 ? `-${it.discountAmount.toFixed(2)} ج` : '0'}
                          </td>
                          <td className="p-2 text-end font-mono font-bold text-slate-900">
                            {it.lineNetTotal.toLocaleString('en-US')} ج.م
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Financial Settlement Totals */}
                  <div className="flex justify-end">
                    <div className="w-64 space-y-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200 font-mono text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span className="font-sans">الإجمالي قبل الخصم:</span>
                        <span>{printedInvoice.subtotal.toLocaleString('en-US')} ج</span>
                      </div>
                      <div className="flex justify-between text-rose-600">
                        <span className="font-sans">إجمالي الخصومات:</span>
                        <span>-{printedInvoice.totalDiscount.toLocaleString('en-US')} ج</span>
                      </div>
                      <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
                        <span className="font-sans">الصافي النهائي:</span>
                        <span>{printedInvoice.finalTotal.toLocaleString('en-US')} ج.م</span>
                      </div>
                    </div>
                  </div>

                  {/* Signature Footer */}
                  <div className="grid grid-cols-2 gap-8 pt-6 border-t border-slate-200 text-center text-xs text-slate-600">
                    <div>
                      <span className="block font-bold">توقيع المستلم / العميل:</span>
                      <div className="mt-8 border-b border-dashed border-slate-300 w-44 mx-auto" />
                    </div>
                    <div>
                      <span className="block font-bold">اعتماد أمين المستودع (م/ وائل بهنسي):</span>
                      <div className="mt-8 border-b border-dashed border-slate-300 w-44 mx-auto" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="pt-4 flex flex-wrap items-center justify-between gap-3 no-print border-t border-border-default">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportPdf}
                  disabled={isExportingPdf}
                  className="px-5 py-2.5 bg-info hover:bg-info-text text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs transition-colors disabled:opacity-50"
                >
                  <Download className={`w-3.5 h-3.5 ${isExportingPdf ? 'animate-bounce' : ''}`} />
                  <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير كملف PDF'}</span>
                </button>
                <button
                  onClick={handlePrintInvoice}
                  className="px-5 py-2.5 bg-surface-sidebar hover:bg-surface-sidebar-hover text-text-on-dark rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الفاتورة</span>
                </button>
              </div>
              <button
                onClick={() => setPrintedInvoice(null)}
                className="px-5 py-2.5 bg-surface-muted hover:bg-slate-200 text-text-heading border border-border-default rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Camera Scanner Modal */}
      <BarcodeScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={code => {
          setIsScannerOpen(false);
          return handleBarcodeScan(code);
        }}
        title="قارئ الباركود والـ QR لمستودع V-Inventory"
        subtitle="امسح باركود الصنف بكاميرا الهاتف أو اللابتوب لإدراجه في الفاتورة مباشرة"
      />
      <ConfirmDialog
        isOpen={isLossConfirmOpen}
        onClose={() => setIsLossConfirmOpen(false)}
        onConfirm={() => handleSaveSale(true)}
        title="تأكيد البيع بأقل من التكلفة"
        description="تحتوي الفاتورة على أصناف بسعر أقل من متوسط تكلفة الشراء. هل توافق على اعتماد البيع بالخسارة؟"
        confirmText="اعتماد البيع بالخسارة"
        tone="warning"
        isLoading={isSubmitting}
      />
    </PageContainer>
  );
};
