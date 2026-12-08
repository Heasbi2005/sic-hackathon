/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, PackagePlus, Receipt } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { Product, PurchaseInvoice } from '../types/inventory';
import { PurchaseQuantityMode, roundMoney } from '../utils/financialEngine';
import { generateInvoiceNumber } from '../utils/invoice';
import {
  computePurchaseInvoiceSummary,
  resolveInvoicePayment,
} from '../lib/line-math';
import {
  Button,
  EntryGrid,
  EntryGridColumn,
  EntryGridItemCombobox,
  PageContainer,
  PageHeader,
} from '../components/ui';
import { SearchableCompanySelect } from '../components/common/SearchableCompanySelect';
import { QuickAddCompanyCard } from '../components/common/QuickAddCompanyCard';
import { QuickProductModal } from '../components/common/QuickProductModal';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { InvoiceViewModal } from '../components/invoices/InvoiceViewModal';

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
  lineDiscountValue: number;
  catalogSalePrice?: number | '';
  rowNotes?: string;
  showNoteInput?: boolean;
  isCustomNew: boolean;
}

const createEmptyRow = (suffix?: string): GoodsReceiptRow => ({
  id: `rcv-${Date.now()}-${suffix || Math.random().toString(36).slice(2, 7)}`,
  productId: '',
  productName: '',
  barcode: '',
  purchaseMode: 'cartons',
  cartonsCount: 0,
  piecesPerCarton: 0,
  piecesCount: 0,
  cartonPrice: 0,
  piecePrice: 0,
  lineDiscountValue: 0,
  isCustomNew: false,
});

interface PurchaseDraft {
  selectedCompanyId: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceNotes: string;
  paymentStatus: 'paid' | 'credit' | 'partial';
  paidAmount: number | '';
  generalInvoiceDiscountType: 'PERCENT' | 'FIXED';
  generalInvoiceDiscountValue: number;
  rows: GoodsReceiptRow[];
}

