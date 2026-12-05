import { parseBarcode } from '../utils/barcodeParser';
import { ReceiptExpiryFields } from '../components/common/ReceiptExpiryFields';
import { DiscountInput } from '../components/common/DiscountInput';
import { useScannerWorkflow } from '../utils/useScannerWorkflow';
import { beginNewScannedProduct } from '../utils/barcodeWorkflow';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import {
  PackagePlus,
  Plus,
  Trash2,
  Printer,
  Boxes,
  Building2,
  Calendar,
  Receipt,
  Sparkles,
  Search,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  X,
  CreditCard,
  DollarSign,
  Tag,
  Eye,
  Download,
  Camera,
  Barcode,
  FileText,
} from 'lucide-react';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { SearchableCompanySelect } from '../components/common/SearchableCompanySelect';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { QuickProductModal } from '../components/common/QuickProductModal';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import {
  calculatePackagePurchase,
  distributeInvoiceDiscountProRata,
  roundMoney,
  PurchaseLineCalculationInput,
  PurchaseQuantityMode,
} from '../utils/financialEngine';
import { generateInvoiceNumber } from '../utils/invoice';
import { exportReportPdf, printInvoicePdf } from '../utils/pdfExport';
import { PurchaseInvoice, Product } from '../types/inventory';
import * as XLSX from 'xlsx';

interface GoodsReceiptRow {
  id: string;
  productId: string;
  productName: string;
  barcode?: string;
  expiryDate?: string;
  batchNumber?: string;
  purchaseMode: PurchaseQuantityMode;
  cartonsCount: number;
  piecesPerCarton: number;
  piecesCount: number;
  cartonPrice: number;
  piecePrice: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  catalogSalePrice?: number | '';
  isCustomNew: boolean;
}

const createEmptyRow = (suffix: number | string): GoodsReceiptRow => ({
  id: `rcv-${Date.now()}-${suffix}`,
  productId: '',
  productName: '',
  barcode: '',
  purchaseMode: 'cartons',
  cartonsCount: 0,
  piecesPerCarton: 0,
  piecesCount: 0,
  cartonPrice: 0,
  piecePrice: 0,
  lineDiscountType: 'FIXED',
  lineDiscountValue: 0,
  isCustomNew: false,
});

