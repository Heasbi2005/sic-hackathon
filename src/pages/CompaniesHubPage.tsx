import { InvoiceNotes } from '../components/invoices/InvoiceNotes';
import { ReceiptExpiryFields } from '../components/common/ReceiptExpiryFields';
import { DiscountInput } from '../components/common/DiscountInput';
import { accountingSummary } from '../utils/accounting';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useInventory } from '../context/InventoryContext';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../router/Router';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import {
  Building2,
  Plus,
  ArrowLeft,
  Receipt,
  Boxes,
  RotateCcw,
  Search,
  CheckCircle2,
  AlertCircle,
  FileText,
  DollarSign,
  TrendingUp,
  Tag,
  Trash2,
  ChevronRight,
  ShieldAlert,
  Printer,
  Sparkles,
  Pencil,
  Eye,
  Compass,
  AlertTriangle,
} from 'lucide-react';
import { printInvoicePdf } from '../utils/pdfExport';
import {
  toTotalPieces,
  toCartonsAndPieces,
  distributeInvoiceDiscountProRata,
  roundMoney,
  PurchaseLineCalculationInput,
} from '../utils/financialEngine';
import { PurchaseInvoice, Product } from '../types/inventory';
import { SearchableProductSelect } from '../components/common/SearchableProductSelect';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { buildPartyAccounts, getInvoicePaymentSnapshot } from '../utils/accounting';

export interface GridRow {
  id: string;
  productId: string;
  productName: string;
  purchaseMode: 'cartons' | 'pieces';
  piecesPerCarton: number;
  cartonsCount: number;
  loosePiecesCount: number;
  totalPieces: number;
  cartonPrice: number;
  baseUnitPrice: number;
  lineDiscountType: 'PERCENT' | 'FIXED';
  lineDiscountValue: number;
  suggestedSellPrice: number;
  expiryDate?: string;
  batchNumber?: string;
  isExisting: boolean;
}