export const StockInPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    lookupBarcode,
    companies: registeredCompanies,
    suppliers,
    createPurchaseInvoice,
    showToast,
    refreshData,
    storeName,
  } = useInventory();
  const { t } = useLocale();
  const { navigate, search } = useRouter();

  const companies = useMemo(
    () => [
      ...registeredCompanies,
      ...suppliers
        .filter(
          s =>
            !registeredCompanies.some(
              c => c.name.trim().toLowerCase() === s.name.trim().toLowerCase()
            )
        )
        .map(s => ({
          id: s.id,
          name: s.name,
          type: 'distributor' as const,
          country: s.city || '',
          createdAt: '',
        })),
    ],
    [registeredCompanies, suppliers]
  );

  const draftKey = `hesabi_draft_${currentUser?.id || 'anon'}_purchases_new`;
  const [draftRestored, setDraftRestored] = useState(false);

  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(
    () => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('supplier') || companies[0]?.id || ''
  );
  const selectedCompany = useMemo(
    () => companies.find(c => c.id === selectedCompanyId) || companies[0],
    [companies, selectedCompanyId]
  );

  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => generateInvoiceNumber());
  const [invoiceDate, setInvoiceDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [invoiceNotes, setInvoiceNotes] = useState<string>('');
  const [showNotes, setShowNotes] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [generalInvoiceDiscountType, setGeneralInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('FIXED');
  const [generalInvoiceDiscountValue, setGeneralInvoiceDiscountValue] = useState<number>(0);
  const [rows, setRows] = useState<GoodsReceiptRow[]>(() => [createEmptyRow('1')]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isNewCompanyOpen, setIsNewCompanyOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [viewingInvoice, setViewingInvoice] = useState<PurchaseInvoice | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [quickProductTargetRowId, setQuickProductTargetRowId] = useState<string | null>(null);
  const [quickProductInitialBarcode, setQuickProductInitialBarcode] = useState<string>('');
  const [unknownBarcodeMap, setUnknownBarcodeMap] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PurchaseDraft;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.some(r => r.productId || r.productName)) {
        if (parsed.selectedCompanyId) setSelectedCompanyId(parsed.selectedCompanyId);
        if (parsed.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
        if (parsed.invoiceDate) setInvoiceDate(parsed.invoiceDate);
        setInvoiceNotes(parsed.invoiceNotes || '');
        setPaymentStatus(parsed.paymentStatus || 'paid');
        setPaidAmount(parsed.paidAmount ?? '');
        setGeneralInvoiceDiscountType(parsed.generalInvoiceDiscountType || 'FIXED');
        setGeneralInvoiceDiscountValue(parsed.generalInvoiceDiscountValue || 0);
        setRows(parsed.rows);
        setDraftRestored(true);
      }
    } catch {
      // ignore corrupt draft
    }
  }, [draftKey]);

  useEffect(() => {
    const p = new URLSearchParams(search);
    const sup = p.get('supplier');
    if (sup) setSelectedCompanyId(sup);
    const pid = p.get('productId');
    if (pid && products.length) {
      const prod = products.find(pr => pr.id === pid);
      if (prod) {
        setRows(prev => {
          if (prev.some(r => r.productId === prod.id)) return prev;
          const empty = prev.find(r => !r.productId && !r.productName);
          if (!empty) return prev;
          return prev.map(r => (r.id === empty.id ? buildRowFromProduct(r.id, prod) : r));
        });
      }
    }
  }, [search, products]);

  useEffect(() => {
    try {
      const hasContent = rows.some(r => r.productId || r.productName.trim());
      if (!hasContent && !invoiceNotes.trim()) {
        window.localStorage.removeItem(draftKey);
        return;
      }
      const payload: PurchaseDraft = {
        selectedCompanyId,
        invoiceNumber,
        invoiceDate,
        invoiceNotes,
        paymentStatus,
        paidAmount,
        generalInvoiceDiscountType,
        generalInvoiceDiscountValue,
        rows,
      };
      window.localStorage.setItem(draftKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota
    }
  }, [
    draftKey,
    selectedCompanyId,
    invoiceNumber,
    invoiceDate,
    invoiceNotes,
    paymentStatus,
    paidAmount,
    generalInvoiceDiscountType,
    generalInvoiceDiscountValue,
    rows,
  ]);

  const discardDraft = () => {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    setInvoiceNumber(generateInvoiceNumber());
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setInvoiceNotes('');
    setPaymentStatus('paid');
    setPaidAmount('');
    setGeneralInvoiceDiscountType('FIXED');
    setGeneralInvoiceDiscountValue(0);
    setRows([createEmptyRow('reset')]);
    setDraftRestored(false);
  };

  function buildRowFromProduct(rowId: string, product: Product): GoodsReceiptRow {
    const pack = Math.max(0, Math.floor(Number(product.piecesPerCarton) || 0));
    const unitCost = Number(product.costPrice) || 0;
    return {
      id: rowId,
      productId: product.id,
      productName: product.name,
      barcode: product.barcode || '',
      purchaseMode: pack > 1 ? 'cartons' : 'pieces',
      cartonsCount: 0,
      piecesPerCarton: pack,
      piecesCount: 0,
      cartonPrice: pack > 0 ? roundMoney(unitCost * pack) : 0,
      piecePrice: unitCost,
      lineDiscountValue: 0,
      catalogSalePrice: '',
      isCustomNew: false,
    };
  }

  const updateRow = useCallback((id: string, updates: Partial<GoodsReceiptRow>) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...updates } : r)));
  }, []);

  const addRow = useCallback(() => {
    setRows(prev => [...prev, createEmptyRow()]);
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows(prev => (prev.length <= 1 ? [createEmptyRow()] : prev.filter(r => r.id !== id)));
  }, []);

  const selectProductForRow = useCallback((rowId: string, prod: Product) => {
    setUnknownBarcodeMap(prev => {
      if (!(rowId in prev)) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setRows(prev => prev.map(r => (r.id === rowId ? buildRowFromProduct(rowId, prod) : r)));
  }, []);

  const handleBarcodeEntry = async (
    rawCode: string,
    rowId?: string
  ): Promise<'handled' | 'not_found' | 'ignore'> => {
    const query = rawCode.trim();
    if (!query) return 'ignore';
    const lookup = await lookupBarcode(query);
    if (lookup.error) {
      showToast(lookup.message || 'تعذر البحث', 'error');
      return 'ignore';
    }
    const matched = lookup.product;
    if (!matched) {
      if (rowId) {
        setUnknownBarcodeMap(prev => ({ ...prev, [rowId]: query }));
      }
      return 'not_found';
    }
    const targetId = rowId || rows.find(r => !r.productId && !r.productName)?.id;
    if (targetId) {
      selectProductForRow(targetId, matched);
      if (lookup.parsed?.gs1Data?.expirationDate) {
        updateRow(targetId, { expiryDate: lookup.parsed.gs1Data.expirationDate });
      }
    } else {
      const next = buildRowFromProduct(`rcv-scan-${Date.now()}`, matched);
      if (lookup.parsed?.gs1Data?.expirationDate) {
        next.expiryDate = lookup.parsed.gs1Data.expirationDate;
      }
      setRows(prev => [...prev, next]);
    }
    return 'handled';
  };

  const handlePasteRows = (tsvRows: string[][]) => {
    let matched = 0;
    let unmatched = 0;
    const unmatchedSamples: string[] = [];
    const newRows: GoodsReceiptRow[] = [];

    for (const cols of tsvRows) {
      const token = (cols[0] || '').trim();
      if (!token) continue;
      const lower = token.toLowerCase();
      const prod = products.find(
        p =>
          !p.isArchived &&
          (p.barcode === token ||
            p.code.toLowerCase() === lower ||
            p.name.trim().toLowerCase() === lower)
      );
      if (!prod) {
        unmatched++;
        unmatchedSamples.push(token);
        continue;
      }
      const row = buildRowFromProduct(`rcv-paste-${Date.now()}-${matched}`, prod);
      const qty = Math.max(0, Math.floor(Number(cols[1]) || 0));
      const price = cols[2] !== undefined && cols[2] !== '' ? Number(cols[2]) : undefined;
      if (row.purchaseMode === 'cartons' && row.piecesPerCarton > 0) {
        row.cartonsCount = qty;
        if (price !== undefined && Number.isFinite(price)) row.cartonPrice = price;
      } else {
        row.purchaseMode = 'pieces';
        row.piecesCount = qty;
        if (price !== undefined && Number.isFinite(price)) row.piecePrice = price;
      }
      newRows.push(row);
      matched++;
    }

    if (newRows.length > 0) {
      setRows(prev => [...prev.filter(r => r.productId || r.productName), ...newRows]);
    }
    return { matched, unmatched, unmatchedSamples };
  };

  const invoiceCalc = useMemo(
    () =>
      computePurchaseInvoiceSummary(
        rows.map(r => ({
          productId: r.productId,
          productName: r.productName,
          purchaseMode: r.purchaseMode,
          cartonsCount: r.cartonsCount,
          piecesPerCarton: r.piecesPerCarton,
          piecesCount: r.piecesCount,
          cartonPrice: r.cartonPrice,
          piecePrice: r.piecePrice,
          lineDiscountType: 'FIXED',
          lineDiscountValue: r.lineDiscountValue,
          catalogSalePrice: typeof r.catalogSalePrice === 'number' ? r.catalogSalePrice : undefined,
        })),
        generalInvoiceDiscountType,
        generalInvoiceDiscountValue
      ),
    [rows, generalInvoiceDiscountType, generalInvoiceDiscountValue]
  );

  const handleSubmitInvoice = async (resetAfterSave = false) => {
    if (isSubmitting) return;
    const activeRows = rows.filter(r => r.productName.trim() || r.productId);
    if (activeRows.length === 0) {
      showToast('أضف صنفاً واحداً على الأقل لاستلامه', 'error');
      return;
    }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.productName.trim() && !r.productId) continue;
      const purchase = invoiceCalc.purchases[i];
      if (purchase.totalUnits <= 0) {
        showToast(`السطر (${i + 1}): أدخل كمية صحيحة أكبر من صفر`, 'error');
        return;
      }
      if (purchase.unitCost <= 0) {
        showToast(`السطر (${i + 1}): أدخل سعر الشراء`, 'error');
        return;
      }
    }

    if (paymentStatus === 'partial') {
      const paid = typeof paidAmount === 'number' ? paidAmount : 0;
      if (paid <= 0 || paid >= invoiceCalc.distribution.finalNetTotal) {
        showToast('أدخل مبلغ سداد جزئي صحيح أكبر من صفر وأقل من الصافي', 'error');
        return;
      }
    }

    const payment = resolveInvoicePayment(
      invoiceCalc.distribution.finalNetTotal,
      paymentStatus,
      paidAmount
    );
    const companyName = selectedCompany?.name || 'مورد عام';

    setIsSubmitting(true);
    try {
      const payload = {
        invoiceNumber: invoiceNumber.trim() || generateInvoiceNumber(),
        supplierName: companyName,
        supplierId:
          suppliers.find(
            s => s.id === selectedCompany?.id || s.name === selectedCompany?.name
          )?.id || selectedCompany?.id,
        date: invoiceDate,
        paymentStatus,
        initialPaidAmount: payment.paidAmount,
        amountPaid: payment.paidAmount,
        paidAmount: payment.paidAmount,
        remainingAmount: payment.remainingAmount,
        notes: invoiceNotes.trim(),
        invoiceDiscountType:
          generalInvoiceDiscountType === 'PERCENT'
            ? ('percentage' as const)
            : ('fixed' as const),
        invoiceDiscountValue: generalInvoiceDiscountValue,
        items: rows
          .map((r, idx) => ({ r, idx }))
          .filter(({ r }) => r.productName.trim() || r.productId)
          .map(({ r, idx }) => {
            const calcLine = invoiceCalc.distribution.lines[idx];
            const purchase = invoiceCalc.purchases[idx];
            return {
              productId: r.productId || undefined,
              productName: r.productName.trim(),
              barcode: r.barcode?.trim() || undefined,
              expiryDate: r.expiryDate || undefined,
              batchNumber: r.batchNumber?.trim() || undefined,
              quantityMode: purchase.mode,
              cartons: purchase.mode === 'cartons' ? purchase.cartons : 0,
              piecesPerCarton: purchase.unitsPerCarton,
              cartonPrice: purchase.mode === 'cartons' ? purchase.cartonPrice : 0,
              pieces: purchase.totalUnits,
              quantity: purchase.totalUnits,
              catalogSalePrice:
                typeof r.catalogSalePrice === 'number' ? r.catalogSalePrice : undefined,
              unitCost: purchase.unitCost,
              originalUnitPrice: purchase.unitCost,
              discountType: 'fixed' as const,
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
        showToast(`تم استلام البضاعة وتوثيق الفاتورة «${res.invoice.invoiceNumber}» بنجاح`);
        window.localStorage.removeItem(draftKey);
        setDraftRestored(false);
        if (!resetAfterSave) {
          setViewingInvoice(res.invoice);
        }
        setInvoiceNumber(generateInvoiceNumber());
        setGeneralInvoiceDiscountValue(0);
        setPaidAmount('');
        setPaymentStatus('paid');
        setInvoiceNotes('');
        setRows([createEmptyRow('1')]);
        await refreshData();
      } else {
        showToast(res.error || 'تعذر حفظ الفاتورة', 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns = useMemo<Array<EntryGridColumn<GoodsReceiptRow>>>(
    () => [
      {
        id: 'item',
        header: 'الصنف',
        widthClass: 'min-w-[220px]',
        validation: row =>
          !row.productName.trim() && (row.cartonsCount > 0 || row.piecesCount > 0)
            ? { level: 'error', message: 'أدخل اسم الصنف' }
            : null,
        renderCell: ({ row, focusNextEditable, registerInputRef, onKeyDown }) => (
          <div className="space-y-0.5">
            <EntryGridItemCombobox
              products={products}
              selectedProductId={row.productId}
              customName={row.isCustomNew ? row.productName : undefined}
              allowCustomName={true}
              placeholder="اسم الصنف / باركود..."
              inputRef={registerInputRef}
              onSelectProduct={prod => {
                selectProductForRow(row.id, prod);
                window.setTimeout(() => focusNextEditable(), 20);
              }}
              onCustomNameChange={name =>
                updateRow(row.id, { productId: '', productName: name, isCustomNew: true })
              }
              onBarcodeOrEnterUnmatched={code => handleBarcodeEntry(code, row.id)}
              unknownBarcode={unknownBarcodeMap[row.id] || null}
              onCreateUnknownBarcode={code => {
                setQuickProductTargetRowId(row.id);
                setQuickProductInitialBarcode(code);
                setIsQuickProductModalOpen(true);
              }}
              onCellKeyDown={onKeyDown}
            />
            {row.showNoteInput && (
              <input
                type="text"
                value={row.rowNotes || ''}
                onChange={e => updateRow(row.id, { rowNotes: e.target.value })}
                placeholder="ملاحظة السطر..."
                className="h-6 w-full rounded border border-border-input bg-surface-page px-1.5 text-[11px] focus:border-brand-600 focus:outline-none"
              />
            )}
          </div>
        ),
      },
      {
        id: 'mode',
        header: 'استلام',
        widthClass: 'w-24',
        align: 'center',
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <button
            ref={registerInputRef}
            type="button"
            title={
              row.purchaseMode === 'cartons'
                ? 'استلام بالكراتين: اكتب عدد الكراتين وسعة الكرتونة'
                : 'استلام بالقطع: أدخل عدد القطع مباشرة بدون كراتين'
            }
            onClick={() =>
              updateRow(row.id, {
                purchaseMode: row.purchaseMode === 'cartons' ? 'pieces' : 'cartons',
              })
            }
            onKeyDown={onKeyDown}
            className="h-9 w-full cursor-pointer rounded border border-border-input bg-surface-muted px-1.5 text-xs font-semibold text-text-heading hover:bg-surface-card"
          >
            {row.purchaseMode === 'cartons' ? 'بالكراتين' : 'بالقطع'}
          </button>
        ),
      },
      {
        id: 'cartons',
        header: 'كراتين',
        widthClass: 'w-20',
        align: 'end',
        disabled: row => row.purchaseMode === 'pieces',
        validation: (row, idx) => {
          if (!row.productId && !row.productName.trim()) return null;
          if (row.purchaseMode === 'cartons' && invoiceCalc.purchases[idx]?.totalUnits <= 0) {
            return { level: 'error', message: 'أدخل عدد الكراتين وسعة الكرتونة' };
          }
          return null;
        },
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            disabled={row.purchaseMode === 'pieces'}
            value={row.cartonsCount}
            onChange={e =>
              updateRow(row.id, { cartonsCount: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
            }
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent text-end text-[15px] tabular-nums focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
          />
        ),
      },
      {
        id: 'pack',
        header: 'عبوات/ك',
        widthClass: 'w-20',
        align: 'end',
        disabled: row => row.purchaseMode === 'pieces',
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            disabled={row.purchaseMode === 'pieces'}
            value={row.piecesPerCarton}
            onChange={e =>
              updateRow(row.id, {
                piecesPerCarton: Math.max(0, Math.floor(Number(e.target.value) || 0)),
              })
            }
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent text-end text-[15px] tabular-nums focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
          />
        ),
      },
      {
        id: 'totalPieces',
        header: 'القطع',
        widthClass: 'w-24',
        align: 'end',
        readOnly: false,
        disabled: row => row.purchaseMode === 'cartons',
        renderCell: ({ row, rowIndex, registerInputRef, onKeyDown }) => {
          if (row.purchaseMode === 'cartons') {
            return (
              <span className="text-[15px] font-semibold tabular-nums text-text-muted">
                {(invoiceCalc.purchases[rowIndex]?.totalUnits || 0).toLocaleString('en-US')}
              </span>
            );
          }
          return (
            <input
              ref={registerInputRef}
              type="number"
              min="0"
              value={row.piecesCount}
              onChange={e =>
                updateRow(row.id, {
                  piecesCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                })
              }
              onKeyDown={onKeyDown}
              className="h-10 w-full bg-transparent text-end text-[15px] font-semibold tabular-nums focus:outline-none"
            />
          );
        },
      },
      {
        id: 'buyPrice',
        header: 'سعر الشراء · ج.م',
        widthClass: 'w-28',
        align: 'end',
        validation: (row, idx) => {
          if ((row.productId || row.productName.trim()) && invoiceCalc.purchases[idx]?.totalUnits > 0 && invoiceCalc.purchases[idx]?.unitCost <= 0) {
            return { level: 'error', message: 'أدخل سعر الشراء' };
          }
          return null;
        },
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            step="0.01"
            value={row.purchaseMode === 'cartons' ? row.cartonPrice : row.piecePrice}
            onChange={e => {
              const val = Math.max(0, Number(e.target.value) || 0);
              if (row.purchaseMode === 'cartons') {
                updateRow(row.id, { cartonPrice: val });
              } else {
                updateRow(row.id, { piecePrice: val });
              }
            }}
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent text-end text-[15px] tabular-nums focus:outline-none"
          />
        ),
      },
      {
        id: 'unitCost',
        header: 'تكلفة القطعة · ج.م',
        widthClass: 'w-24',
        align: 'end',
        readOnly: true,
        renderCell: ({ rowIndex }) => {
          const calcLine = invoiceCalc.distribution.lines[rowIndex];
          const purchase = invoiceCalc.purchases[rowIndex];
          const cost = calcLine?.finalNetUnitPrice ?? purchase?.unitCost ?? 0;
          return (
            <span className="text-[15px] tabular-nums">
              {cost.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          );
        },
      },
      {
        id: 'salePrice',
        header: 'سعر البيع · ج.م',
        widthClass: 'w-24',
        align: 'end',
        renderCell: ({ row, rowIndex, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            step="0.01"
            placeholder="اختياري"
            value={row.catalogSalePrice ?? ''}
            onChange={e =>
              updateRow(row.id, {
                catalogSalePrice: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)),
              })
            }
            onKeyDown={onKeyDown}
            title={
              typeof row.catalogSalePrice === 'number' &&
              row.catalogSalePrice < (invoiceCalc.purchases[rowIndex]?.unitCost || 0)
                ? 'سعر البيع أقل من التكلفة'
                : undefined
            }
            className="h-10 w-full bg-transparent text-end text-[15px] tabular-nums placeholder:text-text-subtle focus:outline-none"
          />
        ),
      },
      {
        id: 'expiry',
        header: 'الصلاحية',
        widthClass: 'w-32',
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="date"
            value={row.expiryDate || ''}
            onChange={e => updateRow(row.id, { expiryDate: e.target.value })}
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent text-sm tabular-nums ltr-isolate focus:outline-none"
          />
        ),
      },
      {
        id: 'discount',
        header: 'خصم · ج.م',
        widthClass: 'w-20',
        align: 'end',
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            step="0.01"
            value={row.lineDiscountValue}
            onChange={e =>
              updateRow(row.id, { lineDiscountValue: Math.max(0, Number(e.target.value) || 0) })
            }
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent text-end text-[15px] tabular-nums focus:outline-none"
          />
        ),
      },
      {
        id: 'lineTotal',
        header: 'الإجمالي · ج.م',
        widthClass: 'w-28',
        align: 'end',
        readOnly: true,
        renderCell: ({ rowIndex }) => {
          const calcLine = invoiceCalc.distribution.lines[rowIndex];
          const purchase = invoiceCalc.purchases[rowIndex];
          const total = calcLine?.finalNetLineTotal ?? purchase?.totalPrice ?? 0;
          return (
            <span className="text-[15px] font-semibold text-text-heading tabular-nums">
              {total.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          );
        },
      },
      {
        id: 'note',
        header: '',
        widthClass: 'w-9',
        align: 'center',
        readOnly: true,
        renderCell: ({ row }) => (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => updateRow(row.id, { showNoteInput: !row.showNoteInput })}
            title="ملاحظة السطر"
            className={`inline-flex size-6 cursor-pointer items-center justify-center rounded ${
              row.rowNotes ? 'text-brand-600' : 'text-text-muted hover:text-text-heading'
            }`}
          >
            <FileText className="size-3.5" />
          </button>
        ),
      },
    ],
    [products, unknownBarcodeMap, invoiceCalc, selectProductForRow, updateRow]
  );

  return (
    <PageContainer className="pb-24">
      <PageHeader
        title="استلام بضاعة"
        secondaryActions={[
          {
            id: 'invoices',
            label: 'فواتير المشتريات',
            icon: <Receipt className="size-4" />,
            onClick: () => navigate('/purchases/invoices'),
          },
        ]}
      />

      <QuickAddCompanyCard
        isOpen={isNewCompanyOpen}
        initialName={newCompanyName}
        onClose={() => {
          setIsNewCompanyOpen(false);
          setNewCompanyName('');
        }}
        onSuccess={company => setSelectedCompanyId(company.id)}
      />

      {/* Compact single-row supplier header strip */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <SearchableCompanySelect
            companies={companies}
            selectedCompanyId={selectedCompanyId}
            onSelectCompany={c => setSelectedCompanyId(c.id)}
            onAddNewCompany={name => {
              if (name) setNewCompanyName(name.trim());
              setIsNewCompanyOpen(true);
            }}
            placeholder="الشركة الموردة..."
            required={true}
          />
        </div>
        <input
          type="text"
          aria-label="رقم الفاتورة"
          value={invoiceNumber}
          onChange={e => setInvoiceNumber(e.target.value)}
          placeholder="رقم الفاتورة..."
          className="h-11 w-44 rounded-md border border-border-input bg-surface-card px-3.5 text-base font-medium text-text-heading ltr-isolate focus:border-brand-600 focus:outline-none"
        />
        <input
          type="date"
          aria-label="تاريخ الاستلام"
          value={invoiceDate}
          onChange={e => setInvoiceDate(e.target.value)}
          className="h-11 w-40 rounded-md border border-border-input bg-surface-card px-3 text-base text-text-heading ltr-isolate focus:border-brand-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShowNotes(prev => !prev)}
          className={`inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-md border px-3.5 text-sm font-medium transition-colors duration-150 ${
            showNotes || invoiceNotes
              ? 'border-brand-600 bg-brand-50 text-brand-700'
              : 'border-border-input bg-surface-card text-text-muted hover:text-text-heading'
          }`}
        >
          <FileText className="size-4" />
          <span>{invoiceNotes ? 'ملاحظة' : '+ ملاحظة'}</span>
        </button>
        {showNotes && (
          <input
            type="text"
            value={invoiceNotes}
            onChange={e => setInvoiceNotes(e.target.value)}
            placeholder="ملاحظات فاتورة الاستلام..."
            className="h-11 w-full rounded-md border border-border-input bg-surface-card px-3.5 text-base text-text-heading focus:border-brand-600 focus:outline-none"
          />
        )}
      </div>

      <EntryGrid
        rows={rows}
        getRowId={r => r.id}
        columns={columns}
        onAddRow={addRow}
        onRemoveRow={removeRow}
        onSaveDocument={() => void handleSubmitInvoice(false)}
        onPasteRows={handlePasteRows}
        onOpenQuickProduct={() => {
          setQuickProductTargetRowId(rows.find(r => !r.productId && !r.productName)?.id || null);
          setQuickProductInitialBarcode('');
          setIsQuickProductModalOpen(true);
        }}
        onOpenScanner={() => setIsScannerOpen(true)}
        draftRestored={draftRestored}
        onDiscardDraft={discardDraft}
        toolbarLabel="بنود فاتورة الاستلام"
      />
      <p className="text-sm text-text-muted">
        استلام بالكراتين: عدد الكراتين × العبوة في الكرتونة. استلام بالقطع: بدّل عمود الاستلام إلى «بالقطع» ثم أدخل الكمية مباشرة.
      </p>

      {/* Sticky Bottom Totals Bar */}
      <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border-default bg-surface-card p-4 shadow-sm md:bottom-2">
        <div className="flex flex-wrap items-center gap-5 text-base">
          <div>
            <span className="text-sm text-text-muted">قبل الخصم: </span>
            <strong className="tabular-nums text-text-heading ltr-isolate">
              {invoiceCalc.distribution.grossTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
            </strong>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-sm text-text-muted">خصم:</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={generalInvoiceDiscountValue}
              onChange={e =>
                setGeneralInvoiceDiscountValue(Math.max(0, Number(e.target.value) || 0))
              }
              className="h-10 w-24 rounded border border-border-input bg-surface-card px-2 text-end text-base tabular-nums focus:border-brand-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                setGeneralInvoiceDiscountType(prev => (prev === 'FIXED' ? 'PERCENT' : 'FIXED'))
              }
              className="h-10 min-w-10 cursor-pointer rounded border border-border-input bg-surface-muted px-2.5 text-sm font-semibold text-text-heading"
            >
              {generalInvoiceDiscountType === 'FIXED' ? 'ج.م' : '%'}
            </button>
          </div>

          <div>
            <span className="text-sm text-text-muted">الصافي للمورد: </span>
            <strong className="text-xl font-bold tabular-nums text-brand-700 ltr-isolate">
              {invoiceCalc.distribution.finalNetTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border-input bg-surface-muted p-1 text-sm">
            {(
              [
                ['paid', 'نقدي'],
                ['credit', 'آجل'],
                ['partial', 'جزئي'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPaymentStatus(mode)}
                className={`min-h-9 cursor-pointer rounded px-3 font-medium transition-colors duration-150 ${
                  paymentStatus === mode
                    ? 'bg-surface-card font-semibold text-text-heading shadow-xs'
                    : 'text-text-muted hover:text-text-heading'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {paymentStatus === 'partial' && (
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={paidAmount}
              onChange={e =>
                setPaidAmount(e.target.value === '' ? '' : Math.max(0, Number(e.target.value)))
              }
              placeholder="المدفوع..."
              aria-label="المبلغ المدفوع"
              className="h-11 w-28 rounded-md border border-border-input bg-surface-card px-2.5 text-end text-base tabular-nums focus:border-brand-600 focus:outline-none"
            />
          )}

          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={isSubmitting}
            onClick={() => void handleSubmitInvoice(true)}
          >
            {t('grid.saveAndNew')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            isLoading={isSubmitting}
            onClick={() => void handleSubmitInvoice(false)}
          >
            {t('grid.save')}
          </Button>
        </div>
      </div>

      <QuickProductModal
        isOpen={isQuickProductModalOpen}
        initialBarcode={quickProductInitialBarcode}
        onClose={() => setIsQuickProductModalOpen(false)}
        onProductCreated={newProd => {
          setIsQuickProductModalOpen(false);
          const targetId =
            quickProductTargetRowId || rows.find(r => !r.productId && !r.productName)?.id;
          if (targetId) {
            selectProductForRow(targetId, newProd);
          } else {
            setRows(prev => [...prev, buildRowFromProduct(`rcv-new-${Date.now()}`, newProd)]);
          }
        }}
      />

      <BarcodeScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={code => {
          setIsScannerOpen(false);
          void handleBarcodeEntry(code);
        }}
      />

      {viewingInvoice && (
        <InvoiceViewModal
          invoice={{ type: 'purchase', data: viewingInvoice }}
          onClose={() => {
            setViewingInvoice(null);
            navigate('/purchases/invoices');
          }}
          storeName={storeName}
        />
      )}
    </PageContainer>
  );
};
