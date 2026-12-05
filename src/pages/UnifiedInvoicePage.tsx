/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import {
  FileText,
  Building2,
  ShoppingCart,
  Plus,
  Trash2,
  Printer,
  Download,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  Boxes,
  Tag,
  Receipt,
  RotateCcw,
  Sparkles,
  Calendar,
  Layers,
  ArrowRight,
  User,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { DiscountInput } from '../components/common/DiscountInput';
import { SearchableCompanySelect } from '../components/common/SearchableCompanySelect';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { PaymentDetailsPanel } from '../components/payments/PaymentDetailsPanel';
import {
  distributeInvoiceDiscountProRata,
  distributeSaleInvoiceDiscountProRata,
  roundMoney,
  PurchaseLineCalculationInput,
  SaleLineCalculationInput,
  toCartonsAndPieces,
} from '../utils/financialEngine';
import { generateInvoiceNumber } from '../utils/invoice';
import { exportReportPdf, printInvoicePdf } from '../utils/pdfExport';
import { Product, PaymentMethod, PurchaseInvoice, StockOutInvoice } from '../types/inventory';
import { calculatePaymentStatus } from '../utils/accounting';

export type InvoiceType = 'purchase' | 'sales';
export type QuantityMode = 'cartons' | 'pieces' | 'mixed';

export interface InvoiceLineRow {
  id: string;
  productId: string;
  productName: string;
  barcode?: string;
  code?: string;
  brand?: string;
  quantityMode: QuantityMode;
  cartonsCount: number;
  loosePiecesCount: number;
  piecesPerCarton: number;
  totalPieces: number;
  // Prices
  unitPrice: number; // Primary price: Cost Price for Purchase, Sell Price for Sales
  cartonPrice: number;
  secondaryPrice?: number; // Optional Sale Price for Purchase, Cost Price for Sales
  // Discounts
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  availableStock?: number;
}

const createEmptyLine = (suffix: number | string): InvoiceLineRow => ({
  id: `line-${Date.now()}-${suffix}`,
  productId: '',
  productName: '',
  barcode: '',
  code: '',
  brand: '',
  quantityMode: 'pieces',
  cartonsCount: 0,
  loosePiecesCount: 0,
  piecesPerCarton: 0,
  totalPieces: 0,
  unitPrice: 0,
  cartonPrice: 0,
  secondaryPrice: 0,
  lineDiscountType: 'PERCENT',
  lineDiscountValue: 0,
  availableStock: 0,
});

export const UnifiedInvoicePage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    companies,
    delegates,
    createPurchaseInvoice,
    createStockOutInvoice,
    addCompany,
    showToast,
  } = useInventory();
  const { path, navigate } = useRouter();

  // 1. Explicit Invoice Type Selection: 'purchase' or 'sales'
  const initialType: InvoiceType = useMemo(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const queryType = urlParams.get('type');
      if (queryType === 'sales' || queryType === 'stock_out') return 'sales';
      if (queryType === 'purchase' || queryType === 'stock_in') return 'purchase';
    }
    if (path.includes('stock-out') || path.includes('quick-sell')) return 'sales';
    return 'purchase';
  }, [path]);

  const [invoiceType, setInvoiceType] = useState<InvoiceType>(initialType);

  // Common Header State
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => generateInvoiceNumber());
  const [invoiceDate, setInvoiceDate] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState<string>('');

  // Purchase-Specific State
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState<string>('');

  // Sales-Specific State
  const [customerName, setCustomerName] = useState<string>('عميل نقدي');
  const [selectedDelegateId, setSelectedDelegateId] = useState<string>('');

  // Rows
  const [rows, setRows] = useState<InvoiceLineRow[]>([createEmptyLine(1)]);
  const [pendingFocusRowId, setPendingFocusRowId] = useState<string | null>(null);

  // Overall Invoice Discount & Taxes
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);
  const [taxRatePercent, setTaxRatePercent] = useState<number>(0);
  const [extraCharges, setExtraCharges] = useState<number>(0);

  // Payment Settlement State
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [isPartialPayment, setIsPartialPayment] = useState(false);
  const [paidAmount, setPaidAmount] = useState<number | ''>('');

  // Submission & UI States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // New Company Modal State
  const [isNewCompanyOpen, setIsNewCompanyOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');

  // Auto-select first company for purchase invoices if none selected
  useEffect(() => {
    if (invoiceType === 'purchase' && !selectedCompanyId && companies.length > 0) {
      setSelectedCompanyId(companies[0].id);
    }
  }, [invoiceType, selectedCompanyId, companies]);

  // Handle invoice type change
  const handleTypeChange = (newType: InvoiceType) => {
    if (newType === invoiceType) return;
    setInvoiceType(newType);
    setInvoiceNumber(generateInvoiceNumber());
    setErrorMessage('');

    // Re-adapt prices on existing rows
    setRows(prevRows =>
      prevRows.map(row => {
        const prod = products.find(p => p.id === row.productId);
        if (!prod) return row;

        const pack = prod.piecesPerCarton || 1;
        if (newType === 'purchase') {
          const buyPrice = prod.costPrice || 0;
          return {
            ...row,
            unitPrice: buyPrice,
            cartonPrice: prod.purchaseCartonPrice || roundMoney(buyPrice * pack),
            secondaryPrice: prod.salePrice || prod.wholesalePrice || 0,
          };
        } else {
          const sellPrice = prod.salePrice || prod.wholesalePrice || 0;
          return {
            ...row,
            unitPrice: sellPrice,
            cartonPrice: prod.saleCartonPrice || roundMoney(sellPrice * pack),
            secondaryPrice: prod.costPrice || 0,
            availableStock: prod.quantity || 0,
          };
        }
      })
    );
  };

  // Row Operations
  const handleAddRow = () => {
    const newRow = createEmptyLine(`${rows.length + 1}-${crypto.randomUUID()}`);
    setRows(prev => [...prev, newRow]);
    setPendingFocusRowId(newRow.id);
  };

  // Smoothly reveal the newly added row, keep the footer action in the thumb zone,
  // and move the caret straight into its product search field (keyboard-first).
  useEffect(() => {
    if (!pendingFocusRowId) return;
    const timer = window.setTimeout(() => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-invoice-row="${pendingFocusRowId}"]`)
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

  const handleRemoveRow = (id: string) => {
    if (rows.length <= 1) {
      setRows([createEmptyLine(1)]);
      return;
    }
    setRows(prev => prev.filter(r => r.id !== id));
  };

  // Product Selection handler
  const handleSelectProduct = (rowId: string, product: Product) => {
    setRows(prev =>
      prev.map(r => {
        if (r.id !== rowId) return r;
        const pack = Math.max(1, product.piecesPerCarton || 1);

        if (invoiceType === 'purchase') {
          const buyUnit = product.costPrice || 0;
          const buyCarton = product.purchaseCartonPrice || roundMoney(buyUnit * pack);
          return {
            ...r,
            productId: product.id,
            productName: product.name,
            barcode: product.barcode || '',
            code: product.code || '',
            brand: product.brand || '',
            piecesPerCarton: pack,
            unitPrice: buyUnit,
            cartonPrice: buyCarton,
            secondaryPrice: product.salePrice || product.wholesalePrice || 0,
            availableStock: product.quantity || 0,
            totalPieces: r.cartonsCount * pack + r.loosePiecesCount,
          };
        } else {
          const sellUnit = product.salePrice || product.wholesalePrice || 0;
          const sellCarton = product.saleCartonPrice || roundMoney(sellUnit * pack);
          return {
            ...r,
            productId: product.id,
            productName: product.name,
            barcode: product.barcode || '',
            code: product.code || '',
            brand: product.brand || '',
            piecesPerCarton: pack,
            unitPrice: sellUnit,
            cartonPrice: sellCarton,
            secondaryPrice: product.costPrice || 0,
            availableStock: product.quantity || 0,
            totalPieces: r.cartonsCount * pack + r.loosePiecesCount,
          };
        }
      })
    );
  };

  // Quantity updates
  const handleUpdateQuantity = (
    rowId: string,
    updates: {
      quantityMode?: QuantityMode;
      cartonsCount?: number;
      loosePiecesCount?: number;
      totalPieces?: number;
    }
  ) => {
    setRows(prev =>
      prev.map(r => {
        if (r.id !== rowId) return r;
        const mode = updates.quantityMode || r.quantityMode;
        const pack = r.piecesPerCarton || 1;

        let cCount = updates.cartonsCount !== undefined ? Math.max(0, updates.cartonsCount) : r.cartonsCount;
        let lCount = updates.loosePiecesCount !== undefined ? Math.max(0, updates.loosePiecesCount) : r.loosePiecesCount;
        let tPieces = updates.totalPieces !== undefined ? Math.max(0, updates.totalPieces) : r.totalPieces;

        if (mode === 'cartons') {
          if (updates.cartonsCount !== undefined) {
            tPieces = cCount * pack;
            lCount = 0;
          } else if (updates.totalPieces !== undefined) {
            const decomp = toCartonsAndPieces(tPieces, pack);
            cCount = decomp.cartons;
            lCount = decomp.loosePieces;
          }
        } else if (mode === 'pieces') {
          if (updates.totalPieces !== undefined) {
            const decomp = toCartonsAndPieces(tPieces, pack);
            cCount = decomp.cartons;
            lCount = decomp.loosePieces;
          }
        } else if (mode === 'mixed') {
          tPieces = (cCount * pack) + lCount;
        }

        return {
          ...r,
          quantityMode: mode,
          cartonsCount: cCount,
          loosePiecesCount: lCount,
          totalPieces: tPieces,
        };
      })
    );
  };

  // Price updates
  const handleUpdatePrice = (rowId: string, type: 'unit' | 'carton' | 'secondary', value: number) => {
    setRows(prev =>
      prev.map(r => {
        if (r.id !== rowId) return r;
        const pack = r.piecesPerCarton || 1;
        const safeVal = Math.max(0, value);

        if (type === 'unit') {
          return {
            ...r,
            unitPrice: safeVal,
            cartonPrice: roundMoney(safeVal * pack),
          };
        } else if (type === 'carton') {
          return {
            ...r,
            cartonPrice: safeVal,
            unitPrice: pack > 0 ? roundMoney(safeVal / pack) : safeVal,
          };
        } else {
          return {
            ...r,
            secondaryPrice: safeVal,
          };
        }
      })
    );
  };

  // Pack Size update
  const handleUpdatePackSize = (rowId: string, packSize: number) => {
    const pack = Math.max(1, Math.floor(packSize));
    setRows(prev =>
      prev.map(r => {
        if (r.id !== rowId) return r;
        const newTotal = r.quantityMode === 'cartons' ? r.cartonsCount * pack : r.totalPieces;
        return {
          ...r,
          piecesPerCarton: pack,
          cartonPrice: roundMoney(r.unitPrice * pack),
          totalPieces: newTotal,
        };
      })
    );
  };

  // Discount update
  const handleUpdateDiscount = (
    rowId: string,
    discountType: 'PERCENT' | 'FIXED',
    discountValue: number
  ) => {
    setRows(prev =>
      prev.map(r => {
        if (r.id !== rowId) return r;
        return {
          ...r,
          lineDiscountType: discountType,
          lineDiscountValue: Math.max(0, discountValue),
        };
      })
    );
  };

  // Centralized Financial Calculations Engine Execution
  const purchaseCalculations = useMemo(() => {
    if (invoiceType !== 'purchase') return null;

    const items: PurchaseLineCalculationInput[] = rows.map(r => ({
      productId: r.productId,
      productName: r.productName,
      cartonsCount: r.cartonsCount,
      loosePiecesCount: r.loosePiecesCount,
      piecesPerCarton: r.piecesPerCarton,
      totalPieces: r.totalPieces,
      baseUnitPrice: r.unitPrice,
      grossLineTotalOverride:
        r.quantityMode === 'cartons' && r.cartonPrice > 0
          ? roundMoney(r.cartonsCount * r.cartonPrice)
          : roundMoney(r.totalPieces * r.unitPrice),
      lineDiscountType: r.lineDiscountType,
      lineDiscountValue: r.lineDiscountValue,
      salePrice: r.secondaryPrice,
    }));

    return distributeInvoiceDiscountProRata(
      items,
      invoiceDiscountType,
      invoiceDiscountValue
    );
  }, [invoiceType, rows, invoiceDiscountType, invoiceDiscountValue]);

  const salesCalculations = useMemo(() => {
    if (invoiceType !== 'sales') return null;

    const items: SaleLineCalculationInput[] = rows.map(r => ({
      productId: r.productId,
      productName: r.productName,
      totalPieces: r.totalPieces,
      cartonsCount: r.cartonsCount,
      loosePiecesCount: r.loosePiecesCount,
      piecesPerCarton: r.piecesPerCarton,
      baseSellPrice: r.unitPrice,
      grossLineTotalOverride:
        r.quantityMode === 'cartons' && r.cartonPrice > 0
          ? roundMoney(r.cartonsCount * r.cartonPrice)
          : roundMoney(r.totalPieces * r.unitPrice),
      lineDiscountType: r.lineDiscountType,
      lineDiscountValue: r.lineDiscountValue,
      baseBuyPrice: r.secondaryPrice || 0,
      unitCostWAC: r.secondaryPrice || 0,
    }));

    return distributeSaleInvoiceDiscountProRata(
      items,
      invoiceDiscountType,
      invoiceDiscountValue,
      taxRatePercent,
      extraCharges
    );
  }, [invoiceType, rows, invoiceDiscountType, invoiceDiscountValue, taxRatePercent, extraCharges]);

  // Overall Financial Totals
  const totals = useMemo(() => {
    if (invoiceType === 'purchase') {
      const calc = purchaseCalculations!;
      const netTotal = calc.finalNetTotal;
      const expectedRevenue = rows.reduce(
        (acc, r) => acc + (r.totalPieces * (r.secondaryPrice || 0)),
        0
      );
      const expectedProfit = roundMoney(expectedRevenue - netTotal);
      const expectedMargin = expectedRevenue > 0 ? roundMoney((expectedProfit / expectedRevenue) * 100) : 0;

      return {
        grossTotal: calc.grossTotal,
        totalLineDiscounts: calc.totalLineDiscounts,
        invoiceDiscountAmount: calc.invoiceDiscountAmount,
        totalDiscounts: roundMoney(calc.totalLineDiscounts + calc.invoiceDiscountAmount),
        netTotal,
        totalPayable: netTotal,
        expectedRevenue,
        expectedProfit,
        expectedMargin,
        totalCOGS: 0,
        actualGrossProfit: 0,
        actualMargin: 0,
      };
    } else {
      const calc = salesCalculations!;
      return {
        grossTotal: calc.grossTotal,
        totalLineDiscounts: calc.totalLineDiscounts,
        invoiceDiscountAmount: calc.invoiceDiscountAmount,
        totalDiscounts: roundMoney(calc.totalLineDiscounts + calc.invoiceDiscountAmount),
        netTotal: calc.finalNetTotal,
        totalPayable: calc.totalPayable,
        expectedRevenue: 0,
        expectedProfit: 0,
        expectedMargin: 0,
        totalCOGS: calc.totalCOGS,
        actualGrossProfit: calc.totalGrossProfit,
        actualMargin: calc.overallProfitMarginPercent,
      };
    }
  }, [invoiceType, purchaseCalculations, salesCalculations, rows]);

  // Payment synchronization
  const effectivePaidAmount =
    isPartialPayment ? Number(paidAmount) : (paymentMethod === 'cash' ? totals.totalPayable : 0);
  const remainingBalance = roundMoney(Math.max(0, totals.totalPayable - effectivePaidAmount));


  // Submit Invoice
  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (isPartialPayment && (effectivePaidAmount <= 0 || effectivePaidAmount >= totals.totalPayable)) {
      showToast('أدخل مبلغاً مدفوعاً أكبر من صفر وأقل من إجمالي الفاتورة.', 'error');
      return;
    }
    const missingQuantity = rows.find(row => row.productId && row.totalPieces <= 0);
    if (missingQuantity) {
      showToast(`أدخل كمية للصنف «${missingQuantity.productName}» قبل حفظ الفاتورة.`, 'error');
      return;
    }
    const validRows = rows.filter(r => r.productId && r.totalPieces > 0);
    if (validRows.length === 0) {
      setErrorMessage('يرجى اختيار صنف واحد على الأقل وتحديد كمية صالحة أكبر من صفر');
      return;
    }

    if (invoiceType === 'purchase') {
      if (!selectedCompanyId) {
        setErrorMessage('يرجى اختيار الشركة الموردة للفاتورة');
        return;
      }

      setIsSubmitting(true);
      try {
        const company = companies.find(c => c.id === selectedCompanyId);
        const purchaseItems = validRows.map((r, idx) => {
          const calcLine = purchaseCalculations?.lines[idx];
          return {
            productId: r.productId,
            productName: r.productName,
            barcode: r.barcode,
            quantityMode: (r.quantityMode === 'cartons' ? 'cartons' : 'pieces') as any,
            cartons: r.cartonsCount,
            cartonsCount: r.cartonsCount,
            piecesPerCarton: r.piecesPerCarton,
            unitsPerCarton: r.piecesPerCarton,
            pieces: r.totalPieces,
            quantity: r.totalPieces,
            piecesCount: r.totalPieces,
            cartonPrice: r.cartonPrice,
            originalUnitPrice: r.unitPrice,
            unitPrice: r.unitPrice,
            unitCost: r.unitPrice,
            piecePrice: r.unitPrice,
            discountType: (r.lineDiscountType === 'PERCENT' ? 'percentage' : 'fixed') as any,
            discountValue: r.lineDiscountValue,
            lineDiscountPercent: r.lineDiscountValue,
            grossTotal: calcLine?.grossLineTotal || roundMoney(r.totalPieces * r.unitPrice),
            lineDiscountAmount: calcLine?.lineDiscountAmount || 0,
            netTotal: calcLine?.finalNetLineTotal || roundMoney(r.totalPieces * r.unitPrice),
            suggestedSellPrice: r.secondaryPrice ?? r.unitPrice ?? 0,
          };
        });

        const payload = {
          invoiceNumber: invoiceNumber.trim(),
          date: invoiceDate,
          supplierId: selectedCompanyId,
          supplierName: company?.name || 'مورد عام',
          supplierInvoiceRef: supplierInvoiceRef.trim(),
          notes: notes.trim(),
          items: purchaseItems,
          totalGross: totals.grossTotal,
          totalDiscounts: totals.totalDiscounts,
          generalDiscountPercent: invoiceDiscountType === 'PERCENT' ? invoiceDiscountValue : 0,
          generalDiscountAmount: totals.invoiceDiscountAmount,
          netTotal: totals.totalPayable,
          paymentMethod,
          paidAmount: effectivePaidAmount,
          amountPaid: effectivePaidAmount,
          remainingAmount: remainingBalance,
          paymentStatus: calculatePaymentStatus(totals.totalPayable, effectivePaidAmount),
          performedBy: currentUser?.fullName || 'مسؤول المشتريات',
        };

        const result = await createPurchaseInvoice(payload);
        if (!result.success) {
          setErrorMessage(result.error || 'فشل حفظ فاتورة المشتريات');
          setIsSubmitting(false);
          return;
        }

        showToast(`تم حفظ واعتماد فاتورة المشتريات «${invoiceNumber}» بنجاح وتوريد المخزون!`);
        navigate('/invoices');
      } catch (err: any) {
        setErrorMessage(err?.message || 'حدث خطأ أثناء حفظ الفاتورة');
        setIsSubmitting(false);
      }
    } else {
      // Sales Invoice Submission
      const trimmedCustomer = customerName.trim();
      if (!trimmedCustomer) {
        setErrorMessage('يرجى إدخال اسم العميل');
        return;
      }

      // Check stock sufficiency
      for (const r of validRows) {
        const prod = products.find(p => p.id === r.productId);
        const available = prod ? prod.quantity : 0;
        if (r.totalPieces > available) {
          setErrorMessage(
            `الكمية المطلوبة من «${r.productName}» (${r.totalPieces} قطعة) تتجاوز الرصيد المتاح بالمخزن (${available} قطعة)`
          );
          return;
        }
      }

      setIsSubmitting(true);
      try {
        const delegate = delegates.find(d => d.id === selectedDelegateId);
        const saleItems = validRows.map((r, idx) => {
          const calcLine = salesCalculations?.lines[idx];
          return {
            productId: r.productId,
            productName: r.productName,
            barcode: r.barcode,
            quantity: r.totalPieces,
            pieces: r.totalPieces,
            cartons: r.cartonsCount,
            cartonsCount: r.cartonsCount,
            piecesPerCarton: r.piecesPerCarton,
            unitPrice: r.unitPrice,
            originalUnitPrice: r.unitPrice,
            lineDiscountPercent: r.lineDiscountValue,
            grossTotal: calcLine?.grossLineTotal || roundMoney(r.totalPieces * r.unitPrice),
            lineDiscountAmount: calcLine?.lineDiscountAmount || 0,
            netTotal: calcLine?.finalNetLineTotal || roundMoney(r.totalPieces * r.unitPrice),
            unitCostWAC: r.secondaryPrice || 0,
          };
        });

        const payload = {
          invoiceNumber: invoiceNumber.trim(),
          date: invoiceDate,
          customerName: trimmedCustomer,
          delegateId: selectedDelegateId || undefined,
          delegateName: delegate?.name || undefined,
          notes: notes.trim(),
          items: saleItems,
          totalGross: totals.grossTotal,
          totalDiscounts: totals.totalDiscounts,
          generalDiscountPercent: invoiceDiscountType === 'PERCENT' ? invoiceDiscountValue : 0,
          generalDiscountAmount: totals.invoiceDiscountAmount,
          taxAmount: salesCalculations?.taxAmount || 0,
          extraCharges: salesCalculations?.extraCharges || 0,
          netTotal: totals.totalPayable,
          paymentMethod,
          paidAmount: effectivePaidAmount,
          amountPaid: effectivePaidAmount,
          remainingAmount: remainingBalance,
          paymentStatus: calculatePaymentStatus(totals.totalPayable, effectivePaidAmount),
          performedBy: currentUser?.fullName || 'مسؤول المبيعات',
        };

        const result = await createStockOutInvoice(payload);
        if (!result.success) {
          setErrorMessage(result.error || 'فشل حفظ فاتورة المبيعات');
          setIsSubmitting(false);
          return;
        }

        showToast(`تم حفظ واعتماد فاتورة المبيعات «${invoiceNumber}» وصرف البضاعة بنجاح!`);
        navigate('/invoices');
      } catch (err: any) {
        setErrorMessage(err?.message || 'حدث خطأ أثناء حفظ فاتورة المبيعات');
        setIsSubmitting(false);
      }
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="إنشاء وإصدار الفواتير (نظام المشتريات والمبيعات الموحد)"
        description="نظام فواتير متكامل ومحمي حسابياً، تحويل ذكي بين الكرتونة والقطعة، بحث مباشر، وربط فوري بالمخزن والخزينة"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/invoices')}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-xs transition cursor-pointer"
            >
              <Receipt className="w-4 h-4 text-slate-500" />
              <span>سجل الفواتير</span>
            </button>
          </div>
        }
      />

      {/* Quick-Add Company Inline Card (بديل الـ Popup Modal القديم) */}
      <QuickAddCompanyCard
        isOpen={isNewCompanyOpen}
        initialName={newCompanyName}
        onClose={() => {
          setIsNewCompanyOpen(false);
          setNewCompanyName('');
        }}
        onSuccess={(company) => {
          setSelectedCompanyId(company.id);
        }}
      />

      {/* One-Line Header (رأس الفاتورة الخاطف) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200/60 shadow-xs mb-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
        {/* Toggle between Purchase and Sales */}
        <div className="inline-flex p-1 bg-slate-100 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => handleTypeChange('purchase')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              invoiceType === 'purchase' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>توريد (شراء)</span>
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('sales')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              invoiceType === 'sales' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>صرف (بيع)</span>
          </button>
        </div>

        {/* Party selector (Supplier or Customer) */}
        <div className="flex-1 min-w-[200px]">
          {invoiceType === 'purchase' ? (
            <SearchableCompanySelect
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              onSelectCompany={c => setSelectedCompanyId(c.id)}
              onAddNewCompany={name => {
                setNewCompanyName(name || '');
                setIsNewCompanyOpen(true);
              }}
            />
          ) : (
            <input
              type="text"
              required
              value={customerName}
              onChange={e => setCustomerName(e.target.value)}
              placeholder="اسم العميل..."
              className="w-full h-10 px-3 text-base sm:text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:outline-hidden bg-slate-50 focus:bg-white"
            />
          )}
        </div>

        {/* Invoice Date */}
        <div className="w-full sm:w-36">
          <input
            type="date"
            required
            value={invoiceDate}
            onChange={e => setInvoiceDate(e.target.value)}
            className="w-full h-10 px-2.5 text-base sm:text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:outline-hidden bg-slate-50 focus:bg-white"
          />
        </div>

        {/* Invoice Number */}
        <div className="w-full sm:w-36">
          <input
            type="text"
            required
            value={invoiceNumber}
            onChange={e => setInvoiceNumber(e.target.value)}
            className="w-full h-10 px-2.5 font-mono text-base sm:text-xs font-bold text-slate-900 border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
          />
        </div>
      </div>

      {/* Main Invoice Form */}
      <form onSubmit={handleSubmitInvoice} className="space-y-4">
        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Section 2: Items Table with Live Product Search & Carton/Piece Engine */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Boxes className="w-5 h-5 text-indigo-600" />
              <h3 className="text-sm font-extrabold text-slate-900">
                جدول الأصناف والكميات (الكرتونة والقطعة)
              </h3>
            </div>
          </div>

          {/* Items Container */}
          <div className="space-y-4">
            {rows.map((row, index) => {
              const pack = row.piecesPerCarton || 1;
              const grossLine =
                row.quantityMode === 'cartons' && row.cartonPrice > 0
                  ? roundMoney(row.cartonsCount * row.cartonPrice)
                  : roundMoney(row.totalPieces * row.unitPrice);

              let lineDiscountAmount = 0;
              if (row.lineDiscountType === 'PERCENT') {
                lineDiscountAmount = roundMoney(grossLine * (row.lineDiscountValue / 100));
              } else {
                lineDiscountAmount = roundMoney(Math.min(grossLine, row.lineDiscountValue));
              }
              const netLine = Math.max(0, roundMoney(grossLine - lineDiscountAmount));

              // Sales Anti-Loss check
              const isBelowCost =
                invoiceType === 'sales' &&
                row.secondaryPrice !== undefined &&
                row.secondaryPrice > 0 &&
                row.unitPrice < row.secondaryPrice;

              return (
                <div
                  key={row.id}
                  data-invoice-row={row.id}
                  className={`p-4 rounded-2xl border transition-all ${
                    isBelowCost
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                    {/* Col 1: Product Selection (4 cols) */}
                    <div className="lg:col-span-4">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-700">
                          الصنف #{index + 1} <span className="text-rose-500">*</span>
                        </label>
                        {invoiceType === 'sales' && row.availableStock !== undefined && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              row.availableStock > (row.piecesPerCarton || 10)
                                ? 'bg-emerald-100 text-emerald-800'
                                : row.availableStock > 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            المتاح: {row.availableStock} ق
                          </span>
                        )}
                      </div>
                      <SearchableProductSelect
                        selectedProductId={row.productId}
                        onSelectProduct={p => handleSelectProduct(row.id, p)}
                        invoiceType={invoiceType}
                        filterCompany={invoiceType === 'purchase' ? selectedCompanyId : undefined}
                        autoFocus={pendingFocusRowId === row.id}
                      />
                    </div>

                    {/* Col 2: Quantity Mode & Counts (4 cols) */}
                    <div className="lg:col-span-4 grid grid-cols-3 gap-2">
                      {/* Quantity Mode Selector */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          طريقة الحساب
                        </label>
                        <select
                          value={row.quantityMode}
                          onChange={e =>
                            handleUpdateQuantity(row.id, {
                              quantityMode: e.target.value as QuantityMode,
                            })
                          }
                          className="w-full h-12 px-2 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                        >
                          <option value="cartons">بالكرتونة</option>
                          <option value="pieces">بالقطعة</option>
                          <option value="mixed">كرتونة + قطع</option>
                        </select>
                      </div>

                      {/* Cartons or Pieces Input */}
                      {row.quantityMode === 'cartons' ? (
                        <div className="col-span-2">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            عدد الكراتين ({pack} ق/ك)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={row.cartonsCount || ''}
                            onChange={e =>
                              handleUpdateQuantity(row.id, {
                                cartonsCount: Number(e.target.value),
                              })
                            }
                            placeholder="0"
                            className="w-full h-12 px-3 text-center text-xs font-extrabold text-indigo-700 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                          />
                        </div>
                      ) : row.quantityMode === 'pieces' ? (
                        <div className="col-span-2">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            إجمالي القطع
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={row.totalPieces || ''}
                            onChange={e =>
                              handleUpdateQuantity(row.id, {
                                totalPieces: Number(e.target.value),
                              })
                            }
                            placeholder="0"
                            className="w-full h-12 px-3 text-center text-xs font-extrabold text-indigo-700 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              كرتونة
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={row.cartonsCount || ''}
                              onChange={e =>
                                handleUpdateQuantity(row.id, {
                                  cartonsCount: Number(e.target.value),
                                })
                              }
                              placeholder="0"
                              className="w-full h-12 px-2 text-center text-xs font-extrabold text-indigo-700 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              فرط
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={row.loosePiecesCount || ''}
                              onChange={e =>
                                handleUpdateQuantity(row.id, {
                                  loosePiecesCount: Number(e.target.value),
                                })
                              }
                              placeholder="0"
                              className="w-full h-12 px-2 text-center text-xs font-extrabold text-indigo-700 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    {/* Col 3: Pricing & Discounts (3 cols) */}
                    <div className="lg:col-span-3 grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {invoiceType === 'purchase' ? 'سعر الشراء (ق)' : 'سعر البيع (ق)'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.unitPrice || ''}
                          onChange={e =>
                            handleUpdatePrice(row.id, 'unit', Number(e.target.value))
                          }
                          placeholder="0.00"
                          className={`w-full h-12 px-3 text-xs font-bold border rounded-xl bg-white focus:outline-hidden ${
                            isBelowCost
                              ? 'border-rose-400 text-rose-700 font-black'
                              : 'border-slate-200 text-slate-900'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          الخصم
                        </label>
                        <DiscountInput
                          value={row.lineDiscountValue || ''}
                          type={row.lineDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                          size="xl"
                          step={0.01}
                          onChangeValue={raw =>
                            handleUpdateDiscount(
                              row.id,
                              row.lineDiscountType,
                              Math.max(0, Number(raw) || 0)
                            )
                          }
                          onToggleType={() =>
                            handleUpdateDiscount(
                              row.id,
                              row.lineDiscountType === 'PERCENT' ? 'FIXED' : 'PERCENT',
                              row.lineDiscountValue
                            )
                          }
                          ariaLabel={`خصم ${row.productName}`}
                          title="تبديل نوع الخصم بين نسبة مئوية ومبلغ ثابت"
                          className="rounded-xl"
                          inputClassName="text-xs"
                        />
                      </div>
                    </div>

                    {/* Col 4: Line Net Total & Delete (1 col) */}
                    <div className="lg:col-span-1 flex lg:flex-col items-center justify-between lg:justify-center gap-2 pt-2 lg:pt-0">
                      <div className="text-start lg:text-center">
                        <span className="block text-[10px] text-slate-400 font-bold">الصافي</span>
                        <span className="text-xs font-black text-slate-900 font-mono whitespace-nowrap">
                          {netLine.toFixed(2)} ج
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                        title="حذف السطر"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Anti-Loss Warning Banner if selling below cost */}
                  {isBelowCost && (
                    <div className="mt-2.5 px-3 py-1.5 bg-rose-100/70 border border-rose-300 rounded-xl text-rose-800 text-[11px] font-bold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        ⚠️ تحذير خسارة: سعر البيع ({row.unitPrice.toFixed(2)} ج) أقل من سعر التكلفة WAC ({row.secondaryPrice?.toFixed(2)} ج)! ستخسر {(row.secondaryPrice! - row.unitPrice).toFixed(2)} ج في كل قطعة!
                      </span>
                    </div>
                  )}

                  {/* Summary row for item breakdown */}
                  <div className="mt-2 pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between text-[10px] text-slate-500 font-mono">
                    <div className="flex items-center gap-2">
                      <span>إجمالي القطع: {row.totalPieces} قطعة</span>
                      <span>•</span>
                      <span>سعر الكرتونة: {row.cartonPrice.toFixed(2)} ج</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Bottom inline action: keeps row creation right under the last line / thumb zone */}
          <div className="scroll-mb-40 pt-1">
            <button
              type="button"
              onClick={handleAddRow}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              <Plus aria-hidden="true" className="h-5 w-5" />
              <span>إضافة سطر جديد</span>
            </button>
          </div>
        </div>

        {/* Section 3: Centralized Financial Summary & Invoice Discounts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Notes & Extra settings (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 pb-2 border-b border-slate-100 flex items-center gap-2">
                <Tag className="w-4 h-4 text-indigo-600" />
                <span>الخصومات الإضافية والضرائب والملاحظات</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    خصم عام على إجمالي الفاتورة (موزع تناسبياً)
                  </label>
                  <DiscountInput
                    value={invoiceDiscountValue || ''}
                    type={invoiceDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                    size="lg"
                    fullWidth
                    step={0.01}
                    onChangeValue={raw => setInvoiceDiscountValue(Math.max(0, Number(raw) || 0))}
                    onToggleType={() =>
                      setInvoiceDiscountType(prev => (prev === 'PERCENT' ? 'FIXED' : 'PERCENT'))
                    }
                    ariaLabel="خصم عام على إجمالي الفاتورة"
                    className="rounded-xl"
                  />
                </div>

                {invoiceType === 'sales' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      مصاريف شحن ونقل إضافية
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={extraCharges || ''}
                      onChange={e => setExtraCharges(Math.max(0, Number(e.target.value)))}
                      placeholder="0.00"
                      className="w-full h-11 px-3 text-xs font-bold text-slate-900 border border-slate-200 rounded-xl bg-white focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات الفاتورة والشروط
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="اكتب أي ملاحظات أو شروط خاصة بالفاتورة..."
                  className="w-full p-3 text-xs text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:outline-hidden resize-none"
                />
              </div>
            </div>

            {/* Payment Settlement Box */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span>طريقة السداد</span>
                </span>
                <span className="font-mono text-xs font-bold text-slate-900">
                  صافي الفاتورة: {totals.totalPayable.toFixed(2)} ج.م
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPartialPayment(false);
                    setPaymentMethod('cash');
                    setPaidAmount(totals.totalPayable);
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-center transition cursor-pointer ${
                    paymentMethod === 'cash' && !isPartialPayment
                      ? 'bg-emerald-600 border-emerald-600 text-white font-bold shadow-xs'
                      : 'border-slate-200 text-slate-700 font-medium hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-xs">نقدي بالكامل</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPartialPayment(false);
                    setPaymentMethod('credit');
                    setPaidAmount(0);
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-center transition cursor-pointer ${
                    paymentMethod === 'credit' && effectivePaidAmount === 0
                      ? 'bg-amber-600 border-amber-600 text-white font-bold shadow-xs'
                      : 'border-slate-200 text-slate-700 font-medium hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-xs">آجل بالكامل</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('cash');
                    setIsPartialPayment(true);
                    setPaidAmount('');
                  }}
                  className={`py-2 px-2.5 rounded-xl border text-center transition cursor-pointer ${
                    isPartialPayment
                      ? 'bg-indigo-600 border-indigo-600 text-white font-bold shadow-xs'
                      : 'border-slate-200 text-slate-700 font-medium hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-xs">سداد جزئي</span>
                </button>
              </div>

              {/* Show partial inputs only when partial is active */}
              {isPartialPayment && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 animate-in fade-in">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      المدفوع نقداً الآن (ج.م)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={e => setPaidAmount(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder={totals.totalPayable.toFixed(2)}
                      className="w-full h-10 px-3 font-mono text-base sm:text-xs font-bold text-slate-900 border border-slate-200 rounded-xl focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      المتبقي على الحساب (آجل)
                    </label>
                    <div className="w-full h-10 px-3 flex items-center justify-between font-mono text-xs font-bold rounded-xl bg-slate-50 border border-slate-200 text-slate-800">
                      <span>المتبقي:</span>
                      <span className="text-amber-700">
                        {remainingBalance.toFixed(2)} ج.م
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* KPI Calculation Totals Box (5 cols) */}
          <div className="lg:col-span-5">
            <div className="bg-slate-900 text-white p-6 rounded-3xl shadow-xl space-y-5 sticky top-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <span className="text-xs font-bold text-indigo-300">
                  {invoiceType === 'purchase'
                    ? 'الخلاصة المالية للشراء والتكلفة'
                    : 'الخلاصة المالية للمبيعات والأرباح'}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {rows.filter(r => r.productId).length} أصناف
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>إجمالي السطور قبل الخصم:</span>
                  <span className="font-mono font-bold">{totals.grossTotal.toFixed(2)} ج</span>
                </div>

                <div className="flex justify-between text-rose-300">
                  <span>إجمالي خصومات السطور:</span>
                  <span className="font-mono font-bold">- {totals.totalLineDiscounts.toFixed(2)} ج</span>
                </div>

                {totals.invoiceDiscountAmount > 0 && (
                  <div className="flex justify-between text-rose-300">
                    <span>خصم عام على الفاتورة:</span>
                    <span className="font-mono font-bold">- {totals.invoiceDiscountAmount.toFixed(2)} ج</span>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-800 flex justify-between text-base font-black text-white">
                  <span>صافي الفاتورة الإجمالي:</span>
                  <span className="font-mono text-emerald-400">
                    {totals.totalPayable.toFixed(2)} ج.م
                  </span>
                </div>
              </div>

              {/* Profit & Margin Analytics */}
              <div className="p-4 bg-slate-800/80 rounded-2xl border border-slate-700 space-y-2.5">
                {invoiceType === 'purchase' ? (
                  <>
                    <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                      <span className="flex items-center gap-1.5 text-indigo-300">
                        <TrendingUp className="w-4 h-4" />
                        <span>قيمة البيع المتوقعة:</span>
                      </span>
                      <span className="font-mono">{totals.expectedRevenue.toFixed(2)} ج</span>
                    </div>
                    <div className="flex items-center justify-between text-xs font-black text-emerald-400">
                      <span>الربح الإجمالي المتوقع:</span>
                      <span className="font-mono">{totals.expectedProfit.toFixed(2)} ج</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span>هامش الربح المتوقع:</span>
                      <span className="font-bold text-emerald-400">{totals.expectedMargin.toFixed(1)}%</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                      <span>تكلفة البضاعة المباعة (COGS):</span>
                      <span className="font-mono">{totals.totalCOGS.toFixed(2)} ج</span>
                    </div>
                    <div className="flex items-center justify-between text-xs font-black text-emerald-400">
                      <span>صافي الربح الفعلي:</span>
                      <span className="font-mono">{totals.actualGrossProfit.toFixed(2)} ج</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span>نسبة الربحية (Margin):</span>
                      <span
                        className={`font-bold ${
                          totals.actualMargin >= 10
                            ? 'text-emerald-400'
                            : totals.actualMargin > 0
                            ? 'text-amber-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {totals.actualMargin.toFixed(1)}%
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 space-y-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`w-full py-3.5 px-4 rounded-xl text-xs font-black shadow-lg transition flex items-center justify-center gap-2 cursor-pointer ${
                    invoiceType === 'purchase'
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                  } disabled:opacity-50`}
                >
                  <CheckCircle2 className="w-5 h-5" />
                  <span>
                    {isSubmitting
                      ? 'جاري حفظ واعتماد الفاتورة...'
                      : invoiceType === 'purchase'
                      ? 'اعتماد الفاتورة وتوريد البضاعة للمخزن'
                      : 'اعتماد الفاتورة وصرف البضاعة للعميل'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </PageContainer>
  );
};