export const StockInPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    lookupBarcode,
    companies: registeredCompanies,
    suppliers,
    purchaseInvoices,
    createPurchaseInvoice,
    addCompany,
    showToast,
    refreshData,
  } = useInventory();
  const { navigate } = useRouter();

  const companies = useMemo(() => [
    ...registeredCompanies,
    ...suppliers.filter(s=>!registeredCompanies.some(c=>c.name.trim().toLowerCase()===s.name.trim().toLowerCase())).map(s=>({id:s.id,name:s.name,type:'distributor' as const,country:s.city || '',createdAt:''}))
  ],[registeredCompanies,suppliers]);

  // Active view: 'new_receipt' or 'history'
  const [activeTab, setActiveTab] = useState<'new_receipt' | 'history'>('new_receipt');

  // Selected company for the invoice
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(
    new URLSearchParams(window.location.search).get('supplier') || companies[0]?.id || ''
  );
  const selectedCompany = useMemo(
    () => (companies ?? []).find(c => c.id === selectedCompanyId) || (companies ?? [])[0],
    [companies, selectedCompanyId]
  );

  // Invoice Meta
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => generateInvoiceNumber());
  const [invoiceDate, setInvoiceDate] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [invoiceNotes, setInvoiceNotes] = useState<string>('توريد واستلام بضاعة جديدة');
  const [generalInvoiceDiscountType, setGeneralInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('FIXED');
  const [generalInvoiceDiscountValue, setGeneralInvoiceDiscountValue] = useState<number>(0);

  // New Company Modal State
  const [isNewCompanyOpen, setIsNewCompanyOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyCategory, setNewCompanyCategory] = useState('سلع استهلاكية ومواد غذائية');

  const handleOpenNewCompanyModal = (initialName?: string) => {
    if (initialName && typeof initialName === 'string') {
      setNewCompanyName(initialName.trim());
    }
    setIsNewCompanyOpen(true);
  };

  // Viewing Saved Invoice Modal
  const [viewingInvoice, setViewingInvoice] = useState<PurchaseInvoice | null>(null);

  // Search in History
  const [historySearch, setHistorySearch] = useState('');
  const [historyCompanyFilter, setHistoryCompanyFilter] = useState('');

  // Goods Rows
  const [rows, setRows] = useState<GoodsReceiptRow[]>([createEmptyRow(1)]);
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const addRowFooterRef = React.useRef<HTMLDivElement>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [activeScanningRowId, setActiveScanningRowId] = useState<string | null>(null);
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  const handleProductCreated = (newProd: Product) => {
    setIsQuickProductModalOpen(false);
    const emptyRow = rows.find(r => !r.productId && !r.productName);
    const targetId = emptyRow ? emptyRow.id : `rcv-${Date.now()}-${rows.length + 1}`;
    if (!emptyRow) {
      setRows(prev => [...prev, { ...createEmptyRow(prev.length + 1), id: targetId }]);
    }
    setTimeout(() => {
      handleSelectProduct(targetId, newProd);
      showToast(`تمت إضافة «${newProd.name}» إلى الفاتورة بنجاح`);
    }, 40);
  };

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        const fakeFormEvent = { preventDefault: () => {} } as React.FormEvent;
        handleSubmitInvoice(fakeFormEvent);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rows, selectedCompanyId, invoiceNumber, invoiceDate, paymentStatus, paidAmount, generalInvoiceDiscountType, generalInvoiceDiscountValue]);

  // Row update helper (all values stay as entered; the financial engine resolves the mode)
  const updateRow = (id: string, updates: Partial<GoodsReceiptRow>) => {
    setRows(prev => prev.map(row => (row.id === id ? { ...row, ...updates } : row)));
  };

  // Add blank row
  const addRow = () => {
    const newRow = createEmptyRow(`${rows.length + 1}-${crypto.randomUUID()}`);
    setRows(prev => [...prev, newRow]);
    setFocusRowId(newRow.id);
  };

  React.useEffect(() => {
    if (!focusRowId) return;
    const frame = requestAnimationFrame(() => {
      addRowFooterRef.current?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'nearest',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRowId, rows.length]);

  // Remove row
  const removeRow = (id: string) => {
    if (rows.length <= 1) {
      setRows([createEmptyRow(1)]);
      return;
    }
    setRows(prev => prev.filter(r => r.id !== id));
  };

  // Select existing product
  const handleSelectProduct = (rowId: string, product: Product) => {
    const pack = Math.max(0, Math.floor(Number(product.piecesPerCarton) || 0));
    const unitCost = Number(product.costPrice) || 0;

    updateRow(rowId, {
      productId: product.id,
      productName: product.name,
      barcode: product.barcode || '',
      // Reset quantities when the product changes. Keeping the previous
      // row's cartons/pieces against a different pack size silently multiplied
      // the received stock.
      purchaseMode: pack > 1 ? 'cartons' : 'pieces',
      cartonsCount: 0,
      piecesCount: 0,
      piecesPerCarton: pack,
      cartonPrice: pack > 0 ? roundMoney(unitCost * pack) : 0,
      piecePrice: unitCost,
      lineDiscountType: 'FIXED',
      lineDiscountValue: 0,
      catalogSalePrice: '',
      isCustomNew: false,
    });
  };

  // Handle custom name entry
  const handleCustomProductName = (rowId: string, customName: string) => {
    updateRow(rowId, {
      productId: '',
      productName: customName,
      isCustomNew: true,
    });
  };

  // Handle scanned barcode from camera scanner
  const handleCameraScanSuccess = async (rawCode: string, targetScanningRowId = activeScanningRowId) => {
    setIsScannerOpen(false);
    const parsed=parseBarcode(rawCode);
    const cleanCode = parsed.primaryCode || rawCode.trim();
    if (!cleanCode) return;

    const lookup=await lookupBarcode(rawCode);if(lookup.error){showToast(lookup.message || 'تعذر البحث','error');return;}const matched=lookup.product;
    if(!matched){beginNewScannedProduct(rawCode,navigate);return;}
    const metadata={...(parsed.gs1Data?.expirationDate?{expiryDate:parsed.gs1Data.expirationDate}:{}),...(parsed.gs1Data?.batchNumber?{batchNumber:parsed.gs1Data.batchNumber}:{})};
    if (targetScanningRowId) {
      if (matched) {
        handleSelectProduct(targetScanningRowId, matched);
        updateRow(targetScanningRowId, { barcode: cleanCode, ...metadata });
        showToast(`تم التعرف على الصنف «${matched.name}» بالباركود بنجاح`);
      } else {
        updateRow(targetScanningRowId, {
          barcode: cleanCode,
          isCustomNew: true,
        });
        showToast(`تم مسح الباركود «${cleanCode}» - أدخل اسم الصنف الجديد وتفاصيله`, 'info');
      }
      setActiveScanningRowId(null);
    } else {
      // Global scan from the items panel header
      const emptyRow = rows.find(r => !r.productId && !r.productName.trim());
      const targetId = emptyRow ? emptyRow.id : `rcv-${Date.now()}-${rows.length + 1}`;
      if (!emptyRow) {
        setRows(prev => [...prev, { ...createEmptyRow(prev.length + 1), id: targetId }]);
      }
      setTimeout(() => {
        if (matched) {
          handleSelectProduct(targetId, matched);
          updateRow(targetId, { barcode: cleanCode, ...metadata });
          showToast(`تم إدراج «${matched.name}» في الفاتورة بالباركود`);
        } else {
          updateRow(targetId, { barcode: cleanCode, isCustomNew: true });
          showToast(`تم مسح باركود جديد «${cleanCode}» - اكتب اسم الصنف وحدد تكلفته`, 'info');
        }
      }, 30);
    }
  };

  useScannerWorkflow({rows,selectedCompanyId,invoiceNumber,invoiceDate,paymentStatus,invoiceNotes,generalInvoiceDiscountType,generalInvoiceDiscountValue,activeScanningRowId},draft=>{setRows(draft.rows);setSelectedCompanyId(draft.selectedCompanyId);setInvoiceNumber(draft.invoiceNumber);setInvoiceDate(draft.invoiceDate);setPaymentStatus(draft.paymentStatus);setInvoiceNotes(draft.invoiceNotes);setGeneralInvoiceDiscountType(draft.generalInvoiceDiscountType);setGeneralInvoiceDiscountValue(draft.generalInvoiceDiscountValue);setActiveScanningRowId(draft.activeScanningRowId);},products,product=>{
    const empty=rows.find(row=>!row.productId && !row.productName);const id=activeScanningRowId || empty?.id || `rcv-${Date.now()}`;
    if(!rows.some(row=>row.id===id))setRows(prev=>[...prev,{...createEmptyRow(id),id}]);
    window.setTimeout(()=>handleSelectProduct(id,product),0);
  });

  // Resolve each row as package (cartons) or single unit, with automatic fallback.
  const rowPurchases = useMemo(
    () =>
      rows.map(r =>
        calculatePackagePurchase({
          mode: r.purchaseMode,
          cartons: r.cartonsCount,
          unitsPerCarton: r.piecesPerCarton,
          cartonPrice: r.cartonPrice,
          pieces: r.piecesCount,
          unitPrice: r.piecePrice,
        })
      ),
    [rows]
  );

  // Mathematical Calculations using the Financial Engine
  const invoiceCalculation = useMemo(() => {
    const calculationInputs: PurchaseLineCalculationInput[] = rows.map((r, idx) => {
      const purchase = rowPurchases[idx];
      return {
        productId: r.productId,
        productName: r.productName,
        piecesPerCarton: purchase.unitsPerCarton,
        cartonsCount: purchase.cartons,
        loosePiecesCount: 0,
        totalPieces: purchase.totalUnits,
        baseUnitPrice: purchase.unitCost,
        grossLineTotalOverride: purchase.totalPrice,
        lineDiscountType: r.lineDiscountType,
        lineDiscountValue: r.lineDiscountValue,
      };
    });

    return distributeInvoiceDiscountProRata(
      calculationInputs,
      generalInvoiceDiscountType,
      generalInvoiceDiscountValue
    );
  }, [rows, rowPurchases, generalInvoiceDiscountType, generalInvoiceDiscountValue]);


  // Submit Goods Receipt Invoice
  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (rows.length === 0) {
      setErrorMessage('من فضلك أضف صنفاً واحداً على الأقل لاستلامه');
      return;
    }

    const companyName = selectedCompany?.name || 'مورد عام';

    // Verify all rows have names and valid quantities
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const purchase = rowPurchases[i];
      if (!r.productName.trim() && !r.productId) {
        setErrorMessage(`من فضلك اكتب اسم البضاعة أو اختر الصنف في السطر رقم (${i + 1})`);
        return;
      }
      if (purchase.totalUnits <= 0) {
        setErrorMessage(
          r.purchaseMode === 'cartons'
            ? `السطر (${i + 1}): أدخل عدد الكراتين وسعة الكرتونة وسعرها، أو أدخل الكمية بالقطع`
            : `الكمية المستلمة في السطر (${i + 1}) يجب أن تكون أكبر من الصفر`
        );
        return;
      }
      if (purchase.totalUnits > 0 && purchase.unitCost <= 0) {
        setErrorMessage(
          r.purchaseMode === 'cartons'
            ? `السطر (${i + 1}): أدخل سعر الكرتونة لحساب تكلفة القطعة`
            : `السطر (${i + 1}): أدخل سعر القطعة لحساب إجمالي السطر`
        );
        return;
      }
    }

    // Partial payment validation on submit
    if (paymentStatus === 'partial') {
      const paid = typeof paidAmount === 'number' ? paidAmount : 0;
      if (paid <= 0) {
        setErrorMessage('يرجى إدخال المبلغ المدفوع للسداد الجزئي (أكبر من صفر)');
        showToast('يرجى إدخال المبلغ المدفوع للسداد الجزئي (أكبر من صفر)', 'error');
        return;
      }
      if (paid >= invoiceCalculation.finalNetTotal) {
        setErrorMessage('المبلغ المدفوع يجب أن يكون أقل من صافي الفاتورة، أو اختر «نقداً بالكامل»');
        showToast('المبلغ المدفوع يجب أن يكون أقل من صافي الفاتورة، أو اختر «نقداً بالكامل»', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const effectivePaid =
        paymentStatus === 'paid'
          ? invoiceCalculation.finalNetTotal
          : paymentStatus === 'credit'
          ? 0
          : (typeof paidAmount === 'number' ? paidAmount : 0);

      const payload = {
        invoiceNumber: invoiceNumber.trim() || generateInvoiceNumber(),
        supplierName: companyName,
        supplierId: (suppliers ?? []).find(s=>s.id===selectedCompany?.id || s.name===selectedCompany?.name)?.id || selectedCompany?.id,
        date: invoiceDate,
        paymentStatus,
        initialPaidAmount: effectivePaid,
        amountPaid: effectivePaid,
        paidAmount: effectivePaid,
        remainingAmount:
          paymentStatus === 'paid'
            ? 0
            : paymentStatus === 'credit'
            ? invoiceCalculation.finalNetTotal
            : Math.max(0, invoiceCalculation.finalNetTotal - effectivePaid),
        notes: invoiceNotes.trim(),
        invoiceDiscountType: generalInvoiceDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
        invoiceDiscountValue: generalInvoiceDiscountValue,
        items: rows.map((r, idx) => {
          const calcLine = invoiceCalculation.lines[idx];
          const purchase = rowPurchases[idx];
          return {
            productId: r.productId || undefined,
            productName: r.productName.trim(),
            barcode: r.barcode?.trim() || undefined,
            expiryDate:r.expiryDate || undefined,
            batchNumber:r.batchNumber?.trim() || undefined,
            quantityMode: purchase.mode,
            cartons: purchase.mode === 'cartons' ? purchase.cartons : 0,
            piecesPerCarton: purchase.unitsPerCarton,
            cartonPrice: purchase.mode === 'cartons' ? purchase.cartonPrice : 0,
            pieces: purchase.totalUnits,
            quantity: purchase.totalUnits,
            catalogSalePrice: typeof r.catalogSalePrice === 'number' ? r.catalogSalePrice : undefined,
            unitCost: purchase.unitCost,
            originalUnitPrice: purchase.unitCost,
            discountType: r.lineDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
            discountValue: r.lineDiscountValue,
            discountPercentage: calcLine?.lineDiscountPercent ?? 0,
            subtotalGross: calcLine?.grossLineTotal || purchase.totalPrice,
            subtotalNet: calcLine?.finalNetLineTotal || purchase.totalPrice,
          };
        }),
        performedBy: currentUser?.fullName || 'مدير المخزن',
      };

      const res = await createPurchaseInvoice(payload as any);
      if (res.success && res.invoice) {
        showToast(
          `تم استلام البضاعة وتوثيق الفاتورة «${res.invoice.invoiceNumber}» بنجاح وتحديث أرصدة المخزن!`
        );
        setViewingInvoice(res.invoice);
        // Reset form
        setInvoiceNumber(generateInvoiceNumber());
        setGeneralInvoiceDiscountType('FIXED');
        setGeneralInvoiceDiscountValue(0);
        setPaidAmount(0);
        setPaymentStatus('paid');
        setRows([createEmptyRow(1)]);
        await refreshData();
      } else {
        setErrorMessage(res.error || 'حدث خطأ في حفظ وتأكيد الفاتورة');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'حدث خطأ غير متوقع');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filtered History Invoices
  const filteredInvoices = useMemo(() => {
    return purchaseInvoices.filter(inv => {
      const matchComp = historyCompanyFilter
        ? inv.supplierName === historyCompanyFilter
        : true;
      const q = historySearch.trim().toLowerCase();
      const matchSearch = q
        ? inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.supplierName.toLowerCase().includes(q) ||
          inv.items.some(it => it.productName.toLowerCase().includes(q))
        : true;
      return matchComp && matchSearch;
    });
  }, [purchaseInvoices, historyCompanyFilter, historySearch]);

  // Export History to Excel
  const handleExportHistoryExcel = () => {
    const data = filteredInvoices.map((inv, idx) => ({
      م: idx + 1,
      'رقم الفاتورة': inv.invoiceNumber,
      'تاريخ الاستلام': inv.date?.slice(0, 10),
      'الشركة / المورد': inv.supplierName,
      'عدد الأصناف': inv.itemsCount || inv.items.length,
      'إجمالي القطع': inv.totalPieces,
      'الإجمالي قبل الخصم': inv.totalGross,
      'إجمالي الخصومات': inv.totalDiscounts,
      'الصافي المطلوب سداده': inv.netTotal,
      'حالة السداد':
        inv.paymentStatus === 'paid'
          ? 'نقداً (مدفوع)'
          : inv.paymentStatus === 'credit'
          ? 'آجل'
          : 'جزئي',
      المسؤول: inv.performedBy,
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'فواتير استلام البضاعة');
    XLSX.writeFile(wb, `فواتير_استلام_البضاعة_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('تم تصدير سجل فواتير الاستلام إلى Excel بنجاح');
  };

  // Export history using the adaptive wide profile.
  const handleExportHistoryPdf = async () => {
    if (filteredInvoices.length === 0) {
      showToast('لا توجد فواتير استلام مطابقة للتصدير', 'error');
      return;
    }

    setIsExportingPdf(true);
    try {
      const money = (value: number) =>
        Number(value || 0).toLocaleString('ar-EG-u-nu-latn', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });

      const totalPieces = filteredInvoices.reduce((sum, inv) => sum + (inv.totalPieces || 0), 0);
      const totalNet = filteredInvoices.reduce((sum, inv) => sum + (inv.netTotal || 0), 0);
      const exportDate = new Date().toISOString().slice(0, 10);

      await exportReportPdf(
        {
          title: 'سجل فواتير استلام وتوريد البضاعة',
          subtitle: 'كشف رسمي معتمد لفواتير التوريد والاستلام',
          documentNumber: `RECEIPTS-${exportDate}`,
          profile: 'AUTO_WIDE',
          summaryStats: [
            { label: 'عدد الفواتير', value: filteredInvoices.length },
            { label: 'إجمالي القطع المستلمة', value: totalPieces.toLocaleString('ar-EG-u-nu-latn') },
            { label: 'إجمالي الصافي', value: `${money(totalNet)} ج.م` },
          ],
          columns: [
            { header: 'رقم الفاتورة', key: 'invoiceNumber' },
            {
              header: 'تاريخ الاستلام',
              key: 'date',
              align: 'center',
              formatValue: value =>
                value ? new Date(value).toLocaleDateString('ar-EG-u-nu-latn') : '—',
            },
            { header: 'الشركة / المورد', key: 'supplierName' },
            {
              header: 'عدد الأصناف',
              key: 'itemsCount',
              align: 'center',
              formatValue: (_value, row) => `${row.itemsCount || row.items?.length || 0}`,
            },
            {
              header: 'إجمالي القطع',
              key: 'totalPieces',
              align: 'center',
              formatValue: value => Number(value || 0).toLocaleString('ar-EG-u-nu-latn'),
            },
            {
              header: 'قبل الخصم',
              key: 'totalGross',
              align: 'center',
              formatValue: value => `${money(Number(value || 0))} ج`,
            },
            {
              header: 'الخصومات',
              key: 'totalDiscounts',
              align: 'center',
              formatValue: value => `${money(Number(value || 0))} ج`,
            },
            {
              header: 'الصافي',
              key: 'netTotal',
              align: 'center',
              formatValue: value => `${money(Number(value || 0))} ج`,
            },
            {
              header: 'حالة السداد',
              key: 'paymentStatus',
              align: 'center',
              formatValue: value =>
                value === 'paid' ? 'نقداً (مدفوع)' : value === 'credit' ? 'آجل' : 'سداد جزئي',
            },
          ],
          data: filteredInvoices,
          notes: `عدد السجلات المطابقة للتصفية: ${filteredInvoices.length} — تم التصدير بواسطة ${currentUser?.fullName || 'مدير المخزن'}`,
          signatures: [
            { role: 'المسؤول عن إعداد كشف الفواتير' },
            { role: 'اعتماد أمين المستودع والإدارة' },
          ],
        },
        `سجل_فواتير_الاستلام_${exportDate}.pdf`
      );

      showToast('تم تصدير سجل فواتير الاستلام إلى PDF بنجاح');
    } catch (err) {
      console.error('Purchase history PDF export failed:', err);
      showToast('تعذر تصدير ملف PDF، يرجى المحاولة مرة أخرى', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Export a single saved goods receipt using the business-document profile.
  const handleExportInvoicePdf = async (invoice: PurchaseInvoice) => {
    setIsExportingPdf(true);
    try {
      const money = (value: number) =>
        Number(value || 0).toLocaleString('ar-EG-u-nu-latn', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });

      await exportReportPdf(
        {
          title: `فاتورة استلام وتوريد رقم ${invoice.invoiceNumber}`,
          subtitle: 'إيصال استلام بضاعة وتوريد رسمي',
          documentNumber: invoice.invoiceNumber,
          date: invoice.date
            ? new Date(invoice.date).toLocaleDateString('ar-EG-u-nu-latn', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : undefined,
          partyName: invoice.supplierName,
          partyLabel: 'شركة التوريد / المورد',
          profile: 'STANDARD_WIDE',
          summaryStats: [
            {
              label: 'إجمالي القطع',
              value: Number(invoice.totalPieces || 0).toLocaleString('ar-EG-u-nu-latn'),
            },
            {
              label: 'الإجمالي قبل الخصم',
              value: `${money(invoice.totalGross || 0)} ج.م`,
            },
            {
              label: 'إجمالي الخصومات',
              value: `${money(invoice.totalDiscounts || 0)} ج.م`,
            },
            {
              label: 'الصافي النهائي',
              value: `${money(invoice.netTotal || 0)} ج.م`,
            },
          ],
          columns: [
            { header: 'اسم الصنف', key: 'productName' },
            { header: 'الكمية المستلمة', key: 'quantityLabel', align: 'center' },
            {
              header: 'سعر الشراء للوحدة',
              key: 'unitCost',
              align: 'center',
              formatValue: value => `${money(Number(value || 0))} ج`,
            },
            { header: 'الخصم', key: 'discountLabel', align: 'center' },
            {
              header: 'الصافي',
              key: 'subtotalNet',
              align: 'center',
              formatValue: value => `${money(Number(value || 0))} ج`,
            },
          ],
          data: invoice.items.map(item => ({
            productName: item.productName,
            quantityLabel:
              item.quantityMode === 'cartons' && item.cartons > 0
                ? `${item.cartons} كرتونة × ${item.piecesPerCarton || 1} = ${item.quantity ?? item.pieces} ${item.unit || 'قطعة'}`
                : `${item.quantity ?? item.pieces} ${item.unit || 'قطعة'}`,
            unitCost: item.unitCost,
            discountLabel: `${item.discountValue || 0}%`,
            subtotalNet:
              item.subtotalNet ||
              (item.quantity ?? item.pieces) * (item.unitCost || 0),
          })),
          notes: `حالة السداد: ${
            invoice.paymentStatus === 'paid'
              ? 'نقداً (مدفوع)'
              : invoice.paymentStatus === 'credit'
              ? 'آجل'
              : 'سداد جزئي'
          } — المسؤول: ${invoice.performedBy || 'مدير المخزن'}`,
          signatures: [
            { role: 'المستلم / أمين المستودع' },
            { role: 'اعتماد الإدارة' },
          ],
        },
        `فاتورة_استلام_${invoice.invoiceNumber}.pdf`
      );

      showToast('تم تصدير الفاتورة إلى PDF بنجاح');
    } catch (err) {
      console.error('Purchase invoice PDF export failed:', err);
      showToast('تعذر تصدير الفاتورة PDF، يرجى المحاولة مرة أخرى', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <PageContainer>
      {/* Top Banner Header */}
      <PageHeader
        title="استلام وتوريد بضاعة"
        actions={
          <div className="flex items-center gap-1.5 bg-surface-muted p-1 rounded-xl border border-border-default shrink-0 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('new_receipt')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'new_receipt'
                  ? 'bg-white text-info shadow-xs border border-border-default'
                  : 'text-text-muted hover:text-text-heading'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إنشاء فاتورة استلام</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-info shadow-xs border border-border-default'
                  : 'text-text-muted hover:text-text-heading'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>سجل الفواتير ({purchaseInvoices.length})</span>
            </button>
          </div>
        }
      />

      {/* ========================================================= */}
      {/* VIEW 1: CREATE NEW GOODS RECEIPT INVOICE                  */}
      {/* ========================================================= */}
      {activeTab === 'new_receipt' && (
        <form onSubmit={handleSubmitInvoice} className="space-y-4">
          {errorMessage && (
            <div className="p-4 bg-danger-bg border border-danger/20 rounded-xl text-danger-text text-xs font-bold flex items-center gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 text-danger-text" />
              <span>{errorMessage}</span>
            </div>
          )}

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

          {/* Section 1: One-Line Smart Header Bar */}
          <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 text-xs">
              <div className="flex-1 min-w-[220px]">
                <SearchableCompanySelect
                  companies={companies}
                  selectedCompanyId={selectedCompanyId}
                  onSelectCompany={c => setSelectedCompanyId(c.id)}
                  onAddNewCompany={handleOpenNewCompanyModal}
                  placeholder="الشركة الموردة..."
                  required={true}
                />
              </div>

              <div className="w-full sm:w-44">
                <input
                  type="text"
                  required
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  placeholder="رقم الفاتورة..."
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 focus:bg-white focus:border-indigo-600 focus:outline-hidden"
                />
              </div>

              <div className="w-full sm:w-36">
                <input
                  type="date"
                  required
                  value={invoiceDate}
                  onChange={e => setInvoiceDate(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 focus:bg-white focus:border-indigo-600 focus:outline-hidden"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowNotes(prev => !prev)}
                className={`h-9 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                  showNotes || (invoiceNotes && invoiceNotes !== 'توريد واستلام بضاعة جديدة')
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{invoiceNotes && invoiceNotes !== 'توريد واستلام بضاعة جديدة' ? 'ملاحظة مسجلة' : '+ ملاحظة'}</span>
              </button>
            </div>

            {showNotes && (
              <div className="pt-2 border-t border-slate-100 animate-in fade-in">
                <input
                  type="text"
                  value={invoiceNotes}
                  onChange={e => setInvoiceNotes(e.target.value)}
                  placeholder="أدخل ملاحظات التوريد والشحنة هنا..."
                  className="w-full h-8 px-3 bg-slate-50 focus:bg-white rounded-lg border border-slate-200 text-xs text-slate-800 focus:border-indigo-600 focus:outline-hidden"
                />
              </div>
            )}
          </div>

          {/* Section 2: Items Grid */}
          <div className="bg-white rounded-2xl border border-border-default shadow-xs overflow-hidden">
            <div className="p-4 bg-surface-muted border-b border-border-default flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-info inline-block" />
                <span className="font-bold text-xs text-text-heading">
                  جدول البضاعة المستلمة
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsQuickProductModalOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>صنف جديد</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveScanningRowId(null);
                    setIsScannerOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs active:scale-95"
                  title="مسح باركود البضاعة بالكاميرا وإدراجها فوراً"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>مسح باركود بالكاميرا</span>
                </button>

              </div>
            </div>

            <div className="@container p-3 space-y-3 pb-8 sm:p-4">
              {rows.map((row, idx) => {
                const calcLine = invoiceCalculation.lines[idx];
                const purchase = rowPurchases[idx];
                const netUnitCost = calcLine?.finalNetUnitPrice || purchase.unitCost;
                const lineTotal = calcLine?.finalNetLineTotal || purchase.totalPrice;
                const isCartonMode = row.purchaseMode === 'cartons';
                const baseUnit =
                  (products ?? []).find(p => p.id === row.productId)?.unit || 'قطعة';

                return (
                  <div
                    key={row.id}
                    className="p-3.5 bg-white rounded-2xl border border-border-default shadow-xs space-y-3"
                  >
                    {/* Header: Item index, mode tag, and delete button */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border-default">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-info/10 text-info text-xs font-bold font-mono flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-text-heading wrap-anywhere">
                          {row.productName || `صنف #${idx + 1}`}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-info-bg text-info">
                          {isCartonMode ? 'شراء بالكرتونة' : 'شراء بالقطعة'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center transition-colors cursor-pointer"
                          title="حذف هذا السطر"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 @3xl:grid-cols-2">
                      {/* Product Selection with Camera */}
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 min-w-0">
                            <SearchableProductSelect
                              products={products}
                              selectedProductId={row.productId}
                              customProductName={row.isCustomNew ? row.productName : undefined}
                              filterCompany={selectedCompany?.name}
                              allowCustomName={true}
                              onSelectProduct={p => handleSelectProduct(row.id, p)}
                              onCustomProductName={name => handleCustomProductName(row.id, name)}
                              placeholder="ابحث أو اكتب اسم الصنف..."
                              showStockInfo={true}
                              showPriceInfo={true}
                              quickCreateOnEnter={true}
                              autoFocus={focusRowId === row.id}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveScanningRowId(row.id);
                              setIsScannerOpen(true);
                            }}
                            title="مسح باركود هذا الصنف بالكاميرا"
                            className="p-2.5 rounded-xl border border-border-default bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 transition-colors cursor-pointer shrink-0 min-h-[42px] min-w-[42px] flex items-center justify-center shadow-xs"
                          >
                            <Camera className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Barcode input */}
                        <div className="flex items-center gap-1.5 bg-surface-muted px-2.5 py-1.5 rounded-xl border border-border-default">
                          <Barcode className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="text-[10px] font-bold text-slate-500 shrink-0">الباركود:</span>
                          <input
                            type="text"
                            value={row.barcode || ''}
                            onChange={e => updateRow(row.id, { barcode: e.target.value.trim() })}
                            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void handleCameraScanSuccess(e.currentTarget.value,row.id);}}}
                            placeholder="كود الباركود..."
                            className="w-full min-w-0 text-xs font-mono text-slate-800 bg-transparent border-0 focus:outline-hidden"
                            dir="ltr"
                          />
                        </div>

                        <ReceiptExpiryFields row={row} onChange={updates=>updateRow(row.id,updates)} />
                        {/* Custom name input */}
                        {row.isCustomNew && (
                          <div>
                            <input
                              type="text"
                              value={row.productName}
                              onChange={e => updateRow(row.id, { productName: e.target.value })}
                              placeholder="تعديل اسم الصنف الجديد..."
                              className="w-full px-3 py-1.5 text-xs font-bold text-slate-800 bg-amber-50/50 border border-amber-200 rounded-xl focus:outline-hidden"
                            />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 space-y-2">
                        {/* Purchase Mode Toggle */}
                        <div className="flex items-center justify-between p-2 bg-surface-muted rounded-xl border border-border-default">
                          <span className="text-xs font-bold text-text-muted">طريقة الشراء:</span>
                          <div className="inline-flex rounded-lg overflow-hidden border border-border-default">
                            <button
                              type="button"
                              onClick={() => updateRow(row.id, { purchaseMode: 'cartons' })}
                              className={`px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                                row.purchaseMode === 'cartons'
                                  ? 'bg-info text-white'
                                  : 'bg-white text-slate-700'
                              }`}
                            >
                              بالكرتونة
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRow(row.id, { purchaseMode: 'pieces' })}
                              className={`px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                                row.purchaseMode === 'pieces'
                                  ? 'bg-info text-white'
                                  : 'bg-white text-slate-700'
                              }`}
                            >
                              بالقطعة
                            </button>
                          </div>
                        </div>

                        {/* Quantities & Pricing Grid */}
                        <div className="space-y-2">
                          {isCartonMode ? (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-bold text-text-muted mb-1">عدد الكراتين</label>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="0"
                                    value={row.cartonsCount || ''}
                                    onChange={e =>
                                      updateRow(row.id, {
                                        cartonsCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                      })
                                    }
                                    className="w-full h-10 px-2.5 text-center bg-white rounded-xl border border-border-default font-mono text-slate-900 text-sm font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-text-muted mb-1">عبوات بالكرتونة</label>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="0"
                                    value={row.piecesPerCarton || ''}
                                    onChange={e =>
                                      updateRow(row.id, {
                                        piecesPerCarton: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                      })
                                    }
                                    className="w-full h-10 px-2.5 text-center bg-white rounded-xl border border-border-default font-mono text-slate-900 text-sm font-bold"
                                  />
                                </div>
                              </div>
                              <p className="text-[10px] font-bold text-info bg-info-bg rounded-lg px-2 py-1 text-center font-mono">
                                {row.cartonsCount || 0} كرتونة × {row.piecesPerCarton || 0} ={' '}
                                {purchase.totalUnits} {baseUnit}
                                {purchase.unitCost > 0 &&
                                  ` • تكلفة القطعة: ${purchase.unitCost.toFixed(2)} ج`}
                              </p>
                            </div>
                          ) : (
                            <div>
                              <label className="block text-[11px] font-bold text-text-muted mb-1">عدد القطع</label>
                              <input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={row.piecesCount || ''}
                                onChange={e =>
                                  updateRow(row.id, {
                                    piecesCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-10 px-3 text-center bg-white rounded-xl border border-border-default font-mono text-slate-900 text-sm font-bold"
                              />
                            </div>
                          )}

                          <div className="text-center font-mono text-xs font-bold text-info bg-info-bg py-1 rounded-lg">
                            إجمالي الكمية: {purchase.totalUnits} {baseUnit}
                          </div>

                          <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-3">
                            <div>
                              <label className="block text-[11px] font-bold text-text-muted mb-1">
                                {isCartonMode ? 'سعر الكرتونة (ج)' : 'سعر القطعة (ج)'}
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={isCartonMode ? row.cartonPrice || '' : row.piecePrice || ''}
                                onChange={e =>
                                  updateRow(
                                    row.id,
                                    isCartonMode
                                      ? { cartonPrice: Math.max(0, Number(e.target.value)) }
                                      : { piecePrice: Math.max(0, Number(e.target.value)) }
                                  )
                                }
                                className="w-full h-11 px-2.5 bg-white rounded-xl border border-border-default font-mono font-bold text-slate-900 text-sm"
                              />
                              {isCartonMode && (
                                <p className="mt-1 text-[10px] text-text-muted font-mono">
                                  {purchase.unitCost > 0
                                    ? `سعر القطعة = ${purchase.cartonPrice.toFixed(2)} ÷ ${
                                        row.piecesPerCarton || 0
                                      } = ${purchase.unitCost.toFixed(2)} ج`
                                    : 'أدخل سعر الكرتونة لحساب تكلفة القطعة'}
                                </p>
                              )}
                            </div>

                            <label className="min-w-0 text-[11px] font-bold text-text-muted">
                              سعر البيع للقطعة (ج) <span className="font-normal">(اختياري)</span>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.catalogSalePrice ?? ''}
                                onChange={event =>
                                  updateRow(row.id, {
                                    catalogSalePrice: event.target.value === '' ? '' : Math.max(0, Number(event.target.value)),
                                  })
                                }
                                className="mt-1 block h-11 w-full min-w-0 rounded-xl border border-border-default bg-white px-2.5 font-mono text-sm font-bold text-slate-900"
                              />
                            </label>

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
                    </div>

                    {/* Financial Summary Pill */}
                    <div className="p-2.5 bg-surface-muted rounded-xl flex items-center justify-between text-xs font-bold border border-border-default">
                      <div>
                        <span className="text-text-muted block text-[10px]">صافي تكلفة الوحدة:</span>
                        <span className="font-mono text-emerald-700">
                          {netUnitCost > 0 ? `${netUnitCost.toFixed(2)} ج` : '—'}
                        </span>
                      </div>
                      <div className="text-end">
                        <span className="text-text-muted block text-[10px]">إجمالي السطر:</span>
                        <span className="font-mono text-text-heading text-sm">
                          {lineTotal.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} ج
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div ref={addRowFooterRef} className="scroll-mb-40 px-3 pb-4 md:px-4">
              <button
                type="button"
                onClick={addRow}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                <Plus aria-hidden="true" className="h-5 w-5" />
                <span>إضافة سطر بضاعة جديد</span>
              </button>
            </div>

          </div>

          {/* Sticky Settlement Command Bar */}
          <div className="sticky bottom-0 lg:bottom-4 bg-white/95 backdrop-blur border-t lg:border border-slate-200 p-3 sm:p-4 rounded-b-xl lg:rounded-xl shadow-lg z-20">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-start justify-between gap-4">
              {/* Right: Financial Breakdown */}
              <div className="min-w-0 space-y-2">
                <div className="flex items-center flex-wrap gap-3 sm:gap-5 text-xs font-medium">
                  <div className="text-start">
                    <span className="block text-[10px] text-slate-500">الإجمالي قبل الخصم</span>
                    <span className="font-mono font-bold text-slate-800 tabular-nums text-sm">
                      {invoiceCalculation.grossTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      ج.م
                    </span>
                  </div>

                  <div className="text-start">
                    <span className="block text-[10px] text-slate-500">خصم عام</span>
                    <div className="mt-0.5 w-32">
                      <DiscountInput
                        value={generalInvoiceDiscountValue || ''}
                        type={generalInvoiceDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                        fullWidth
                        onChangeValue={raw =>
                          setGeneralInvoiceDiscountValue(Math.max(0, Number(raw) || 0))
                        }
                        onToggleType={() =>
                          setGeneralInvoiceDiscountType(prev => (prev === 'PERCENT' ? 'FIXED' : 'PERCENT'))
                        }
                        ariaLabel="خصم عام على الفاتورة"
                      />
                    </div>
                  </div>

                  <div className="text-start border-s border-slate-200 ps-3 sm:ps-4">
                    <span className="block text-[10px] text-indigo-600 font-bold">صافي المستحق للمورد</span>
                    <span className="font-mono text-xl sm:text-2xl font-bold text-indigo-950 tabular-nums">
                      {invoiceCalculation.finalNetTotal.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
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
                      value={paidAmount}
                      onChange={e => {
                        const val = e.target.value;
                        setPaidAmount(val === '' ? '' : Math.max(0, Number(val)));
                      }}
                      className="w-28 h-10 px-2 bg-white rounded-lg border border-slate-300 font-mono text-xs font-bold text-slate-900 text-center focus:border-indigo-600 focus:outline-hidden"
                    />
                    <span className="text-[11px] font-mono text-amber-700 font-bold whitespace-nowrap">
                      (متبقي:{' '}
                      {Math.max(
                        0,
                        invoiceCalculation.finalNetTotal - (typeof paidAmount === 'number' ? paidAmount : 0)
                      ).toFixed(1)}
                      )
                    </span>
                  </div>
                )}
              </div>

              {/* Left: 3 Segmented Settlement Buttons & Primary Save */}
              <div className="flex items-center flex-wrap gap-2 justify-end">
                <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentStatus('paid');
                          setPaidAmount('');
                    }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      paymentStatus === 'paid'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    نقدي بالكامل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentStatus('credit');
                      setPaidAmount(0);
                    }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      paymentStatus === 'credit'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    آجل بالكامل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentStatus('partial');
                      setPaidAmount('');
                    }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                      paymentStatus === 'partial'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    دفع جزئي
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-11 px-6 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-98"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSubmitting ? 'جاري الحفظ...' : 'تأكيد وحفظ فاتورة الاستلام (Ctrl+Enter)'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      <QuickProductModal
        isOpen={isQuickProductModalOpen}
        onClose={() => setIsQuickProductModalOpen(false)}
        onProductCreated={handleProductCreated}
        invoiceType="purchase"
      />

      {/* ========================================================= */}
      {/* VIEW 2: PREVIOUS GOODS RECEIPT INVOICES HISTORY           */}
      {/* ========================================================= */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-2xl border border-border-default shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 text-text-muted absolute start-3 top-3" />
                <input
                  type="text"
                  placeholder="ابحث برقم الفاتورة، اسم الشركة، أو الصنف..."
                  value={historySearch}
                  onChange={e => setHistorySearch(e.target.value)}
                  className="w-full pe-3 ps-9 py-2 bg-surface-muted rounded-xl border border-border-default text-xs font-medium text-text-heading focus:bg-white focus:border-info focus:outline-hidden"
                />
              </div>

              <select
                value={historyCompanyFilter}
                onChange={e => setHistoryCompanyFilter(e.target.value)}
                className="px-3 py-2 bg-surface-muted rounded-xl border border-border-default text-xs font-medium text-text-heading focus:bg-white focus:border-info focus:outline-hidden"
              >
                <option value="">جميع الشركات</option>
                {companies.map(c => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={handleExportHistoryPdf}
                disabled={isExportingPdf || filteredInvoices.length === 0}
                title="تصدير سجل فواتير الاستلام كملف PDF جاهز للطباعة"
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-surface-muted text-danger-text border border-border-default rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className={`w-3.5 h-3.5 ${isExportingPdf ? 'animate-bounce' : ''}`} />
                <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}</span>
              </button>

              <button
                type="button"
                onClick={handleExportHistoryExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-surface-muted text-text-heading border border-border-default rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-success-text" />
                <span>تصدير Excel</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('new_receipt')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-info hover:bg-info-text text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ إنشاء فاتورة جديدة</span>
              </button>
            </div>
          </div>

          {/* History Invoices Table */}
          <div className="bg-white rounded-2xl border border-border-default shadow-xs overflow-hidden">
            {filteredInvoices.length === 0 ? (
              <div className="text-center py-16 text-text-muted">
                <Boxes className="w-10 h-10 mx-auto mb-2.5 text-slate-300 stroke-1" />
                <p className="font-bold text-sm text-text-heading">لا توجد فواتير استلام مطابقة</p>
                <p className="text-xs text-text-muted mt-1">
                  اضغط على «+ إنشاء فاتورة استلام» لتسجيل أول فاتورة توريد منفصلة
                </p>
              </div>
            ) : (
              <>
                {/* Desktop History Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-border-default bg-surface-muted text-text-muted font-bold">
                        <th className="py-3 px-4">رقم الفاتورة</th>
                        <th className="py-3 px-4">تاريخ الاستلام</th>
                        <th className="py-3 px-4">الشركة الموردة</th>
                        <th className="py-3 px-4 text-center">عدد الأصناف</th>
                        <th className="py-3 px-4 text-center">إجمالي القطع</th>
                        <th className="py-3 px-4">الإجمالي قبل الخصم</th>
                        <th className="py-3 px-4 font-bold text-success-text">الخصومات المكتسبة</th>
                        <th className="py-3 px-4 font-bold text-text-heading">الصافي النهائي</th>
                        <th className="py-3 px-4">حالة السداد</th>
                        <th className="py-3 px-4 text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {filteredInvoices.map(inv => (
                        <tr key={inv.id} className="hover:bg-surface-muted/50 transition-colors">
                          <td className="py-3.5 px-4 font-mono font-bold text-info">
                            {inv.invoiceNumber}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-text-muted">
                            {inv.date?.slice(0, 10)}
                          </td>
                          <td className="py-3.5 px-4 font-bold text-text-heading flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-text-muted" />
                            <span>{inv.supplierName}</span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-bold text-text-heading">
                            {inv.itemsCount || inv.items.length} صنف
                          </td>
                          <td className="py-3.5 px-4 text-center font-mono text-text-muted">
                            {inv.totalPieces} قطعة
                          </td>
                          <td className="py-3.5 px-4 font-mono text-text-muted">
                            {(inv.totalGross || 0).toLocaleString('en-US')} ج
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold text-success-text">
                            -{(inv.totalDiscounts || 0).toLocaleString('en-US')} ج
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold text-text-heading text-sm">
                            {(inv.netTotal || 0).toLocaleString('en-US')} ج
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                inv.paymentStatus === 'paid'
                                  ? 'bg-success-bg text-success-text'
                                  : inv.paymentStatus === 'credit'
                                  ? 'bg-warning-bg text-warning-text'
                                  : 'bg-info-bg text-info'
                              }`}
                            >
                              {inv.paymentStatus === 'paid'
                                ? 'نقداً (مدفوع)'
                                : inv.paymentStatus === 'credit'
                                ? 'آجل'
                                : 'سداد جزئي'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => setViewingInvoice(inv)}
                              className="px-2.5 py-1.5 bg-info-bg hover:bg-info-bg/80 text-info rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>عرض الإيصال</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile History Cards */}
                <div className="md:hidden divide-y divide-border-default p-3 space-y-3">
                  {filteredInvoices.map(inv => (
                    <div
                      key={inv.id}
                      className="p-3.5 bg-white rounded-2xl border border-border-default shadow-xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-info text-xs">
                          {inv.invoiceNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            inv.paymentStatus === 'paid'
                              ? 'bg-success-bg text-success-text'
                              : inv.paymentStatus === 'credit'
                              ? 'bg-warning-bg text-warning-text'
                              : 'bg-info-bg text-info'
                          }`}
                        >
                          {inv.paymentStatus === 'paid'
                            ? 'نقداً (مدفوع)'
                            : inv.paymentStatus === 'credit'
                            ? 'آجل'
                            : 'سداد جزئي'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-text-heading">
                          <Building2 className="w-3.5 h-3.5 text-text-muted" />
                          <span>{inv.supplierName}</span>
                        </div>
                        <span className="font-mono text-[11px] text-text-muted">
                          {inv.date?.slice(0, 10)}
                        </span>
                      </div>

                      <div className="p-2.5 bg-surface-muted rounded-xl flex items-center justify-between text-xs">
                        <div>
                          <span className="text-[10px] text-text-muted block">الأصناف والقطع:</span>
                          <span className="font-bold text-text-heading">
                            {inv.itemsCount || inv.items.length} صنف · {inv.totalPieces} قطعة
                          </span>
                        </div>
                        <div className="text-end">
                          <span className="text-[10px] text-text-muted block">الصافي النهائي:</span>
                          <span className="font-mono font-bold text-info text-sm">
                            {(inv.netTotal || 0).toLocaleString('en-US')} ج.م
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingInvoice(inv)}
                        className="w-full py-2 bg-info-bg hover:bg-info-bg/80 text-info rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 min-h-[38px]"
                      >
                        <Eye className="w-4 h-4" />
                        <span>عرض الإيصال الكامل وتفاصيل الأصناف</span>
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 1: VIEW & PRINT INVOICE RECEIPT                     */}
      {/* ========================================================= */}
      {viewingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-border-default space-y-5 text-start">
            {/* Header */}
            <div className="flex items-start justify-between pb-3 border-b border-border-default">
              <div>
                <span className="text-[10px] font-bold text-info bg-info-bg px-2 py-0.5 rounded-md">
                  إيصال استلام وتوريد رسمي
                </span>
                <h3 className="text-lg font-bold text-text-heading mt-1">
                  فاتورة استلام رقم {viewingInvoice.invoiceNumber}
                </h3>
                <p className="text-xs text-text-muted font-mono mt-0.5">
                  تاريخ الاستلام: {viewingInvoice.date?.slice(0, 10)} • الشركة:{' '}
                  {viewingInvoice.supplierName}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setViewingInvoice(null)}
                className="p-1.5 text-text-muted hover:text-text-heading hover:bg-surface-muted rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Items Table */}
            <div className="border border-border-default rounded-xl overflow-hidden">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="bg-surface-muted border-b border-border-default text-text-muted font-bold">
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">اسم الصنف المستلم</th>
                    <th className="py-2 px-3 text-center">الكمية</th>
                    <th className="py-2 px-3">سعر الشراء</th>
                    <th className="py-2 px-3">الخصم</th>
                    <th className="py-2 px-3 text-success-text font-bold">الصافي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {viewingInvoice.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="py-2 px-3 font-mono text-text-muted">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-text-heading">{it.productName}</td>
                      <td className="py-2 px-3 text-center font-mono">
                        {it.quantityMode === 'cartons' && it.cartons > 0 ? (
                          <>
                            <span className="block font-bold">
                              {it.cartons} كرتونة × {it.piecesPerCarton || 1} = {it.quantity ?? it.pieces}{' '}
                              {it.unit || 'قطعة'}
                            </span>
                            {it.cartonPrice ? (
                              <span className="block text-[9px] text-text-muted">
                                سعر الكرتونة: {Number(it.cartonPrice || 0).toFixed(2)} ج
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <>
                            {it.quantity ?? it.pieces} {it.unit || 'قطعة'}
                          </>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono">{Number(it.unitCost || 0).toFixed(2)} ج</td>
                      <td className="py-2 px-3 font-mono text-success-text">
                        {it.discountValue || 0}%
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-text-heading">
                        {Number(
                          it.subtotalNet || Number(it.pieces || 0) * Number(it.unitCost || 0)
                        ).toFixed(2)}{' '}
                        ج
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Financial Summary */}
            <div className="bg-surface-muted p-3.5 rounded-xl border border-border-default space-y-1.5 text-xs">
              <div className="flex justify-between text-text-muted">
                <span>الإجمالي قبل الخصومات:</span>
                <span className="font-mono font-bold text-text-heading">
                  {(viewingInvoice.totalGross || 0).toLocaleString('en-US')} ج
                </span>
              </div>
              <div className="flex justify-between text-success-text font-bold">
                <span>إجمالي الخصومات المكتسبة:</span>
                <span className="font-mono">
                  -{(viewingInvoice.totalDiscounts || 0).toLocaleString('en-US')} ج
                </span>
              </div>
              <div className="pt-2 border-t border-border-default flex justify-between text-sm font-bold text-text-heading">
                <span>الصافي النهائي المطلوب سداده:</span>
                <span className="font-mono text-info">
                  {(viewingInvoice.netTotal || 0).toLocaleString('en-US')} ج.م
                </span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleExportInvoicePdf(viewingInvoice)}
                disabled={isExportingPdf}
                title="تصدير الفاتورة كملف PDF جاهز للطباعة"
                className="flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-surface-muted text-danger-text border border-border-default rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Download className={`w-3.5 h-3.5 ${isExportingPdf ? 'animate-bounce' : ''}`} />
                <span>{isExportingPdf ? 'جاري التصدير...' : 'تصدير PDF'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  printInvoicePdf(
                    { type: 'purchase', data: viewingInvoice },
                    { profile: 'STANDARD_WIDE' }
                  )
                }
                className="flex items-center gap-1.5 px-4 py-2 bg-surface-sidebar hover:bg-surface-sidebar-hover text-text-on-dark rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة الإيصال الرسمي</span>
              </button>

              <button
                type="button"
                onClick={() => setViewingInvoice(null)}
                className="px-4 py-2 bg-surface-muted hover:bg-slate-200 text-text-heading rounded-xl text-xs font-bold transition-colors cursor-pointer"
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
        onClose={() => {
          setIsScannerOpen(false);
          setActiveScanningRowId(null);
        }}
        onScanSuccess={handleCameraScanSuccess}
        title="قارئ باركود استلام وتوريد البضاعة"
        subtitle="امسح باركود السلعة بكاميرا الهاتف أو اللابتوب لتسجيله وتوثيقه آلياً في المخزن والجرد"
      />
    </PageContainer>
  );
};