export const CompaniesHubPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    financialEntries,
    stockOutInvoices,
    companies,
    products,
    purchaseInvoices,
    paymentVouchers,
    returns,
    createCompany,
    updateCompany,
    deleteCompany,
    createPurchaseInvoice,
    updateDocumentNotes,
    updatePurchaseInvoice,
    deletePurchaseInvoice,
    showToast,
    refreshData,
  } = useInventory();
  const { params, navigate } = useRouter();

  // If a companyId is provided in URL or selected in component state
  const selectedCompanyId = params.companyId;

  // New Company Quick-Add Inline Card state
  const [isAddCompanyOpen, setIsAddCompanyOpen] = useState(false);

  // Edit Company Modal state
  const [isEditCompanyOpen, setIsEditCompanyOpen] = useState(false);
  const [editingCompanyId, setEditingCompanyId] = useState('');
  const [editCompanyName, setEditCompanyName] = useState('');
  const [editCompanyContact, setEditCompanyContact] = useState('');
  const [editCompanyPhone, setEditCompanyPhone] = useState('');
  const [editCompanyNotes, setEditCompanyNotes] = useState('');
  const [isUpdatingCompany, setIsUpdatingCompany] = useState(false);

  // Delete Company Confirmation state
  const [companyToDelete, setCompanyToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingCompany, setIsDeletingCompany] = useState(false);

  // View Invoice Modal state
  const [viewingInvoice, setViewingInvoice] = useState<PurchaseInvoice | null>(null);

  // Edit Invoice Modal state
  const [isEditInvoiceOpen, setIsEditInvoiceOpen] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState('');
  const [editInvoiceNumber, setEditInvoiceNumber] = useState('');
  const [editInvoiceDate, setEditInvoiceDate] = useState('');
  const [editInvoiceNotes, setEditInvoiceNotes] = useState('');
  const [editInvoiceDiscountType, setEditInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [editInvoiceDiscountValue, setEditInvoiceDiscountValue] = useState<number>(0);
  const [editPaidAmount,setEditPaidAmount]=useState(0);
  const [editPaymentStatus, setEditPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [editInvoiceRows, setEditInvoiceRows] = useState<GridRow[]>([]);
  const [editFocusRowId, setEditFocusRowId] = useState<string | null>(null);
  const editAddRowFooterRef = useRef<HTMLDivElement>(null);
  const [isSavingEditInvoice, setIsSavingEditInvoice] = useState(false);

  // Delete Invoice Confirmation state
  const [invoiceToDelete, setInvoiceToDelete] = useState<PurchaseInvoice | null>(null);

  // New Purchase Invoice Drawer/Modal state
  const [isNewInvoiceOpen, setIsNewInvoiceOpen] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [isSubmittingInvoice, setIsSubmittingInvoice] = useState(false);

  // Active Company workspace tab: 'invoices' | 'products' | 'returns'
  const [companyTab, setCompanyTab] = useState<'invoices' | 'products' | 'returns'>('invoices');
  const [searchTerm, setSearchTerm] = useState('');

  // Selected company object
  const activeCompany = useMemo(() => {
    if (!selectedCompanyId) return null;
    return (companies ?? []).find(c => c.id === selectedCompanyId || c.name === selectedCompanyId) || null;
  }, [selectedCompanyId, companies]);

  const companyAccounts = useMemo(() => buildPartyAccounts({
    companies,
    purchaseInvoices,
    returns,
    paymentVouchers,
  }), [companies, purchaseInvoices, returns, paymentVouchers]);

  // Isolated data for active company
  const companyProducts = useMemo(() => {
    if (!activeCompany) return [];
    return products.filter(
      p =>
        p.supplierId === activeCompany.id ||
        p.brand?.trim().toLowerCase() === activeCompany.name.trim().toLowerCase() ||
        p.supplierName?.trim().toLowerCase() === activeCompany.name.trim().toLowerCase()
    );
  }, [activeCompany, products]);

  const companyInvoices = useMemo(() => {
    if (!activeCompany) return [];
    return purchaseInvoices.filter(
      (inv: PurchaseInvoice) =>
        inv.supplierId === activeCompany.id ||
        inv.supplierName?.trim().toLowerCase() === activeCompany.name.trim().toLowerCase()
    );
  }, [activeCompany, purchaseInvoices]);

  const companyReturns = useMemo(() => {
    if (!activeCompany) return [];
    return returns.filter(
      r =>
        r.direction === 'supplier' &&
        (r.party?.trim().toLowerCase().includes(activeCompany.name.trim().toLowerCase()) ||
          companyProducts.some(p => p.id === r.productId))
    );
  }, [activeCompany, returns, companyProducts]);

  const accounting = useMemo(
    () => accountingSummary(purchaseInvoices, stockOutInvoices, returns, financialEntries),
    [purchaseInvoices, stockOutInvoices, returns, financialEntries]
  );
  const supplierBalance = (invoices: PurchaseInvoice[]) => {
    const balances = accounting.balances.filter(
      balance => balance.direction === 'supplier' && invoices.some(invoice => invoice.id === balance.id)
    );
    return balances.some(balance => balance.balance === null)
      ? null
      : roundMoney(balances.reduce((sum, balance) => sum + (balance.balance || 0), 0));
  };

  // Company Financial KPIs
  const companyFinancials = useMemo(() => {
    if (!activeCompany) return null;

    // Stock value at net WAC cost
    const stockNetValuation = companyProducts.reduce(
      (sum: number, p) => sum + (p.quantity * (p.costPrice || 0)),
      0
    );

    // Total gross and net purchases
    const totalPurchasesNet = companyInvoices.reduce((sum: number, inv: PurchaseInvoice) => sum + (inv.netTotal || 0), 0);
    const totalEarnedDiscounts = companyInvoices.reduce((sum: number, inv: PurchaseInvoice) => sum + (inv.totalDiscounts || 0), 0);
    const totalReturnsAmount = companyReturns.reduce((sum: number, r) => sum + (r.totalRefundAmount || 0), 0);

    const totalPaid = companyInvoices.reduce((sum, invoice) => sum + getInvoicePaymentSnapshot(invoice).amountPaid, 0);
    const partyAccount = companyAccounts.find(account =>
      account.partyType === 'supplier' &&
      (account.partyId === activeCompany.id || account.partyName.trim().toLowerCase() === activeCompany.name.trim().toLowerCase())
    );
    const remainingBalance = supplierBalance(companyInvoices);
    const creditBalance = Math.max(0, partyAccount?.netBalance || 0);

    return {
      stockNetValuation: roundMoney(stockNetValuation),
      totalPurchasesNet: roundMoney(totalPurchasesNet),
      totalEarnedDiscounts: roundMoney(totalEarnedDiscounts),
      totalReturnsAmount: roundMoney(totalReturnsAmount),
      totalPaid: roundMoney(totalPaid),
      remainingBalance: remainingBalance === null ? null : roundMoney(remainingBalance),
      creditBalance: roundMoney(creditBalance),
    };
  }, [activeCompany, companyProducts, companyInvoices, companyReturns, companyAccounts, accounting]);

  // -------------------------------------------------------------
  // PURCHASE INVOICE GRID STATE
  // -------------------------------------------------------------
  const [invoiceRows, setInvoiceRows] = useState<GridRow[]>([
    {
      id: 'row-1',
      productId: '',
      productName: '',
      purchaseMode: 'pieces',
      piecesPerCarton: 0,
      cartonsCount: 0,
      loosePiecesCount: 0,
      totalPieces: 0,
      cartonPrice: 0,
      baseUnitPrice: 0,
      lineDiscountType: 'PERCENT',
      lineDiscountValue: 0,
      suggestedSellPrice: 0,
      isExisting: false,
    },
  ]);
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const addRowFooterRef = useRef<HTMLDivElement>(null);

  // Live Financial Calculation of Invoice Rows
  const invoiceCalculation = useMemo(() => {
    const calculationInputs: PurchaseLineCalculationInput[] = invoiceRows.map(r => {
      const isCarton = r.purchaseMode === 'cartons';
      const pack = Math.max(1, r.piecesPerCarton || 1);
      const totalUnits = isCarton ? Math.max(0, r.cartonsCount) * pack : Math.max(0, r.loosePiecesCount);
      const unitCost = isCarton && r.cartonPrice > 0 ? roundMoney(r.cartonPrice / pack) : r.baseUnitPrice;
      const grossOverride = isCarton && r.cartonPrice > 0 ? roundMoney(r.cartonsCount * r.cartonPrice) : undefined;

      return {
        productId: r.productId,
        productName: r.productName,
        piecesPerCarton: pack,
        cartonsCount: isCarton ? r.cartonsCount : 0,
        loosePiecesCount: isCarton ? 0 : totalUnits,
        totalPieces: totalUnits,
        baseUnitPrice: unitCost,
        grossLineTotalOverride: grossOverride,
        lineDiscountType: r.lineDiscountType,
        lineDiscountValue: r.lineDiscountValue,
        salePrice: r.suggestedSellPrice,
      };
    });

    return distributeInvoiceDiscountProRata(
      calculationInputs,
      invoiceDiscountType,
      invoiceDiscountValue
    );
  }, [invoiceRows, invoiceDiscountType, invoiceDiscountValue]);

  // Update paid amount default when total changes
  useEffect(() => {
    if (paymentStatus === 'paid') setPaidAmount(invoiceCalculation.finalNetTotal);
    if (paymentStatus === 'credit') setPaidAmount(0);
  }, [invoiceCalculation.finalNetTotal, paymentStatus]);

  // Handle row changes
  const updateRow = (id: string, updates: Partial<GridRow>) => {
    setInvoiceRows(prev =>
      prev.map(row => {
        if (row.id !== id) return row;
        const updated = { ...row, ...updates };

        const pack = Math.max(1, updated.piecesPerCarton || 1);
        if (updated.purchaseMode === 'cartons') {
          updated.totalPieces = Math.max(0, updated.cartonsCount) * pack;
          if ('cartonPrice' in updates && updates.cartonPrice !== undefined) {
            updated.baseUnitPrice = pack > 0 ? roundMoney(updated.cartonPrice / pack) : 0;
          } else if ('baseUnitPrice' in updates && updates.baseUnitPrice !== undefined && !('cartonPrice' in updates)) {
            updated.cartonPrice = roundMoney(updated.baseUnitPrice * pack);
          }
        } else {
          updated.totalPieces = Math.max(0, updated.loosePiecesCount);
          if ('baseUnitPrice' in updates && updates.baseUnitPrice !== undefined) {
            updated.cartonPrice = roundMoney(updated.baseUnitPrice * pack);
          }
        }

        return updated;
      })
    );
  };

  // Toggle purchase mode between cartons and pieces
  const handleTogglePurchaseMode = (rowId: string, mode: 'cartons' | 'pieces') => {
    setInvoiceRows(prev =>
      prev.map(row => {
        if (row.id !== rowId) return row;
        const pack = Math.max(1, row.piecesPerCarton || 1);

        if (mode === 'cartons') {
          const cartons = row.cartonsCount > 0
            ? row.cartonsCount
            : Math.floor(row.loosePiecesCount / pack);
          const cartonP = row.cartonPrice > 0 ? row.cartonPrice : roundMoney(row.baseUnitPrice * pack);
          const unitCost = pack > 0 ? roundMoney(cartonP / pack) : row.baseUnitPrice;

          return {
            ...row,
            purchaseMode: 'cartons',
            cartonsCount: cartons,
            cartonPrice: cartonP,
            baseUnitPrice: unitCost,
            totalPieces: cartons * pack,
          };
        } else {
          const pieces = row.loosePiecesCount > 0
            ? row.loosePiecesCount
            : (row.cartonsCount > 0 ? row.cartonsCount * pack : 0);
          const unitCost = row.baseUnitPrice > 0 ? row.baseUnitPrice : (row.cartonPrice > 0 ? roundMoney(row.cartonPrice / pack) : 0);
          const cartonP = roundMoney(unitCost * pack);

          return {
            ...row,
            purchaseMode: 'pieces',
            loosePiecesCount: pieces,
            baseUnitPrice: unitCost,
            cartonPrice: cartonP,
            totalPieces: pieces,
          };
        }
      })
    );
  };

  // Add new row to grid
  const addRow = () => {
    const newId = `row-${Date.now()}-${crypto.randomUUID()}`;
    setInvoiceRows(prev => [
      ...prev,
      {
        id: newId,
        productId: '',
        productName: '',
        purchaseMode: 'pieces',
        piecesPerCarton: 0,
        cartonsCount: 0,
        loosePiecesCount: 0,
        totalPieces: 0,
        cartonPrice: 0,
        baseUnitPrice: 0,
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 0,
        suggestedSellPrice: 0,
        isExisting: false,
      },
    ]);
    setFocusRowId(newId);
  };

  useEffect(() => {
    if (!focusRowId) return;
    const frame=requestAnimationFrame(()=>addRowFooterRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[focusRowId,invoiceRows.length]);

  // Remove row
  const removeRow = (id: string) => {
    if (invoiceRows.length <= 1) return;
    setInvoiceRows(prev => prev.filter(r => r.id !== id));
  };

  // Autocomplete select for product in row
  const handleProductSelect = (rowId: string, prod: any) => {
    updateRow(rowId, {
      productId: prod.id,
      productName: prod.name,
      piecesPerCarton: prod.piecesPerCarton || 1,
      baseUnitPrice: prod.costPrice || 0,
      suggestedSellPrice: prod.salePrice || prod.wholesalePrice || 0,
      isExisting: true,
    });
  };

  // Save Purchase Invoice
  const handleSaveInvoice = async () => {
    if (!activeCompany) return;
    const missingQuantity = invoiceRows.find(row => row.productName.trim() && row.totalPieces <= 0);
    if (missingQuantity) {
      showToast(`أدخل كمية للصنف «${missingQuantity.productName}» قبل حفظ الفاتورة.`, 'error');
      return;
    }
    const validRows = invoiceRows.filter(r => r.productName.trim().length > 0 && r.totalPieces > 0);
    if (validRows.length === 0) {
      showToast('يرجى إدخال اسم الصنف والكمية لسطر واحد على الأقل', 'error');
      return;
    }

    if (paymentStatus === 'partial') {
      if (paidAmount <= 0) {
        showToast('يرجى إدخال المبلغ المدفوع للسداد الجزئي (أكبر من صفر)', 'error');
        return;
      }
      if (paidAmount >= invoiceCalculation.finalNetTotal) {
        showToast('المبلغ المدفوع يجب أن يكون أقل من صافي الفاتورة، أو اختر «نقدي بالكامل»', 'error');
        return;
      }
    }

    setIsSubmittingInvoice(true);
    try {
      const payload = {
        supplierName: activeCompany.name,
        supplierId: activeCompany.id,
        invoiceNumber: invoiceNumber.trim() || undefined,
        date: invoiceDate,
        notes: invoiceNotes.trim() || undefined,
        invoiceDiscountType: invoiceDiscountType,
        invoiceDiscountValue: invoiceDiscountValue,
        paymentStatus: paymentStatus,
        paidAmount,
        amountPaid: paidAmount,
        paymentMethod: paidAmount > 0 ? 'cash' : 'credit',
        items: validRows.map(r => ({
          productId: r.productId || undefined,
          productName: r.productName.trim(),
          quantityMode: r.purchaseMode,
          pieces: r.totalPieces,
          quantity: r.totalPieces,
          cartons: r.purchaseMode === 'cartons' ? r.cartonsCount : 0,
          piecesPerCarton: r.piecesPerCarton,
          cartonPrice: r.purchaseMode === 'cartons' ? r.cartonPrice : 0,
          originalUnitPrice: r.baseUnitPrice,
          unitCost: r.baseUnitPrice,
          discountType: r.lineDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
          discountValue: r.lineDiscountValue,
          salePrice: r.suggestedSellPrice,
        })),
      };

      const res = await createPurchaseInvoice(payload);
      if (res.success) {
        showToast(`تم حفظ فاتورة التوريد للشركة وتحديث الأصناف بنجاح`, 'success');
        setIsNewInvoiceOpen(false);
        // Reset rows
        setInvoiceRows([
          {
            id: 'row-1',
            productId: '',
            productName: '',
            purchaseMode: 'pieces',
            piecesPerCarton: 0,
            cartonsCount: 0,
            loosePiecesCount: 0,
            totalPieces: 0,
            cartonPrice: 0,
            baseUnitPrice: 0,
            lineDiscountType: 'PERCENT',
            lineDiscountValue: 0,
            suggestedSellPrice: 0,
            isExisting: false,
          },
        ]);
        setInvoiceNumber('');
        setInvoiceNotes('');
        setInvoiceDiscountValue(0);
        await refreshData();
      } else {
        showToast(res.error || 'فشل حفظ الفاتورة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ في حفظ الفاتورة', 'error');
    } finally {
      setIsSubmittingInvoice(false);
    }
  };

  // Live calculation for Edit Invoice modal
  const editInvoiceCalculation = useMemo(() => {
    const calculationInputs: PurchaseLineCalculationInput[] = editInvoiceRows.map(r => {
      const isCarton = r.purchaseMode === 'cartons';
      const pack = Math.max(1, r.piecesPerCarton || 1);
      const totalUnits = isCarton ? Math.max(0, r.cartonsCount) * pack : Math.max(0, r.loosePiecesCount);
      const unitCost = isCarton && r.cartonPrice > 0 ? roundMoney(r.cartonPrice / pack) : r.baseUnitPrice;
      const grossOverride = isCarton && r.cartonPrice > 0 ? roundMoney(r.cartonsCount * r.cartonPrice) : undefined;

      return {
        productId: r.productId,
        productName: r.productName,
        piecesPerCarton: pack,
        cartonsCount: isCarton ? r.cartonsCount : 0,
        loosePiecesCount: isCarton ? 0 : totalUnits,
        totalPieces: totalUnits,
        baseUnitPrice: unitCost,
        grossLineTotalOverride: grossOverride,
        lineDiscountType: r.lineDiscountType,
        lineDiscountValue: r.lineDiscountValue,
        salePrice: r.suggestedSellPrice,
      };
    });

    return distributeInvoiceDiscountProRata(
      calculationInputs,
      editInvoiceDiscountType,
      editInvoiceDiscountValue
    );
  }, [editInvoiceRows, editInvoiceDiscountType, editInvoiceDiscountValue]);

  const updateEditRow = (id: string, updates: Partial<GridRow>) => {
    setEditInvoiceRows(prev =>
      prev.map(row => {
        if (row.id !== id) return row;
        const updated = { ...row, ...updates };

        const pack = Math.max(1, updated.piecesPerCarton || 1);
        if (updated.purchaseMode === 'cartons') {
          updated.totalPieces = Math.max(0, updated.cartonsCount) * pack;
          if ('cartonPrice' in updates && updates.cartonPrice !== undefined) {
            updated.baseUnitPrice = pack > 0 ? roundMoney(updated.cartonPrice / pack) : 0;
          } else if ('baseUnitPrice' in updates && updates.baseUnitPrice !== undefined && !('cartonPrice' in updates)) {
            updated.cartonPrice = roundMoney(updated.baseUnitPrice * pack);
          }
        } else {
          updated.totalPieces = Math.max(0, updated.loosePiecesCount);
          if ('baseUnitPrice' in updates && updates.baseUnitPrice !== undefined) {
            updated.cartonPrice = roundMoney(updated.baseUnitPrice * pack);
          }
        }

        return updated;
      })
    );
  };

  const handleToggleEditPurchaseMode = (rowId: string, mode: 'cartons' | 'pieces') => {
    setEditInvoiceRows(prev =>
      prev.map(row => {
        if (row.id !== rowId) return row;
        const pack = Math.max(1, row.piecesPerCarton || 1);

        if (mode === 'cartons') {
          const cartons = row.cartonsCount > 0
            ? row.cartonsCount
            : Math.floor(row.loosePiecesCount / pack);
          const cartonP = row.cartonPrice > 0 ? row.cartonPrice : roundMoney(row.baseUnitPrice * pack);
          const unitCost = pack > 0 ? roundMoney(cartonP / pack) : row.baseUnitPrice;

          return {
            ...row,
            purchaseMode: 'cartons',
            cartonsCount: cartons,
            cartonPrice: cartonP,
            baseUnitPrice: unitCost,
            totalPieces: cartons * pack,
          };
        } else {
          const pieces = row.loosePiecesCount > 0
            ? row.loosePiecesCount
            : (row.cartonsCount > 0 ? row.cartonsCount * pack : 0);
          const unitCost = row.baseUnitPrice > 0 ? row.baseUnitPrice : (row.cartonPrice > 0 ? roundMoney(row.cartonPrice / pack) : 0);
          const cartonP = roundMoney(unitCost * pack);

          return {
            ...row,
            purchaseMode: 'pieces',
            loosePiecesCount: pieces,
            baseUnitPrice: unitCost,
            cartonPrice: cartonP,
            totalPieces: pieces,
          };
        }
      })
    );
  };

  const addEditRow = () => {
    const newId = `edit-row-${Date.now()}-${crypto.randomUUID()}`;
    setEditInvoiceRows(prev => [
      ...prev,
      {
        id: newId,
        productId: '',
        productName: '',
        purchaseMode: 'pieces',
        piecesPerCarton: 0,
        cartonsCount: 0,
        loosePiecesCount: 0,
        totalPieces: 0,
        cartonPrice: 0,
        baseUnitPrice: 0,
        lineDiscountType: 'PERCENT',
        lineDiscountValue: 0,
        suggestedSellPrice: 0,
        isExisting: false,
      },
    ]);
    setEditFocusRowId(newId);
  };

  useEffect(() => {
    if (!editFocusRowId) return;
    const frame=requestAnimationFrame(()=>editAddRowFooterRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[editFocusRowId,editInvoiceRows.length]);

  const removeEditRow = (id: string) => {
    if (editInvoiceRows.length <= 1) return;
    setEditInvoiceRows(prev => prev.filter(r => r.id !== id));
  };

  const handleEditProductSelect = (rowId: string, prod: any) => {
    const pack = Math.max(1, Number(prod.piecesPerCarton) || 1);
    const unitCost = Number(prod.costPrice) || 0;
    const isCarton = pack > 1;

    updateEditRow(rowId, {
      productId: prod.id,
      productName: prod.name,
      purchaseMode: isCarton ? 'cartons' : 'pieces',
      piecesPerCarton: pack,
      cartonsCount: 0,
      loosePiecesCount: 0,
      totalPieces: 0,
      cartonPrice: roundMoney(unitCost * pack),
      baseUnitPrice: unitCost,
      suggestedSellPrice: prod.salePrice || prod.wholesalePrice || 0,
      isExisting: true,
    });
  };

  // Company Edit Handler
  const handleOpenEditCompany = (company: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingCompanyId(company.id);
    setEditCompanyName(company.name);
    setEditCompanyContact(company.contactPerson || '');
    setEditCompanyPhone(company.phone || '');
    setEditCompanyNotes(company.notes || '');
    setIsEditCompanyOpen(true);
  };

  const handleSaveEditCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCompanyName.trim()) {
      showToast('يرجى كتابة اسم الشركة', 'error');
      return;
    }
    setIsUpdatingCompany(true);
    try {
      const res = await updateCompany(editingCompanyId, {
        name: editCompanyName.trim(),
        contactPerson: editCompanyContact.trim() || undefined,
        phone: editCompanyPhone.trim() || undefined,
        notes: editCompanyNotes.trim() || undefined,
      });
      if (res.success) {
        showToast('تم حفظ تعديل بيانات الشركة بنجاح', 'success');
        setIsEditCompanyOpen(false);
        await refreshData();
      } else {
        showToast(res.error || 'فشل تعديل الشركة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء تعديل الشركة', 'error');
    } finally {
      setIsUpdatingCompany(false);
    }
  };

  const handleConfirmDeleteCompany = async () => {
    if (!companyToDelete) return;
    setIsDeletingCompany(true);
    try {
      const res = await deleteCompany(companyToDelete.id);
      if (res.success) {
        showToast(`تم حذف شركة «${companyToDelete.name}» بنجاح`, 'success');
        const deletedId = companyToDelete.id;
        setCompanyToDelete(null);
        if (selectedCompanyId === deletedId) {
          navigate('/companies');
        }
        await refreshData();
      } else {
        showToast(res.error || 'فشل حذف الشركة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء حذف الشركة', 'error');
    } finally {
      setIsDeletingCompany(false);
    }
  };

  // Invoice Edit Handler
  const handleOpenEditInvoice = (inv: PurchaseInvoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingInvoiceId(inv.id);
    setEditInvoiceNumber(inv.invoiceNumber);
    setEditInvoiceDate(inv.date?.slice(0, 10) || new Date().toISOString().split('T')[0]);
    setEditInvoiceNotes(inv.notes || '');
    setEditPaidAmount(getInvoicePaymentSnapshot(inv).initialPaidAmount);
    setEditInvoiceDiscountType(inv.invoiceDiscountType === 'fixed' ? 'FIXED' : 'PERCENT');
    setEditInvoiceDiscountValue(inv.invoiceDiscountValue || 0);
    setEditPaymentStatus(inv.paymentStatus === 'overpaid' ? 'paid' : (inv.paymentStatus || 'paid'));

    const mappedRows: GridRow[] = (inv.items || []).map((it, idx) => {
      const pack = Math.max(1, it.piecesPerCarton || 1);
      const isCarton = (it.cartons && it.cartons > 0) || (it.quantityMode === 'cartons');
      const unitCost = it.originalUnitPrice || it.unitCost || 0;
      const cartonP = it.cartonPrice || roundMoney(unitCost * pack);
      return {
        id: `edit-row-${idx}-${Date.now()}`,
        productId: it.productId,
        productName: it.productName,
        purchaseMode: isCarton ? 'cartons' : 'pieces',
        piecesPerCarton: pack,
        cartonsCount: it.cartons || (isCarton ? Math.floor(it.pieces / pack) : 0),
        loosePiecesCount: it.pieces,
        totalPieces: it.pieces,
        cartonPrice: cartonP,
        baseUnitPrice: unitCost,
        lineDiscountType: it.discountType === 'fixed' ? 'FIXED' : 'PERCENT',
        lineDiscountValue: it.discountValue || 0,
        suggestedSellPrice: (products.find(p => p.id === it.productId)?.salePrice) || 0,
        isExisting: true,
      };
    });

    setEditInvoiceRows(
      mappedRows.length > 0
        ? mappedRows
        : [
            {
              id: 'edit-row-1',
              productId: '',
              productName: '',
              purchaseMode: 'pieces',
              piecesPerCarton: 0,
              cartonsCount: 0,
              loosePiecesCount: 0,
              totalPieces: 0,
              cartonPrice: 0,
              baseUnitPrice: 0,
              lineDiscountType: 'PERCENT',
              lineDiscountValue: 0,
              suggestedSellPrice: 0,
              isExisting: false,
            },
          ]
    );
    setIsEditInvoiceOpen(true);
  };

  const handleSaveEditInvoice = async () => {
    const missingQuantity = editInvoiceRows.find(row => row.productName.trim() && row.totalPieces <= 0);
    if (missingQuantity) {
      showToast(`أدخل كمية للصنف «${missingQuantity.productName}» قبل حفظ الفاتورة.`, 'error');
      return;
    }
    const validRows = editInvoiceRows.filter(r => r.productName.trim().length > 0 && r.totalPieces > 0);
    if (validRows.length === 0) {
      showToast('يرجى إدخال اسم الصنف والكمية لسطر واحد على الأقل', 'error');
      return;
    }
    setIsSavingEditInvoice(true);
    try {
      const payload = {
        invoiceNumber: editInvoiceNumber.trim() || undefined,
        date: editInvoiceDate,
        notes: editInvoiceNotes.trim() || undefined,
        invoiceDiscountType: editInvoiceDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
        invoiceDiscountValue: editInvoiceDiscountValue,
        paymentStatus: editPaymentStatus,
        paidAmount:editPaymentStatus==='paid'?editInvoiceCalculation.finalNetTotal:editPaymentStatus==='credit'?0:editPaidAmount,
        items: validRows.map(r => ({
          productId: r.productId || undefined,
          productName: r.productName.trim(),
          quantityMode: r.purchaseMode,
          pieces: r.totalPieces,
          quantity: r.totalPieces,
          cartons: r.purchaseMode === 'cartons' ? r.cartonsCount : 0,
          piecesPerCarton: r.piecesPerCarton,
          cartonPrice: r.purchaseMode === 'cartons' ? r.cartonPrice : 0,
          originalUnitPrice: r.baseUnitPrice,
          unitCost: r.baseUnitPrice,
          discountType: r.lineDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
          discountValue: r.lineDiscountValue,
          salePrice: r.suggestedSellPrice,
        })),
      };

      const res = await updatePurchaseInvoice(editingInvoiceId, payload);
      if (res.success) {
        showToast('تم تعديل الفاتورة وتحديث المخزن بنجاح!', 'success');
        setIsEditInvoiceOpen(false);
        await refreshData();
      } else {
        showToast(res.error || 'فشل تعديل الفاتورة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء تعديل الفاتورة', 'error');
    } finally {
      setIsSavingEditInvoice(false);
    }
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!invoiceToDelete) return;
    try {
      const res = await deletePurchaseInvoice(invoiceToDelete.id);
      if (res.success) {
        showToast(`تم حذف الفاتورة ${invoiceToDelete.invoiceNumber} وإلغاء أرصدتها من المخزن`, 'success');
        setInvoiceToDelete(null);
        await refreshData();
      } else {
        showToast(res.error || 'فشل حذف الفاتورة', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء حذف الفاتورة', 'error');
    }
  };

  // -------------------------------------------------------------
  // SHARED MODALS (Available in both Workspace & Grid Views)
  // -------------------------------------------------------------
  const renderSharedModals = () => (
    <>
          {/* ========================================================= */}
          {/* MODAL: تعديل بيانات الشركة                               */}
          {/* ========================================================= */}
          {isEditCompanyOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden" dir="rtl">
                <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                  <h3 className="font-extrabold text-base flex items-center gap-2">
                    <Pencil className="w-5 h-5 text-indigo-400" />
                    تعديل بيانات الشركة / المورد
                  </h3>
                  <button
                    onClick={() => setIsEditCompanyOpen(false)}
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
    
                <form onSubmit={handleSaveEditCompany} className="p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      اسم الشركة <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={editCompanyName}
                      onChange={e => setEditCompanyName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white rounded-xl border border-slate-300 font-bold text-slate-900 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      autoFocus
                    />
                  </div>
    
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        اسم المندوب
                      </label>
                      <input
                        type="text"
                        value={editCompanyContact}
                        onChange={e => setEditCompanyContact(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        الهاتف
                      </label>
                      <input
                        type="text"
                        value={editCompanyPhone}
                        onChange={e => setEditCompanyPhone(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      />
                    </div>
                  </div>
    
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      ملاحظات
                    </label>
                    <textarea
                      rows={2}
                      value={editCompanyNotes}
                      onChange={e => setEditCompanyNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
    
                  <div className="pt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditCompanyOpen(false)}
                      className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={isUpdatingCompany}
                      className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isUpdatingCompany ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
    
          {/* ========================================================= */}
          {/* MODAL: تأكيد حذف الشركة                                  */}
          {/* ========================================================= */}
          {companyToDelete && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden" dir="rtl">
                <div className="p-6 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
                    <AlertTriangle className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 mb-2">
                    حذف شركة «{companyToDelete.name}»؟
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed mb-6">
                    هل أنت متأكد من رغبتك في حذف هذه الشركة من قائمة الشركات؟ سيتم الاحتفاظ بالأصناف والفواتير السابقة مع إزالة ملف الشركة من السجل.
                  </p>
    
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setCompanyToDelete(null)}
                      className="px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                    >
                      إلغاء وتراجع
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingCompany}
                      onClick={handleConfirmDeleteCompany}
                      className="px-6 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{isDeletingCompany ? 'جاري الحذف...' : 'نعم، حذف الشركة'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
    
          {/* ========================================================= */}
          {/* MODAL: تعديل فاتورة شركة (Section CRUD Invoices)          */}
          {/* ========================================================= */}
          {isEditInvoiceOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white w-full max-w-6xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[95vh]" dir="rtl">
                {/* Header */}
                <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <h3 className="font-extrabold text-base flex items-center gap-2">
                      <Pencil className="w-4 h-4 text-amber-400" />
                      تعديل فاتورة التوريد والشراء — {editInvoiceNumber}
                    </h3>
                    <p className="text-xs text-slate-400">
                      يمكنك تعديل كميات الأصناف، الأسعار، نسب الخصومات، أو إضافة أصناف جديدة وتعديل الإجمالي
                    </p>
                  </div>
                  <button
                    onClick={() => setIsEditInvoiceOpen(false)}
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
    
                {/* Meta bar */}
                <div className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      تاريخ الفاتورة
                    </label>
                    <input
                      type="date"
                      value={editInvoiceDate}
                      onChange={e => setEditInvoiceDate(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      رقم الفاتورة
                    </label>
                    <input
                      type="text"
                      value={editInvoiceNumber}
                      onChange={e => setEditInvoiceNumber(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      ملاحظات
                    </label>
                    <textarea rows={3}
                      aria-label="ملاحظات تعديل فاتورة الشراء" value={editInvoiceNotes}
                      onChange={e => setEditInvoiceNotes(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                    <button type="button" onClick={async()=>{const result=await updateDocumentNotes('purchase',editingInvoiceId,editInvoiceNotes);showToast(result.success?'تم حفظ الملاحظات دون تغيير السداد':result.error || 'تعذر الحفظ',result.success?'success':'error');}} className="min-h-11 text-xs text-indigo-700">حفظ الملاحظات فقط</button>
                  </div>
                </div>
    
                {/* Rows Table */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-700 font-extrabold pb-2 bg-slate-100/70 rounded-xl">
                          <th className="py-3 px-2 w-8 text-center">#</th>
                          <th className="py-3 px-2 min-w-[220px]">اسم الصنف</th>
                          <th className="py-3 px-2 w-24 text-center">طريقة الشراء</th>
                          <th className="py-3 px-2 w-40 text-center">الكمية</th>
                          <th className="py-3 px-2 w-32">السعر</th>
                          <th className="py-3 px-2 w-28">الخصم</th>
                          <th className="py-3 px-2 w-24 text-indigo-700 font-extrabold text-center">صافي التكلفة</th>
                          <th className="py-3 px-2 w-28 text-slate-900 font-extrabold text-center">الصافي</th>
                          <th className="py-3 px-1 w-10 text-center"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {editInvoiceRows.map((row, idx) => {
                          const calculatedLine = editInvoiceCalculation.lines[idx];
                          return (
                            <tr key={row.id} className="hover:bg-slate-50/50">
                              <td className="py-2 px-1 text-center font-mono text-slate-400">{idx + 1}</td>
                              <td className="py-2 px-2 relative min-w-[240px]">
                                <SearchableProductSelect
                                  products={products}
                                  selectedProductId={row.productId}
                                  customProductName={!row.isExisting ? row.productName : undefined}
                                  allowCustomName={true}
                                  onSelectProduct={p => handleEditProductSelect(row.id, p)}
                                  onCustomProductName={name => {
                                    updateEditRow(row.id, {
                                      productName: name,
                                      productId: '',
                                      isExisting: false,
                                    });
                                  }}
                                  placeholder="ابحث بالاسم أو اكتب اسم الصنف..."
                                  showStockInfo={true}
                                  showPriceInfo={true}
                                  autoFocus={editFocusRowId === row.id}
                                />
                              </td>
                              {/* Purchase Mode Toggle */}
                              <td className="py-2 px-1 text-center">
                                <div className="inline-flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-xs">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleEditPurchaseMode(row.id, 'cartons')}
                                    className={`px-3 py-1.5 text-[10px] font-black transition-colors cursor-pointer ${
                                      row.purchaseMode === 'cartons'
                                        ? 'bg-info text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white'
                                    }`}
                                  >
                                    كرتونة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleEditPurchaseMode(row.id, 'pieces')}
                                    className={`px-3 py-1.5 text-[10px] font-black transition-colors cursor-pointer ${
                                      row.purchaseMode === 'pieces'
                                        ? 'bg-info text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white'
                                    }`}
                                  >
                                    قطعة
                                  </button>
                                </div>
                              </td>

                              {/* Quantity: Single Input based on Mode */}
                              <td className="py-2 px-2">
                                {row.purchaseMode === 'cartons' ? (
                                  <div className="space-y-1">
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="عدد الكراتين"
                                      value={row.cartonsCount || ''}
                                      onChange={e => updateEditRow(row.id, { cartonsCount: Math.max(0, parseInt(e.target.value) || 0) })}
                                      className="w-full px-2 py-1.5 text-center bg-white rounded-lg border border-indigo-200 font-mono font-bold text-xs text-indigo-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                      title="عدد الكراتين المستلمة"
                                    />
                                    <div className="flex items-center justify-between text-[10px] text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                                      <span className="shrink-0">قطع/ك:</span>
                                      <input
                                        type="number"
                                        min="1"
                                        value={row.piecesPerCarton}
                                        onChange={e => updateEditRow(row.id, { piecesPerCarton: Math.max(0, parseInt(e.target.value) || 0) })}
                                        className="w-10 text-center bg-white border border-slate-300 rounded font-mono font-bold text-[10px] py-0.5 text-slate-700 focus:outline-hidden"
                                        title="عدد القطع داخل الكرتونة الواحدة"
                                      />
                                      <span className="font-bold text-indigo-700 shrink-0">
                                        = {(row.cartonsCount * (row.piecesPerCarton || 1))} ق
                                      </span>
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="عدد القطع"
                                      value={row.loosePiecesCount || ''}
                                      onChange={e => updateEditRow(row.id, { loosePiecesCount: Math.max(0, parseInt(e.target.value) || 0) })}
                                      className="w-full px-2 py-1.5 text-center bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                      title="عدد القطع المستلمة"
                                    />
                                    <div className="text-[10px] text-center font-bold text-slate-600 bg-slate-50 py-0.5 rounded mt-1 border border-slate-200">
                                      {(row.loosePiecesCount || 0)} قطعة
                                    </div>
                                  </div>
                                )}
                              </td>

                              {/* Buy Price */}
                              <td className="py-2 px-2">
                                {row.purchaseMode === 'cartons' ? (
                                  <div>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.5"
                                      placeholder="سعر الكرتونة"
                                      value={row.cartonPrice || ''}
                                      onChange={e => {
                                        const cPrice = Number(e.target.value) || 0;
                                        const pack = Math.max(1, row.piecesPerCarton || 1);
                                        updateEditRow(row.id, {
                                          cartonPrice: cPrice,
                                          baseUnitPrice: pack > 0 ? roundMoney(cPrice / pack) : 0,
                                        });
                                      }}
                                      className="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                      title="سعر شراء الكرتونة"
                                    />
                                    <div className="text-[10px] text-center text-slate-500 mt-1">
                                      القطعة: <span className="font-mono font-bold text-slate-700">{row.baseUnitPrice.toFixed(2)}</span> ج
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.1"
                                      placeholder="سعر القطعة"
                                      value={row.baseUnitPrice || ''}
                                      onChange={e => {
                                        const uPrice = Number(e.target.value) || 0;
                                        const pack = Math.max(1, row.piecesPerCarton || 1);
                                        updateEditRow(row.id, {
                                          baseUnitPrice: uPrice,
                                          cartonPrice: roundMoney(uPrice * pack),
                                        });
                                      }}
                                      className="w-full px-2 py-1.5 bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                                      title="سعر شراء القطعة"
                                    />
                                    <div className="text-[10px] text-center text-slate-400 mt-1">
                                      سعر القطعة
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-1">
                                <DiscountInput
                                  value={row.lineDiscountValue || ''}
                                  type={row.lineDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                                  onChangeValue={raw =>
                                    updateEditRow(row.id, { lineDiscountValue: Math.max(0, Number(raw) || 0) })
                                  }
                                  onToggleType={() =>
                                    updateEditRow(row.id, {
                                      lineDiscountType: row.lineDiscountType === 'PERCENT' ? 'FIXED' : 'PERCENT',
                                    })
                                  }
                                  ariaLabel={`خصم ${row.productName}`}
                                />
                              </td>
                              <td className="py-2 px-1 font-mono font-extrabold text-indigo-700 text-center">
                                <div>{calculatedLine ? calculatedLine.finalNetUnitPrice.toFixed(2) : '—'} ج</div>
                                {row.purchaseMode === 'cartons' && calculatedLine && (
                                  <div className="text-[10px] font-normal text-indigo-500 mt-0.5">
                                    {(calculatedLine.finalNetUnitPrice * (row.piecesPerCarton || 1)).toFixed(2)} ج/ك
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-1 font-mono font-extrabold text-slate-900 text-center">
                                {calculatedLine ? calculatedLine.finalNetLineTotal.toLocaleString('en-US') : '—'} ج
                              </td>
                              <td className="py-2 px-1 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeEditRow(row.id)}
                                  className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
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
    
                  <div ref={editAddRowFooterRef} className="scroll-mb-40">
                    <button type="button" onClick={addEditRow} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
                      <Plus aria-hidden="true" className="h-5 w-5" />
                      <span>إضافة سطر صنف آخر</span>
                    </button>
                  </div>
                </div>
    
                {/* Bottom summary and submit */}
                <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 bg-white rounded-2xl border border-slate-200">
                      <span className="block text-[11px] text-slate-500 mb-0.5">الإجمالي قبل الخصم</span>
                      <span className="font-mono font-bold text-slate-800 text-sm">
                        {editInvoiceCalculation.grossTotal.toLocaleString('en-US')} ج.م
                      </span>
                    </div>
                    <div className="p-3 bg-white rounded-2xl border border-slate-200">
                      <span className="block text-[11px] text-slate-500 mb-0.5">خصومات الأصناف</span>
                      <span className="font-mono font-bold text-emerald-600 text-sm">
                        -{editInvoiceCalculation.totalLineDiscounts.toLocaleString('en-US')} ج.م
                      </span>
                    </div>
                    <div className="p-3 bg-white rounded-2xl border border-slate-200">
                      <span className="block text-[11px] text-slate-600 mb-1 font-bold">خصم عام على الفاتورة</span>
                      <DiscountInput
                        value={editInvoiceDiscountValue || ''}
                        type={editInvoiceDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                        fullWidth
                        onChangeValue={raw => setEditInvoiceDiscountValue(Math.max(0, Number(raw) || 0))}
                        onToggleType={() =>
                          setEditInvoiceDiscountType(prev => (prev === 'PERCENT' ? 'FIXED' : 'PERCENT'))
                        }
                        ariaLabel="خصم عام على الفاتورة"
                      />
                    </div>
                    <div className="p-3 bg-indigo-50/80 rounded-2xl border border-indigo-200">
                      <span className="block text-[11px] text-indigo-700 font-extrabold mb-0.5">
                        الصافي النهائي بعد التعديل
                      </span>
                      <span className="font-mono font-extrabold text-indigo-900 text-base">
                        {editInvoiceCalculation.finalNetTotal.toLocaleString('en-US')} ج.م
                      </span>
                    </div>
                  </div>
    
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-slate-600 font-bold">طريقة السداد:</label>
                      <select
                        value={editPaymentStatus}
                        onChange={e => setEditPaymentStatus(e.target.value as any)}
                        className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="paid">مدفوعة نقداً بالكامل</option>
                        <option value="credit">آجل على الشركة</option>
                        <option value="partial">سداد جزئي</option>
                      </select>
                      {editPaymentStatus==='partial' && <label className="block text-xs mt-2">المدفوع الفعلي<input aria-label="المدفوع الفعلي" type="number" min="0" step="0.01" value={editPaidAmount} onChange={event=>setEditPaidAmount(Number(event.target.value))} className="block border rounded-lg p-2" /></label>}
                    </div>
    
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditInvoiceOpen(false)}
                        className="px-4 py-2.5 rounded-2xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        disabled={isSavingEditInvoice}
                        onClick={handleSaveEditInvoice}
                        className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-2xl shadow-xs transition-colors cursor-pointer flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isSavingEditInvoice ? 'جاري الحفظ...' : 'حفظ تعديلات الفاتورة وتحديث المخزن'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
    
          {/* ========================================================= */}
          {/* MODAL: تأكيد حذف الفاتورة                                 */}
          {/* ========================================================= */}
          {invoiceToDelete && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden" dir="rtl">
                <div className="p-6 text-center">
                  <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
                    <AlertTriangle className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 mb-2">
                    حذف الفاتورة {invoiceToDelete.invoiceNumber}؟
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed mb-6">
                    سيؤدي حذف هذه الفاتورة إلى خصم الكميات المستلمة بها من أرصدة المخزن المتاحة للحفاظ على تطابق الجرد الفعلي. هل تريد الاستمرار؟
                  </p>
    
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setInvoiceToDelete(null)}
                      className="px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                    >
                      إلغاء وتراجع
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteInvoice}
                      className="px-6 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>نعم، حذف الفاتورة</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
    
          {/* ========================================================= */}
          {/* MODAL: استعراض تفاصيل الفاتورة وطباعتها                   */}
          {/* ========================================================= */}
          {viewingInvoice && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]" dir="rtl">
                <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <h3 className="font-extrabold text-base flex items-center gap-2">
                      <Receipt className="w-5 h-5 text-indigo-400" />
                      فاتورة توريد رسمية — {viewingInvoice.invoiceNumber}
                    </h3>
                    <p className="text-xs text-slate-400">
                      شركة التوريد: {viewingInvoice.supplierName} • التاريخ: {viewingInvoice.date?.slice(0, 10)}
                    </p>
                  </div>
                  <button
                    onClick={() => setViewingInvoice(null)}
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
    
                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
                    <div>
                      <span className="block text-slate-500 font-bold">الشركة / المورد:</span>
                      <span className="font-extrabold text-slate-900">{viewingInvoice.supplierName}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 font-bold">حالة السداد:</span>
                      <span className="font-bold text-emerald-700">
                        {viewingInvoice.paymentStatus === 'paid' ? 'مدفوعة نقداً' : viewingInvoice.paymentStatus === 'credit' ? 'آجل' : 'سداد جزئي'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-500 font-bold">مسجل الفاتورة:</span>
                      <span className="font-medium text-slate-700">{viewingInvoice.performedBy || 'مدير النظام'}</span>
                    </div>
                    <div>
                      <span className="block text-slate-500 font-bold">الكمية الكلية:</span>
                      <span className="font-mono font-bold text-slate-900">{viewingInvoice.totalPieces} قطعة</span>
                    </div>
                  </div>
    
                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="w-full text-start text-xs">
                      <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3">#</th>
                          <th className="py-2.5 px-3">اسم الصنف</th>
                          <th className="py-2.5 px-3 text-center">الكمية</th>
                          <th className="py-2.5 px-3">سعر الشراء</th>
                          <th className="py-2.5 px-3">الخصم</th>
                          <th className="py-2.5 px-3">الصافي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewingInvoice.items.map((item, i) => (
                          <tr key={item.id || i}>
                            <td className="py-2.5 px-3 text-slate-400 font-mono">{i + 1}</td>
                            <td className="py-2.5 px-3 font-bold text-slate-900">{item.productName}</td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-800">{item.pieces} ق</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">{(item.originalUnitPrice || item.unitCost).toFixed(2)} ج</td>
                            <td className="py-2.5 px-3 font-mono text-emerald-600 font-bold">
                              {item.discountAmount > 0 ? `-${item.discountAmount.toFixed(2)} ج` : '0'}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                              {(item.subtotalNet || (item.pieces * item.unitCost)).toFixed(2)} ج
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
    
                  <div className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-100 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-slate-600">إجمالي الخصومات: </span>
                      <strong className="text-emerald-700 font-mono">{(viewingInvoice.totalDiscounts || 0).toLocaleString('en-US')} ج.م</strong>
                    </div>
                    <div>
                      <span className="text-slate-700 font-bold">الصافي الإجمالي المطلوب: </span>
                      <strong className="font-mono text-xl font-black text-indigo-900">{(viewingInvoice.netTotal || 0).toLocaleString('en-US')} ج.م</strong>
                    </div>
                      <InvoiceNotes notes={viewingInvoice.notes} />
                  </div>
                </div>
    
                <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                  <button
                    onClick={() =>
                      printInvoicePdf(
                        { type: 'purchase', data: viewingInvoice },
                        { profile: 'STANDARD_WIDE' }
                      )
                    }
                    className="flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة الفاتورة</span>
                  </button>
                  <button
                    onClick={() => setViewingInvoice(null)}
                    className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            </div>
          )}
    </>
  );

  // -------------------------------------------------------------
  // VIEW: SINGLE COMPANY ISOLATED WORKSPACE
  // -------------------------------------------------------------
  if (activeCompany) {
    return (
      <PageContainer>
        {/* Top Navigation & Workspace Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-border-default shadow-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/companies')}
              className="p-2.5 rounded-xl bg-surface-muted hover:bg-border-default text-text-muted hover:text-text-heading transition-colors cursor-pointer border border-border-default"
              title="العودة لقائمة الشركات"
            >
              <ArrowLeft className="w-5 h-5 rotate-180" />
            </button>
            <div className="w-11 h-11 rounded-xl bg-info-bg border border-info/20 flex items-center justify-center text-info font-bold text-lg">
              <Building2 className="w-6 h-6 stroke-[1.75]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-text-heading">{activeCompany.name}</h1>
                <span className="text-[11px] px-2 py-0.5 bg-info-bg text-info font-bold rounded-lg border border-info/15">
                  مساحة عمل معزولة
                </span>
              </div>
              <p className="text-xs text-text-muted mt-0.5">
                {activeCompany.contactPerson ? `المندوب: ${activeCompany.contactPerson}` : 'شركة توريد مسجلة'}{' '}
                {activeCompany.phone && `• الهاتف: ${activeCompany.phone}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
            {currentUser?.role === 'admin' && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => handleOpenEditCompany(activeCompany)}
                  title="تعديل اسم وبيانات الشركة"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>تعديل الشركة</span>
                </Button>

                <Button
                  variant="danger"
                  onClick={() => setCompanyToDelete({ id: activeCompany.id, name: activeCompany.name })}
                  title="حذف الشركة"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </Button>

                <Button
                  variant="primary"
                  onClick={() => navigate(`/stock-in?supplier=${encodeURIComponent(activeCompany.id)}`)}
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>فاتورة شراء جديدة</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Financial KPI Badges for Active Company (Section 3.2.b) */}
        {companyFinancials && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="p-4 bg-white rounded-3xl border border-slate-200 shadow-2xs">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mb-1">
                <Boxes className="w-4 h-4 text-indigo-500" />
                قيمة بضاعة بالمخزن
              </span>
              <span className="font-mono text-xl font-extrabold text-slate-900">
                {companyFinancials.stockNetValuation.toLocaleString('en-US')}{' '}
                <span className="text-xs font-sans text-slate-500">ج.م</span>
              </span>
              <span className="block text-[11px] text-slate-400 mt-0.5 font-medium">
                بمتوسط تكلفة الشراء
              </span>
            </div>

            <div className="p-4 bg-white rounded-3xl border border-slate-200 shadow-2xs">
              <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 mb-1">
                <Tag className="w-4 h-4" />
                خصومات المورد المكتسبة
              </span>
              <span className="font-mono text-xl font-extrabold text-emerald-600">
                +{companyFinancials.totalEarnedDiscounts.toLocaleString('en-US')}{' '}
                <span className="text-xs font-sans">ج.م</span>
              </span>
              <span className="block text-[11px] text-emerald-700 mt-0.5 font-medium">
                وفر ومكسب صافي من الشركة
              </span>
            </div>

            <div className="p-4 bg-white rounded-3xl border border-slate-200 shadow-2xs">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mb-1">
                <Receipt className="w-4 h-4 text-slate-500" />
                إجمالي فواتير الشراء
              </span>
              <span className="font-mono text-xl font-extrabold text-slate-900">
                {companyFinancials.totalPurchasesNet.toLocaleString('en-US')}{' '}
                <span className="text-xs font-sans text-slate-500">ج.م</span>
              </span>
              <span className="block text-[11px] text-slate-400 mt-0.5 font-medium">
                {companyInvoices.length} فواتير توريد مسجلة
              </span>
            </div>

            <button type="button" onClick={() => navigate('/accounts')} className="p-4 text-start bg-white rounded-3xl border border-slate-200 shadow-2xs hover:border-indigo-300">
              <span className={`flex items-center gap-1.5 text-xs font-bold mb-1 ${companyFinancials.creditBalance > 0 ? 'text-indigo-700' : (companyFinancials.remainingBalance ?? 0) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                <DollarSign className="w-4 h-4" />
                {companyFinancials.creditBalance > 0 ? 'لنا فلوس عند الشركة' : (companyFinancials.remainingBalance ?? 0) > 0 ? 'المتبقي للشركة (آجل)' : 'الحساب خالص بالكامل'}
              </span>
              <span className={`font-mono text-xl font-extrabold ${companyFinancials.creditBalance > 0 ? 'text-indigo-700' : (companyFinancials.remainingBalance ?? 0) > 0 ? 'text-amber-800' : 'text-emerald-700'}`}>
                {Math.max(companyFinancials.remainingBalance ?? 0, companyFinancials.creditBalance).toLocaleString('en-US')}{' '}
                <span className="text-xs font-sans">ج.م</span>
              </span>
              <span className="block text-[11px] text-slate-500 mt-0.5 font-medium">
                فتح دليل الحسابات وإصدار فاتورة سداد
              </span>
            </button>
          </div>
        )}

        {/* Internal Tabs: Invoices | Products | Returns */}
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="flex items-center border-b border-slate-200 px-3 sm:px-6 pt-3 bg-slate-50/50 gap-2 overflow-x-auto no-scrollbar whitespace-nowrap">
            <button
              onClick={() => setCompanyTab('invoices')}
              className={`pb-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                companyTab === 'invoices'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>فواتير الشركة ({companyInvoices.length})</span>
            </button>
            <button
              onClick={() => setCompanyTab('products')}
              className={`pb-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                companyTab === 'products'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Boxes className="w-4 h-4" />
              <span>أصناف الشركة ({companyProducts.length})</span>
            </button>
            <button
              onClick={() => setCompanyTab('returns')}
              className={`pb-3 px-4 font-bold text-xs flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                companyTab === 'returns'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>مرتجعات للشركة ({companyReturns.length})</span>
            </button>
          </div>

          {/* TAB 1: Invoices */}
          {companyTab === 'invoices' && (
            <div className="p-6">
              {companyInvoices.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <FileText className="w-12 h-12 mx-auto mb-3 text-slate-300 stroke-1" />
                  <p className="font-bold text-sm text-slate-600">لا توجد فواتير شراء مسجلة لهذه الشركة حتى الآن</p>
                  <p className="text-xs text-slate-400 mt-1">اضغط على زر «+ فاتورة شراء جديدة» بالأعلى لإضافة أول فاتورة</p>
                </div>
              ) : (
                <>
                  {/* Desktop Invoices Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-extrabold pb-2">
                          <th className="py-3 px-3">رقم الفاتورة</th>
                          <th className="py-3 px-3">التاريخ</th>
                          <th className="py-3 px-3">الأصناف</th>
                          <th className="py-3 px-3">الكمية الإجمالية</th>
                          <th className="py-3 px-3">الإجمالي قبل الخصم</th>
                          <th className="py-3 px-3">الخصومات المكتسبة</th>
                          <th className="py-3 px-3 font-extrabold text-slate-900">الصافي النهائي</th>
                          <th className="py-3 px-3">الحالة</th>
                          <th className="py-3 px-3 text-center">الإجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {companyInvoices.map(inv => (
                          <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3.5 px-3 font-mono font-bold text-indigo-600">{inv.invoiceNumber}</td>
                            <td className="py-3.5 px-3 font-mono text-slate-600">{inv.date?.slice(0, 10)}</td>
                            <td className="py-3.5 px-3 font-bold text-slate-800">{inv.itemsCount || inv.items.length} صنف</td>
                            <td className="py-3.5 px-3 font-mono text-slate-600">{inv.totalPieces} قطعة</td>
                            <td className="py-3.5 px-3 font-mono text-slate-500">{(inv.totalGross || 0).toLocaleString('en-US')} ج</td>
                            <td className="py-3.5 px-3 font-mono text-emerald-600 font-bold">
                              -{(inv.totalDiscounts || 0).toLocaleString('en-US')} ج
                            </td>
                            <td className="py-3.5 px-3 font-mono font-extrabold text-slate-900 text-sm">
                              {(inv.netTotal || 0).toLocaleString('en-US')} ج
                            </td>
                            <td className="py-3.5 px-3">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                مؤكدة
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  onClick={() => setViewingInvoice(inv)}
                                  className="p-1.5 rounded-lg text-slate-600 hover:text-indigo-600 hover:bg-slate-100 transition-colors cursor-pointer"
                                  title="عرض تفاصيل الفاتورة"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>

                                {currentUser?.role === 'admin' && (
                                  <>
                                    <button
                                      onClick={(e) => handleOpenEditInvoice(inv, e)}
                                      className="p-1.5 rounded-lg text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 transition-colors cursor-pointer"
                                      title="تعديل الفاتورة والأصناف والأسعار"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>

                                    <button
                                      onClick={() => setInvoiceToDelete(inv)}
                                      className="p-1.5 rounded-lg text-rose-600 hover:text-rose-800 hover:bg-rose-50 transition-colors cursor-pointer"
                                      title="حذف الفاتورة"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Invoices Cards */}
                  <div className="md:hidden space-y-3">
                    {companyInvoices.map(inv => (
                      <div
                        key={inv.id}
                        className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-indigo-600 text-xs">
                            {inv.invoiceNumber}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            مؤكدة
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800">
                            {inv.itemsCount || inv.items.length} صنف · {inv.totalPieces} قطعة
                          </span>
                          <span className="font-mono text-slate-500 text-[11px]">
                            {inv.date?.slice(0, 10)}
                          </span>
                        </div>

                        <div className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 block">قبل الخصم:</span>
                            <span className="font-mono text-slate-600">{(inv.totalGross || 0).toLocaleString('en-US')} ج</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-emerald-600 block">الخصم:</span>
                            <span className="font-mono text-emerald-600 font-bold">
                              -{(inv.totalDiscounts || 0).toLocaleString('en-US')} ج
                            </span>
                          </div>
                          <div className="text-end">
                            <span className="text-[10px] text-slate-400 block">الصافي:</span>
                            <span className="font-mono font-black text-indigo-900 text-sm">
                              {(inv.netTotal || 0).toLocaleString('en-US')} ج
                            </span>
                          </div>
                        </div>

                        <div className="pt-1 flex items-center gap-1.5 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setViewingInvoice(inv)}
                            className="flex-1 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl flex items-center justify-center gap-1 min-h-[38px] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض الفاتورة</span>
                          </button>

                          {currentUser?.role === 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => handleOpenEditInvoice(inv, e)}
                                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl min-w-[38px] min-h-[38px] flex items-center justify-center cursor-pointer"
                                title="تعديل"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setInvoiceToDelete(inv)}
                                className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl min-w-[38px] min-h-[38px] flex items-center justify-center cursor-pointer"
                                title="حذف"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: Company Products */}
          {companyTab === 'products' && (
            <div className="p-6">
              {companyProducts.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <Boxes className="w-12 h-12 mx-auto mb-3 text-slate-300 stroke-1" />
                  <p className="font-bold text-sm text-slate-600">لا توجد أصناف تابعة لهذه الشركة حتى الآن</p>
                  <p className="text-xs text-slate-400 mt-1">
                    يمكنك كتابة الأصناف مباشرةً داخل فاتورة الشراء وسيتم تسجيلها تلقائياً!
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Products Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-extrabold pb-2">
                          <th className="py-3 px-3">اسم الصنف</th>
                          <th className="py-3 px-3">العبوة</th>
                          <th className="py-3 px-3">الرصيد المتاح</th>
                          <th className="py-3 px-3">رصيد الكراتين</th>
                          <th className="py-3 px-3">سعر الشراء الأساسي</th>
                          <th className="py-3 px-3 text-emerald-700">خصم الصنف %</th>
                          <th className="py-3 px-3 font-extrabold text-indigo-700">متوسط التكلفة</th>
                          <th className="py-3 px-3 font-extrabold text-emerald-700">سعر البيع المقترح</th>
                          <th className="py-3 px-3">إجمالي القيمة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {companyProducts.map(p => {
                          const pack = p.piecesPerCarton || 1;
                          const unpacked = toCartonsAndPieces(p.quantity, pack);
                          return (
                            <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-3.5 px-3 font-bold text-slate-900">{p.name}</td>
                              <td className="py-3.5 px-3 text-slate-500">{pack > 1 ? `${pack} قطعة / كرتونة` : 'قطعة'}</td>
                              <td className="py-3.5 px-3 font-mono font-bold text-slate-800">{p.quantity} ق</td>
                              <td className="py-3.5 px-3 font-mono text-slate-600">
                                {unpacked.cartons > 0 ? `${unpacked.cartons} كرتونة` : '—'}
                                {unpacked.loosePieces > 0 ? ` + ${unpacked.loosePieces} ق` : ''}
                              </td>
                              <td className="py-3.5 px-3 font-mono text-slate-500">{(p.costPrice || 0).toFixed(2)} ج</td>
                              <td className="py-3.5 px-3 font-mono font-bold text-emerald-700">
                                {p.defaultDiscountPercent ? `${p.defaultDiscountPercent}%` : '0%'}
                              </td>
                              <td className="py-3.5 px-3 font-mono font-bold text-indigo-700 bg-indigo-50/50 rounded-lg">
                                {(p.costPrice || 0).toFixed(2)} ج
                              </td>
                              <td className="py-3.5 px-3 font-mono font-bold text-emerald-700">
                                {(p.salePrice || p.wholesalePrice || 0).toFixed(2)} ج
                              </td>
                              <td className="py-3.5 px-3 font-mono font-extrabold text-slate-900">
                                {roundMoney(p.quantity * (p.costPrice || 0)).toLocaleString('en-US')} ج
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Products Cards */}
                  <div className="md:hidden space-y-3">
                    {companyProducts.map(p => {
                      const pack = p.piecesPerCarton || 1;
                      const unpacked = toCartonsAndPieces(p.quantity, pack);
                      return (
                        <div
                          key={p.id}
                          className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-sm text-slate-900">{p.name}</div>
                              <span className="text-[11px] text-slate-500">
                                {pack > 1 ? `${pack} قطعة داخل الكرتونة` : 'تباع بالقطعة'}
                              </span>
                            </div>
                            <span className="px-2.5 py-1 bg-slate-100 rounded-lg font-mono font-bold text-xs text-slate-800">
                              {p.quantity} ق
                            </span>
                          </div>

                          <div className="p-2.5 bg-slate-50 rounded-xl grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-[10px] text-slate-400 block">رصيد الكراتين:</span>
                              <span className="font-mono text-slate-700 font-bold">
                                {unpacked.cartons > 0 ? `${unpacked.cartons} كرتونة` : '—'}
                                {unpacked.loosePieces > 0 ? ` + ${unpacked.loosePieces} ق` : ''}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">متوسط التكلفة:</span>
                              <span className="font-mono text-indigo-700 font-bold">
                                {(p.costPrice || 0).toFixed(2)} ج
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">سعر البيع:</span>
                              <span className="font-mono text-emerald-700 font-bold">
                                {(p.salePrice || p.wholesalePrice || 0).toFixed(2)} ج
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">إجمالي قيمة المخزون:</span>
                              <span className="font-mono text-slate-900 font-bold">
                                {roundMoney(p.quantity * (p.costPrice || 0)).toLocaleString('en-US')} ج
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: Company Returns */}
          {companyTab === 'returns' && (
            <div className="p-6">
              {companyReturns.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <RotateCcw className="w-12 h-12 mx-auto mb-3 text-slate-300 stroke-1" />
                  <p className="font-bold text-sm text-slate-600">لا توجد مرتجعات مسجلة لهذه الشركة</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-extrabold pb-2">
                        <th className="py-3 px-3">رقم المرتجع</th>
                        <th className="py-3 px-3">التاريخ</th>
                        <th className="py-3 px-3">الصنف</th>
                        <th className="py-3 px-3">الكمية المرتجعة</th>
                        <th className="py-3 px-3">السعر الصافي المعتمد</th>
                        <th className="py-3 px-3 font-extrabold text-slate-900">إجمالي المبلغ المسترد</th>
                        <th className="py-3 px-3">السبب</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {companyReturns.map(r => (
                        <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-3 font-mono font-bold text-amber-700">{r.id}</td>
                          <td className="py-3.5 px-3 font-mono text-slate-600">{r.timestamp?.slice(0, 10)}</td>
                          <td className="py-3.5 px-3 font-bold text-slate-900">{r.productName}</td>
                          <td className="py-3.5 px-3 font-mono text-slate-700">{r.quantity} قطعة</td>
                          <td className="py-3.5 px-3 font-mono text-slate-600">{(r.netRefundUnitRate || 0).toFixed(2)} ج</td>
                          <td className="py-3.5 px-3 font-mono font-extrabold text-slate-900">
                            {(r.totalRefundAmount || 0).toLocaleString('en-US')} ج
                          </td>
                          <td className="py-3.5 px-3 text-slate-500">{r.reason || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ========================================================= */}
        {/* MODAL: + فاتورة شراء جديدة مع الإضافة اللحظية للأصناف    */}
        {/* ========================================================= */}
        {isNewInvoiceOpen && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs md:flex md:items-center md:justify-center md:p-6 animate-in fade-in duration-150">
            <div
              className="bg-white w-full min-h-screen md:min-h-0 md:max-h-[92vh] md:max-w-5xl md:rounded-3xl shadow-2xl border-0 md:border md:border-slate-200 flex flex-col"
              dir="rtl"
            >
              {/* Header */}
              <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-extrabold text-sm sm:text-base flex items-center gap-2">
                    <span>فاتورة شراء وتوريد — {activeCompany.name}</span>
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 bg-emerald-500/20 text-emerald-300 rounded-full font-bold border border-emerald-400/30 hidden sm:inline">
                    كتالوج الشركة
                  </span>
                </div>
                <button
                  onClick={() => setIsNewInvoiceOpen(false)}
                  className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                  aria-label="إغلاق الفاتورة"
                >
                  ✕
                </button>
              </div>

              {/* Invoice Meta Bar - Compact on Desktop, Accordion on Mobile */}
              <div className="p-3 sm:p-4 bg-slate-50 border-b border-slate-200 shrink-0">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      تاريخ الفاتورة
                    </label>
                    <input
                      type="date"
                      value={invoiceDate}
                      onChange={e => setInvoiceDate(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      رقم فاتورة المورد (اختياري)
                    </label>
                    <input
                      type="text"
                      placeholder="تلقائي ما لم يُدخل..."
                      value={invoiceNumber}
                      onChange={e => setInvoiceNumber(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      ملاحظات الشحنة (اختياري)
                    </label>
                    <input
                      type="text"
                      placeholder="أية ملاحظات خاصة بالشحنة..."
                      aria-label="ملاحظات فاتورة الشراء"
                      value={invoiceNotes}
                      onChange={e => setInvoiceNotes(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white rounded-xl border border-slate-300 text-xs text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Scrollable Rows Container (Unified scroll for mobile & desktop) */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-3 min-h-0">
                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-700 font-extrabold pb-2 bg-slate-100/70 rounded-xl">
                        <th className="py-2.5 px-2 w-8 text-center">#</th>
                        <th className="py-2.5 px-2 min-w-[220px]">اسم الصنف</th>
                        <th className="py-2.5 px-2 w-24 text-center">طريقة الشراء</th>
                        <th className="py-2.5 px-2 w-36 text-center">الكمية</th>
                        <th className="py-2.5 px-2 w-28">السعر</th>
                        <th className="py-2.5 px-2 w-24">الخصم</th>
                        <th className="py-2.5 px-2 w-24 text-indigo-700 font-extrabold text-center">صافي التكلفة</th>
                        <th className="py-2.5 px-2 w-24 text-slate-900 font-extrabold text-center">الإجمالي</th>
                        <th className="py-2.5 px-1 w-8 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invoiceRows.map((row, idx) => {
                        const calculatedLine = invoiceCalculation.lines[idx];
                        return (
                          <tr key={row.id} className="hover:bg-slate-50/50">
                            <td className="py-2 px-1 text-center font-mono text-slate-400">{idx + 1}</td>
                            <td className="py-2 px-2 relative min-w-[220px]">
                              <SearchableProductSelect
                                products={products}
                                filterCompany={activeCompany?.name}
                                quickCreateBrand={activeCompany?.name}
                                quickCreateOnEnter={true}
                                selectedProductId={row.productId}
                                customProductName={!row.isExisting ? row.productName : undefined}
                                allowCustomName={true}
                                onSelectProduct={p => handleProductSelect(row.id, p)}
                                onCustomProductName={name => {
                                  updateRow(row.id, {
                                    productName: name,
                                    productId: '',
                                    isExisting: false,
                                  });
                                }}
                                placeholder="ابحث أو اكتب اسم الصنف..."
                                showStockInfo={true}
                                showPriceInfo={true}
                                autoFocus={focusRowId === row.id}
                              />
                            </td>
                            <td className="py-2 px-1 text-center">
                              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePurchaseMode(row.id, 'cartons')}
                                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition-colors cursor-pointer ${
                                    row.purchaseMode === 'cartons' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                                  }`}
                                >
                                  كرتونة
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePurchaseMode(row.id, 'pieces')}
                                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition-colors cursor-pointer ${
                                    row.purchaseMode === 'pieces' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                                  }`}
                                >
                                  قطعة
                                </button>
                              </div>
                            </td>
                            <td className="py-2 px-2">
                              {row.purchaseMode === 'cartons' ? (
                                <div className="space-y-1">
                                  <input
                                    type="number"
                                    min="1"
                                    placeholder="عدد الكراتين"
                                    value={row.cartonsCount || ''}
                                    onChange={e => updateRow(row.id, { cartonsCount: Math.max(0, parseInt(e.target.value) || 0) })}
                                    className="w-full px-2 py-1 text-center bg-white rounded-lg border border-indigo-200 font-mono font-bold text-xs text-indigo-900"
                                  />
                                  <div className="flex items-center justify-between text-[10px] text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                                    <span>عبوة:</span>
                                    <input
                                      type="number"
                                      min="1"
                                      value={row.piecesPerCarton}
                                      onChange={e => updateRow(row.id, { piecesPerCarton: Math.max(0, parseInt(e.target.value) || 0) })}
                                      className="w-8 text-center bg-white border border-slate-300 rounded font-mono font-bold text-[10px] py-0.5"
                                    />
                                    <span className="font-bold text-indigo-700">={(row.cartonsCount * (row.piecesPerCarton || 1))} ق</span>
                                  </div>
                                </div>
                              ) : (
                                <input
                                  type="number"
                                  min="1"
                                  placeholder="القطع"
                                  value={row.loosePiecesCount || ''}
                                  onChange={e => updateRow(row.id, { loosePiecesCount: Math.max(0, parseInt(e.target.value) || 0) })}
                                  className="w-full px-2 py-1 text-center bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs"
                                />
                              )}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={row.purchaseMode === 'cartons' ? (row.cartonPrice || '') : (row.baseUnitPrice || '')}
                                onChange={e => {
                                  const val = Number(e.target.value) || 0;
                                  const pack = Math.max(1, row.piecesPerCarton || 1);
                                  if (row.purchaseMode === 'cartons') {
                                    updateRow(row.id, {
                                      cartonPrice: val,
                                      baseUnitPrice: roundMoney(val / pack),
                                    });
                                  } else {
                                    updateRow(row.id, {
                                      baseUnitPrice: val,
                                      cartonPrice: roundMoney(val * pack),
                                    });
                                  }
                                }}
                                className="w-full px-2 py-1 bg-white rounded-lg border border-slate-300 font-mono font-bold text-xs"
                              />
                            </td>
                            <td className="py-2 px-1">
                              <DiscountInput
                                value={row.lineDiscountValue || ''}
                                type={row.lineDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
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
                            </td>
                            <td className="py-2 px-1 font-mono font-bold text-indigo-700 text-center">
                              {calculatedLine ? calculatedLine.finalNetUnitPrice.toFixed(2) : '—'} ج
                            </td>
                            <td className="py-2 px-1 font-mono font-bold text-slate-900 text-center">
                              {calculatedLine ? calculatedLine.finalNetLineTotal.toLocaleString('en-US') : '—'} ج
                            </td>
                            <td className="py-2 px-1 text-center">
                              <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                                title="حذف السطر"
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

                {/* Mobile Line-Item Cards View (No horizontal overflow) */}
                <div className="block md:hidden space-y-3">
                  {invoiceRows.map((row, idx) => {
                    const calculatedLine = invoiceCalculation.lines[idx];
                    return (
                      <div
                        key={row.id}
                        className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3 shadow-2xs"
                      >
                        {/* Row 1: Product Selection & Delete */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <span className="text-[10px] font-bold text-slate-500 mb-1 block">
                              الصنف #{idx + 1}
                            </span>
                            <SearchableProductSelect
                              products={products}
                              filterCompany={activeCompany?.name}
                              quickCreateBrand={activeCompany?.name}
                              quickCreateOnEnter={true}
                              selectedProductId={row.productId}
                              customProductName={!row.isExisting ? row.productName : undefined}
                              allowCustomName={true}
                              onSelectProduct={p => handleProductSelect(row.id, p)}
                              onCustomProductName={name => {
                                updateRow(row.id, {
                                  productName: name,
                                  productId: '',
                                  isExisting: false,
                                });
                              }}
                              placeholder="اختر أو اكتب اسم الصنف..."
                              showStockInfo={false}
                              showPriceInfo={false}
                              autoFocus={focusRowId === row.id}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeRow(row.id)}
                            className="p-2 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer mt-5"
                            aria-label="حذف الصنف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Row 2: Mode Toggle + Quantity */}
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="block text-[10px] font-bold text-slate-600 mb-1">
                              طريقة الشراء
                            </span>
                            <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                              <button
                                type="button"
                                onClick={() => handleTogglePurchaseMode(row.id, 'cartons')}
                                className={`flex-1 py-1 text-[10px] font-bold rounded-md ${
                                  row.purchaseMode === 'cartons' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                                }`}
                              >
                                كرتونة
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePurchaseMode(row.id, 'pieces')}
                                className={`flex-1 py-1 text-[10px] font-bold rounded-md ${
                                  row.purchaseMode === 'pieces' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                                }`}
                              >
                                قطعة
                              </button>
                            </div>
                          </div>

                          <div>
                            <span className="block text-[10px] font-bold text-slate-600 mb-1">
                              {row.purchaseMode === 'cartons' ? 'عدد الكراتين' : 'عدد القطع'}
                            </span>
                            <input
                              type="number"
                              min="1"
                              value={row.purchaseMode === 'cartons' ? (row.cartonsCount || '') : (row.loosePiecesCount || '')}
                              onChange={e => {
                                const val = Math.max(0, parseInt(e.target.value) || 0);
                                if (row.purchaseMode === 'cartons') {
                                  updateRow(row.id, { cartonsCount: val });
                                } else {
                                  updateRow(row.id, { loosePiecesCount: val });
                                }
                              }}
                              className="w-full h-8 px-2 text-center bg-slate-50 rounded-lg border border-slate-200 font-mono text-xs font-bold text-slate-900"
                            />
                          </div>
                        </div>

                        {/* Row 3: Price + Compact Discount */}
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="block text-[10px] font-bold text-slate-600 mb-1">
                              {row.purchaseMode === 'cartons' ? 'سعر الكرتونة' : 'سعر القطعة'}
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={row.purchaseMode === 'cartons' ? (row.cartonPrice || '') : (row.baseUnitPrice || '')}
                              onChange={e => {
                                const val = Number(e.target.value) || 0;
                                const pack = Math.max(1, row.piecesPerCarton || 1);
                                if (row.purchaseMode === 'cartons') {
                                  updateRow(row.id, {
                                    cartonPrice: val,
                                    baseUnitPrice: roundMoney(val / pack),
                                  });
                                } else {
                                  updateRow(row.id, {
                                    baseUnitPrice: val,
                                    cartonPrice: roundMoney(val * pack),
                                  });
                                }
                              }}
                              className="w-full h-11 px-2 bg-slate-50 rounded-lg border border-slate-200 font-mono text-xs font-bold text-slate-900"
                            />
                          </div>

                          <div>
                            <span className="block text-[10px] font-bold text-slate-600 mb-1">
                              الخصم
                            </span>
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

                        {/* Row 4: Totals & Summary Strip */}
                        <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl text-xs">
                          <div>
                            <span className="text-[10px] text-slate-500 block">صافي التكلفة:</span>
                            <span className="font-mono font-bold text-indigo-700">
                              {calculatedLine ? calculatedLine.finalNetUnitPrice.toFixed(2) : '0'} ج.م
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">إجمالي السطر:</span>
                            <span className="font-mono font-black text-slate-900">
                              {calculatedLine ? calculatedLine.finalNetLineTotal.toLocaleString('en-US') : '0'} ج.م
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Row Button */}
                <div ref={addRowFooterRef} className="scroll-mb-40">
                  <button type="button" onClick={addRow} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm font-bold text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
                    <Plus aria-hidden="true" className="h-5 w-5" />
                    <span>إضافة صنف آخر للفاتورة</span>
                  </button>
                </div>
              </div>

              {/* Sticky Checkout Bottom Bar (Responsive) */}
              <div className="sticky bottom-0 bg-white border-t border-slate-200 p-3 sm:p-4 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] z-20 shrink-0 space-y-3">
                {/* 4 Compact Stat Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2 sm:p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] text-slate-500">قبل الخصم</span>
                    <span className="font-mono font-bold text-slate-800 text-xs sm:text-sm">
                      {invoiceCalculation.grossTotal.toLocaleString('en-US')} ج.م
                    </span>
                  </div>

                  <div className="p-2 sm:p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] text-slate-500">خصم الأصناف</span>
                    <span className="font-mono font-bold text-emerald-600 text-xs sm:text-sm">
                      -{invoiceCalculation.totalLineDiscounts.toLocaleString('en-US')} ج.م
                    </span>
                  </div>

                  <div className="p-2 sm:p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] text-slate-600 font-bold">خصم عام</span>
                    <DiscountInput
                      value={invoiceDiscountValue || ''}
                      type={invoiceDiscountType === 'PERCENT' ? 'percentage' : 'fixed'}
                      fullWidth
                      onChangeValue={raw => setInvoiceDiscountValue(Math.max(0, Number(raw) || 0))}
                      onToggleType={() =>
                        setInvoiceDiscountType(prev => (prev === 'PERCENT' ? 'FIXED' : 'PERCENT'))
                      }
                      ariaLabel="خصم عام على الفاتورة"
                      className="mt-0.5"
                      inputClassName="px-0"
                    />
                  </div>

                  <div className="p-2 sm:p-2.5 bg-indigo-50/80 rounded-xl border border-indigo-200">
                    <span className="block text-[10px] text-indigo-700 font-bold">
                      صافي الربح المتوقع
                    </span>
                    <span className="font-mono font-bold text-indigo-900 text-xs sm:text-sm">
                      +{invoiceCalculation.totalExpectedProfit.toLocaleString('en-US')} ج.م
                    </span>
                  </div>
                </div>

                {/* Final Net Total & Actions */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                  <div className="flex items-center justify-between sm:justify-start gap-4">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block">الصافي المطلوب دفعه:</span>
                      <span className="font-mono text-xl sm:text-2xl font-black text-slate-900">
                        {invoiceCalculation.finalNetTotal.toLocaleString('en-US')}{' '}
                        <span className="text-xs font-sans text-slate-600">ج.م</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 border-s border-slate-200 ps-3">
                      <select
                        value={paymentStatus}
                        onChange={e => {
                          const next = e.target.value as 'paid' | 'credit' | 'partial';
                          setPaymentStatus(next);
                          if (next === 'paid') setPaidAmount(invoiceCalculation.finalNetTotal);
                          if (next === 'credit') setPaidAmount(0);
                        }}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="paid">نقدي بالكامل</option>
                        <option value="credit">آجل</option>
                        <option value="partial">سداد جزئي</option>
                      </select>
                      {paymentStatus === 'partial' && (
                        <input
                          type="number"
                          min="0"
                          max={invoiceCalculation.finalNetTotal}
                          step="0.01"
                          value={paidAmount}
                          onChange={event => setPaidAmount(Math.max(0, Number(event.target.value) || 0))}
                          aria-label="المبلغ المدفوع الآن"
                          className="w-24 rounded-xl border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs font-bold text-slate-800"
                          placeholder="المدفوع"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsNewInvoiceOpen(false)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveInvoice}
                      disabled={isSubmittingInvoice}
                      className="flex-1 sm:flex-initial px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isSubmittingInvoice ? 'جاري الحفظ...' : 'حفظ الفاتورة'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Shared Modals (Edit/Delete Company, Edit/Delete/View Invoice) */}
        {renderSharedModals()}
      </PageContainer>
    );
  }

  // -------------------------------------------------------------
  // VIEW: MAIN HUB (COMPANIES GRID) - Section 3.2.a
  // -------------------------------------------------------------
  const filteredCompanies = companies.filter(
    c =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (c.contactPerson && c.contactPerson.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <PageContainer>
      {/* Page Header */}
      <PageHeader
        title="الشركات ومخازنها"
        description="مساحات عمل مخصصة لكل شركة: فواتير الشراء، كتالوج الأصناف، والمرتجعات"
        actions={
          currentUser?.role === 'admin' ? (
            <Button
              variant="primary"
              onClick={() => setIsAddCompanyOpen(prev => !prev)}
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>إضافة شركة جديدة</span>
            </Button>
          ) : undefined
        }
      />

      {/* Inline Quick-Add Card (بديل الـ Popup Modal القديم) */}
      <QuickAddCompanyCard
        isOpen={isAddCompanyOpen}
        onClose={() => setIsAddCompanyOpen(false)}
        onSuccess={async () => {
          await refreshData();
        }}
      />

      {/* Search Bar */}
      <div className="relative">
        <input
          type="text"
          placeholder="ابحث عن شركة، مصنع، أو مندوب..."
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          className="w-full ps-10 pe-4 py-2.5 bg-surface-card rounded-xl border border-border-default text-xs font-medium text-text-heading placeholder:text-text-subtle focus:outline-none focus:border-info focus:ring-1 focus:ring-info shadow-2xs"
        />
        <Search className="w-4 h-4 text-text-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>

      {/* Companies Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCompanies.map((company, cIdx) => {
          const compProducts = products.filter(
            p =>
              p.supplierId === company.id ||
              p.brand?.trim().toLowerCase() === company.name.trim().toLowerCase() ||
              p.supplierName?.trim().toLowerCase() === company.name.trim().toLowerCase()
          );
          const compInvoices = purchaseInvoices.filter(
            (inv: PurchaseInvoice) =>
              inv.supplierId === company.id ||
              inv.supplierName?.trim().toLowerCase() === company.name.trim().toLowerCase()
          );
          const compReturns = returns.filter(
            r =>
              r.direction === 'supplier' &&
              (r.party?.trim().toLowerCase().includes(company.name.trim().toLowerCase()) ||
                compProducts.some(p => p.id === r.productId))
          );

          const stockValuation = compProducts.reduce(
            (sum: number, p) => sum + (p.quantity * (p.costPrice || 0)),
            0
          );
          const purchasesNet = compInvoices.reduce((sum: number, inv: PurchaseInvoice) => sum + (inv.netTotal || 0), 0);
          const discountsEarned = compInvoices.reduce((sum: number, inv: PurchaseInvoice) => sum + (inv.totalDiscounts || 0), 0);
          const returnsAmount = compReturns.reduce((sum: number, r) => sum + (r.totalRefundAmount || 0), 0);
          const account = companyAccounts.find(item =>
            item.partyType === 'supplier' &&
            (item.partyId === company.id || item.partyName.trim().toLowerCase() === company.name.trim().toLowerCase())
          );
          // Supplier net balance is positive when the supplier owes us and
          // negative when we owe the supplier.
          const balance = roundMoney(-(account?.netBalance || 0));

          return (
            <div
              key={`${company.id}-${cIdx}`}
              className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 hover:border-indigo-400 shadow-xs hover:shadow-sm transition-all duration-150 flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-sm shrink-0">
                      <Building2 className="w-5 h-5 stroke-[1.75]" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-slate-900 text-sm truncate">
                        {company.name}
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {compProducts.length} أصناف مسجلة
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {currentUser?.role === 'admin' && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleOpenEditCompany(company, e)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                          title="تعديل اسم وبيانات الشركة"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCompanyToDelete({ id: company.id, name: company.name });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          title="حذف الشركة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Net Financial Position */}
                <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="block text-[10px] text-slate-500 font-medium">صافي الحساب المالي</span>
                    <span className={`text-[11px] font-bold ${balance > 0 ? 'text-rose-600' : balance < 0 ? 'text-emerald-600' : 'text-slate-600'}`}>
                      {balance > 0 ? 'مستحق للشركة (علينا)' : balance < 0 ? 'رصيد دائن (لنا)' : 'مسدد بالكامل'}
                    </span>
                  </div>
                  <span className={`font-mono font-black text-sm tabular-nums ${balance > 0 ? 'text-rose-600' : balance < 0 ? 'text-emerald-600' : 'text-slate-700'}`}>
                    {Math.abs(balance).toLocaleString('en-US')} ج.م
                  </span>
                </div>
              </div>

              {/* Action Buttons: Clean & Functional */}
              <div className="pt-3 mt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/companies/${company.id}`)}
                  className="flex items-center justify-center gap-1.5 py-2 px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  <span>فتح الكتالوج والمخزن</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/stock-in?supplier=${encodeURIComponent(company.id)}`)}
                  className="flex items-center justify-center gap-1.5 py-2 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ فاتورة توريد</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Shared Modals (Edit/Delete Company, Edit/Delete/View Invoice) */}
      {renderSharedModals()}
    </PageContainer>
  );
};
