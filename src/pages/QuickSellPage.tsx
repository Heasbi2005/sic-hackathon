/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, FileText, ShoppingCart } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { Product, ProductBatch } from '../types/inventory';
import { calculateShelfLifeStatus, findBestFEFOBatch } from '../utils/financialEngine';
import {
  computeSalesInvoiceSummary,
  resolveInvoicePayment,
  toTotalPieces,
} from '../lib/line-math';
import {
  Button,
  ConfirmDialog,
  EntryGrid,
  EntryGridColumn,
  EntryGridItemCombobox,
  PageContainer,
  PageHeader,
} from '../components/ui';
import { QuickProductModal } from '../components/common/QuickProductModal';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { InvoiceViewModal } from '../components/invoices/InvoiceViewModal';

interface SaleRow {
  id: string;
  productId: string;
  productName: string;
  piecesPerCarton: number;
  cartonsCount: number;
  loosePiecesCount: number;
  baseSellPrice: number;
  lineDiscountValue: number;
  baseBuyPrice: number;
  unitCostWAC: number;
  availableStock: number;
  selectedBatchId?: string;
  selectedBatchNumber?: string;
  batchExpiryDate?: string;
}

const makeEmptySaleRow = (suffix?: string): SaleRow => ({
  id: `srow-${Date.now()}-${suffix || Math.random().toString(36).slice(2, 7)}`,
  productId: '',
  productName: '',
  piecesPerCarton: 1,
  cartonsCount: 0,
  loosePiecesCount: 0,
  baseSellPrice: 0,
  lineDiscountValue: 0,
  baseBuyPrice: 0,
  unitCostWAC: 0,
  availableStock: 0,
});

interface SaleDraft {
  customerName: string;
  customerPhone: string;
  invoiceDate: string;
  invoiceNotes: string;
  paymentStatus: 'paid' | 'credit' | 'partial';
  paidAmount: number | '';
  invoiceDiscountType: 'PERCENT' | 'FIXED';
  invoiceDiscountValue: number;
  rows: SaleRow[];
}

export const QuickSellPage: React.FC = () => {
  const { currentUser } = useAuth();
  const {
    products,
    lookupBarcode,
    expiryAlertDays,
    createStockOutInvoice,
    showToast,
    storeName,
  } = useInventory();
  const { t } = useLocale();
  const { navigate, search } = useRouter();

  const draftKey = `hesabi_draft_${currentUser?.id || 'anon'}_sales_new`;
  const [draftRestored, setDraftRestored] = useState(false);

  const [customerName, setCustomerName] = useState('عميل نقدي عام');
  const [customerPhone, setCustomerPhone] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('FIXED');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);
  const [rows, setRows] = useState<SaleRow[]>(() => [makeEmptySaleRow('init')]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLossConfirmOpen, setIsLossConfirmOpen] = useState(false);
  const [pendingSaveNew, setPendingSaveNew] = useState(false);
  const [printedInvoice, setPrintedInvoice] = useState<any>(null);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [quickProductTargetRowId, setQuickProductTargetRowId] = useState<string | null>(null);
  const [quickProductInitialBarcode, setQuickProductInitialBarcode] = useState<string>('');
  const [unknownBarcodeMap, setUnknownBarcodeMap] = useState<Record<string, string>>({});

  const [showExpiryPopover, setShowExpiryPopover] = useState(false);
  const expiryRef = useRef<HTMLDivElement>(null);

  // Restore draft on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SaleDraft;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.some(r => r.productId)) {
        setCustomerName(parsed.customerName || 'عميل نقدي عام');
        setCustomerPhone(parsed.customerPhone || '');
        setInvoiceDate(parsed.invoiceDate || new Date().toISOString().split('T')[0]);
        setInvoiceNotes(parsed.invoiceNotes || '');
        setPaymentStatus(parsed.paymentStatus || 'paid');
        setPaidAmount(parsed.paidAmount ?? '');
        setInvoiceDiscountType(parsed.invoiceDiscountType || 'FIXED');
        setInvoiceDiscountValue(parsed.invoiceDiscountValue || 0);
        setRows(parsed.rows);
        setDraftRestored(true);
      }
    } catch {
      // Ignore corrupt draft
    }
  }, [draftKey]);

  // Pre-fill product if ?productId=... passed
  useEffect(() => {
    const pid = new URLSearchParams(search).get('productId');
    if (!pid || !products.length) return;
    const prod = products.find(p => p.id === pid);
    if (prod) {
      setRows(prev => {
        if (prev.some(r => r.productId === prod.id)) return prev;
        const firstEmpty = prev.find(r => !r.productId);
        if (!firstEmpty) return prev;
        return prev.map(r => (r.id === firstEmpty.id ? buildRowFromProduct(r.id, prod) : r));
      });
    }
  }, [search, products]);

  // Autosave draft
  useEffect(() => {
    try {
      const hasContent = rows.some(r => r.productId);
      if (!hasContent && !invoiceNotes.trim()) {
        window.localStorage.removeItem(draftKey);
        return;
      }
      const payload: SaleDraft = {
        customerName,
        customerPhone,
        invoiceDate,
        invoiceNotes,
        paymentStatus,
        paidAmount,
        invoiceDiscountType,
        invoiceDiscountValue,
        rows,
      };
      window.localStorage.setItem(draftKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota
    }
  }, [
    draftKey,
    customerName,
    customerPhone,
    invoiceDate,
    invoiceNotes,
    paymentStatus,
    paidAmount,
    invoiceDiscountType,
    invoiceDiscountValue,
    rows,
  ]);

  useEffect(() => {
    if (!showExpiryPopover) return;
    const onOutside = (e: MouseEvent) => {
      if (!expiryRef.current?.contains(e.target as Node)) setShowExpiryPopover(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showExpiryPopover]);

  const discardDraft = () => {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    setCustomerName('عميل نقدي عام');
    setCustomerPhone('');
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setInvoiceNotes('');
    setPaymentStatus('paid');
    setPaidAmount('');
    setInvoiceDiscountType('FIXED');
    setInvoiceDiscountValue(0);
    setRows([makeEmptySaleRow('reset')]);
    setDraftRestored(false);
  };

  function buildRowFromProduct(rowId: string, prod: Product, preferredBatchId?: string): SaleRow {
    const batches = Array.isArray(prod.batches) ? prod.batches : [];
    const bestFefo = findBestFEFOBatch(batches);
    const chosenBatch =
      preferredBatchId && batches.length > 0
        ? batches.find(b => b.id === preferredBatchId || b.batchNumber === preferredBatchId) || bestFefo
        : bestFefo;

    return {
      id: rowId,
      productId: prod.id,
      productName: prod.name,
      piecesPerCarton: prod.piecesPerCarton || 1,
      cartonsCount: 0,
      loosePiecesCount: 0,
      baseSellPrice: prod.salePrice || prod.wholesalePrice || 0,
      lineDiscountValue: 0,
      baseBuyPrice: prod.costPrice || 0,
      unitCostWAC: prod.costPrice || 0,
      availableStock: prod.quantity,
      selectedBatchId: chosenBatch?.id,
      selectedBatchNumber: chosenBatch?.batchNumber || prod.batchNumber,
      batchExpiryDate: chosenBatch?.expiryDate || prod.expiryDate,
    };
  }

  const updateRow = useCallback((id: string, updates: Partial<SaleRow>) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...updates } : r)));
  }, []);

  const addRow = useCallback(() => {
    setRows(prev => [...prev, makeEmptySaleRow()]);
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows(prev => (prev.length <= 1 ? [makeEmptySaleRow()] : prev.filter(r => r.id !== id)));
  }, []);

  const selectProductForRow = useCallback(
    (rowId: string, prod: Product, preferredBatchId?: string) => {
      setUnknownBarcodeMap(prev => {
        if (!(rowId in prev)) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
      setRows(prev =>
        prev.map(r => (r.id === rowId ? buildRowFromProduct(rowId, prod, preferredBatchId) : r))
      );
    },
    []
  );

  const handleBarcodeEntry = async (
    rawCode: string,
    rowId?: string
  ): Promise<'handled' | 'not_found' | 'ignore'> => {
    const query = rawCode.trim();
    if (!query) return 'ignore';
    const result = await lookupBarcode(query);
    if (result.error) {
      showToast(result.message || 'تعذر البحث', 'error');
      return 'ignore';
    }
    const matched = result.product;
    if (!matched) {
      if (rowId) {
        setUnknownBarcodeMap(prev => ({ ...prev, [rowId]: query }));
      }
      return 'not_found';
    }
    if (matched.quantity <= 0) {
      showToast(`الصنف «${matched.name}» رصيده صفر!`, 'info');
    }
    const existing = rows.find(r => r.productId === matched.id);
    if (existing) {
      updateRow(existing.id, { loosePiecesCount: existing.loosePiecesCount + 1 });
      showToast(`تمت زيادة كمية «${matched.name}»`);
      return 'handled';
    }
    const targetId = rowId || rows.find(r => !r.productId)?.id;
    if (targetId) {
      selectProductForRow(targetId, matched, result.parsed?.gs1Data?.batchNumber);
      updateRow(targetId, { loosePiecesCount: 1 });
    } else {
      const nextRow = buildRowFromProduct(`srow-${Date.now()}`, matched, result.parsed?.gs1Data?.batchNumber);
      nextRow.loosePiecesCount = 1;
      setRows(prev => [...prev, nextRow]);
    }
    return 'handled';
  };

  const handlePasteRows = (tsvRows: string[][]) => {
    let matched = 0;
    let unmatched = 0;
    const unmatchedSamples: string[] = [];
    const newRows: SaleRow[] = [];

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
      const cartons = Math.max(0, Math.floor(Number(cols[1]) || 0));
      const pieces = Math.max(0, Math.floor(Number(cols[2]) || (cartons === 0 ? 1 : 0)));
      const customPrice = cols[3] !== undefined && cols[3] !== '' ? Number(cols[3]) : undefined;

      const row = buildRowFromProduct(`srow-paste-${Date.now()}-${matched}`, prod);
      row.cartonsCount = cartons;
      row.loosePiecesCount = pieces;
      if (customPrice !== undefined && Number.isFinite(customPrice) && customPrice >= 0) {
        row.baseSellPrice = customPrice;
      }
      newRows.push(row);
      matched++;
    }

    if (newRows.length > 0) {
      setRows(prev => [...prev.filter(r => r.productId), ...newRows]);
    }
    return { matched, unmatched, unmatchedSamples };
  };

  const expiringProducts = useMemo(() => {
    const list: Array<{
      product: Product;
      batch?: ProductBatch;
      shelfLife: ReturnType<typeof calculateShelfLifeStatus>;
    }> = [];
    products.forEach(p => {
      if (p.quantity <= 0) return;
      if (p.batches && p.batches.length > 0) {
        p.batches.forEach(b => {
          if (b.remainingQuantity > 0 && b.expiryDate) {
            const s = calculateShelfLifeStatus(b.expiryDate, expiryAlertDays);
            if (s.status === 'expired' || s.status === 'critical') {
              list.push({ product: p, batch: b, shelfLife: s });
            }
          }
        });
      } else if (p.expiryDate) {
        const s = calculateShelfLifeStatus(p.expiryDate, expiryAlertDays);
        if (s.status === 'expired' || s.status === 'critical') {
          list.push({ product: p, shelfLife: s });
        }
      }
    });
    return list.sort((a, b) => a.shelfLife.daysRemaining - b.shelfLife.daysRemaining);
  }, [products, expiryAlertDays]);

  const invoiceSummary = useMemo(
    () =>
      computeSalesInvoiceSummary(
        rows.map(r => ({
          productId: r.productId,
          productName: r.productName,
          cartonsCount: r.cartonsCount,
          loosePiecesCount: r.loosePiecesCount,
          piecesPerCarton: r.piecesPerCarton,
          baseSellPrice: r.baseSellPrice,
          lineDiscountType: 'FIXED',
          lineDiscountValue: r.lineDiscountValue,
          baseBuyPrice: r.baseBuyPrice,
          unitCostWAC: r.unitCostWAC,
        })),
        invoiceDiscountType,
        invoiceDiscountValue,
        typeof paidAmount === 'number' ? paidAmount : 0
      ),
    [rows, invoiceDiscountType, invoiceDiscountValue, paidAmount]
  );

  const handleSaveSale = async (lossAccepted = false, resetAfterSave = false) => {
    if (isSubmitting) return;

    const missingQty = rows.find(
      r => r.productId && toTotalPieces(r.cartonsCount, r.loosePiecesCount, r.piecesPerCarton) <= 0
    );
    if (missingQty) {
      showToast(`أدخل كمية للصنف «${missingQty.productName}» قبل الحفظ`, 'error');
      return;
    }

    const validRows = rows.filter(
      r => r.productId && toTotalPieces(r.cartonsCount, r.loosePiecesCount, r.piecesPerCarton) > 0
    );
    if (validRows.length === 0) {
      showToast('أضف صنفاً واحداً على الأقل محدد الكمية', 'error');
      return;
    }

    for (const r of validRows) {
      const total = toTotalPieces(r.cartonsCount, r.loosePiecesCount, r.piecesPerCarton);
      if (total > r.availableStock) {
        showToast(
          `الكمية المطلوبة لـ «${r.productName}» (${total}) تتجاوز الرصيد المتاح (${r.availableStock})`,
          'error'
        );
        return;
      }
    }

    if (invoiceSummary.hasLossRow && !lossAccepted) {
      setPendingSaveNew(resetAfterSave);
      setIsLossConfirmOpen(true);
      return;
    }
    setIsLossConfirmOpen(false);

    if (paymentStatus === 'partial') {
      const paid = typeof paidAmount === 'number' ? paidAmount : 0;
      if (paid <= 0 || paid >= invoiceSummary.finalNetTotal) {
        showToast('أدخل مبلغ سداد جزئي صحيح أكبر من صفر وأقل من الصافي', 'error');
        return;
      }
    }

    const payment = resolveInvoicePayment(invoiceSummary.finalNetTotal, paymentStatus, paidAmount);

    setIsSubmitting(true);
    try {
      const payload = {
        customerName: customerName.trim() || 'عميل نقدي عام',
        customerPhone: customerPhone.trim() || undefined,
        date: invoiceDate,
        notes: invoiceNotes.trim() || undefined,
        paymentStatus,
        paidAmount: payment.paidAmount,
        amountPaid: payment.paidAmount,
        initialPaidAmount: payment.paidAmount,
        remainingAmount: payment.remainingAmount,
        invoiceDiscountType:
          invoiceDiscountType === 'PERCENT' ? ('percentage' as const) : ('fixed' as const),
        invoiceDiscountValue,
        items: validRows.map(r => {
          const total = toTotalPieces(r.cartonsCount, r.loosePiecesCount, r.piecesPerCarton);
          return {
            productId: r.productId,
            pieces: total,
            cartons: r.cartonsCount,
            piecesPerCarton: r.piecesPerCarton,
            originalUnitPrice: r.baseSellPrice,
            unitPrice: r.baseSellPrice,
            discountType: 'fixed' as const,
            discountValue: r.lineDiscountValue,
            batchNumber: r.selectedBatchNumber,
            notes: r.selectedBatchNumber ? `تشغيلة: ${r.selectedBatchNumber}` : undefined,
          };
        }),
      };

      const res = await createStockOutInvoice(payload);
      if (res.success && res.invoice) {
        showToast(`تم حفظ فاتورة البيع «${res.invoice.invoiceNumber}» بنجاح`, 'success');
        window.localStorage.removeItem(draftKey);
        setDraftRestored(false);
        if (!resetAfterSave) {
          setPrintedInvoice(res.invoice);
        }
        setCustomerName('عميل نقدي عام');
        setCustomerPhone('');
        setInvoiceNotes('');
        setPaymentStatus('paid');
        setPaidAmount('');
        setInvoiceDiscountValue(0);
        setRows([makeEmptySaleRow('saved')]);
      } else {
        showToast(res.error || 'تعذر حفظ الفاتورة', 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns = useMemo<Array<EntryGridColumn<SaleRow>>>(
    () => [
      {
        id: 'item',
        header: 'الصنف',
        widthClass: 'min-w-[240px]',
        validation: row => {
          if (!row.productId && (row.cartonsCount > 0 || row.loosePiecesCount > 0)) {
            return { level: 'error', message: 'اختر الصنف أولاً' };
          }
          if (row.batchExpiryDate) {
            const s = calculateShelfLifeStatus(row.batchExpiryDate, expiryAlertDays);
            if (s.status === 'expired' || s.status === 'critical') {
              return { level: 'warning', message: s.label };
            }
          }
          return null;
        },
        renderCell: ({ row, focusNextEditable, registerInputRef, onKeyDown }) => (
          <EntryGridItemCombobox
            products={products}
            selectedProductId={row.productId}
            placeholder="اسم الصنف / باركود / SKU..."
            inputRef={registerInputRef}
            onSelectProduct={prod => {
              selectProductForRow(row.id, prod);
              window.setTimeout(() => focusNextEditable(), 20);
            }}
            onBarcodeOrEnterUnmatched={code => handleBarcodeEntry(code, row.id)}
            unknownBarcode={unknownBarcodeMap[row.id] || null}
            onCreateUnknownBarcode={code => {
              setQuickProductTargetRowId(row.id);
              setQuickProductInitialBarcode(code);
              setIsQuickProductModalOpen(true);
            }}
            onCellKeyDown={onKeyDown}
          />
        ),
      },
      {
        id: 'cartons',
        header: 'كراتين',
        widthClass: 'w-20',
        align: 'end',
        validation: row => {
          if (!row.productId) return null;
          const total = toTotalPieces(row.cartonsCount, row.loosePiecesCount, row.piecesPerCarton);
          if (total <= 0) return { level: 'error', message: 'أدخل الكمية' };
          if (total > row.availableStock) {
            return { level: 'warning', message: `تجاوز الرصيد المتاح (${row.availableStock})` };
          }
          return null;
        },
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            value={row.cartonsCount}
            disabled={!row.productId || row.piecesPerCarton <= 1}
            onChange={e =>
              updateRow(row.id, { cartonsCount: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
            }
            onKeyDown={onKeyDown}
            className="h-7 w-full bg-transparent text-end text-[13px] tabular-nums focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
          />
        ),
      },
      {
        id: 'pieces',
        header: 'قطع',
        widthClass: 'w-20',
        align: 'end',
        validation: row => {
          if (!row.productId) return null;
          const total = toTotalPieces(row.cartonsCount, row.loosePiecesCount, row.piecesPerCarton);
          if (total <= 0) return { level: 'error', message: 'أدخل الكمية' };
          if (total > row.availableStock) {
            return { level: 'warning', message: `تجاوز الرصيد المتاح (${row.availableStock})` };
          }
          return null;
        },
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            value={row.loosePiecesCount}
            disabled={!row.productId}
            onChange={e =>
              updateRow(row.id, { loosePiecesCount: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
            }
            onKeyDown={onKeyDown}
            className="h-7 w-full bg-transparent text-end text-[13px] tabular-nums focus:outline-none disabled:cursor-not-allowed"
          />
        ),
      },
      {
        id: 'totalPieces',
        header: 'إجمالي القطع',
        widthClass: 'w-24',
        align: 'end',
        readOnly: true,
        renderCell: ({ rowIndex }) => (
          <span className="text-[13px] font-semibold tabular-nums">
            {(invoiceSummary.lines[rowIndex]?.totalPieces || 0).toLocaleString('en-US')}
          </span>
        ),
      },
      {
        id: 'price',
        header: 'سعر القطعة · ج.م',
        widthClass: 'w-28',
        align: 'end',
        validation: (row, idx) => {
          const calc = invoiceSummary.lines[idx];
          if (row.productId && calc && calc.totalPieces > 0 && calc.guardrailStatus === 'loss') {
            return { level: 'warning', message: 'سعر البيع أقل من التكلفة' };
          }
          return null;
        },
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            step="0.01"
            value={row.baseSellPrice}
            disabled={!row.productId}
            onChange={e =>
              updateRow(row.id, { baseSellPrice: Math.max(0, Number(e.target.value) || 0) })
            }
            onKeyDown={onKeyDown}
            className="h-7 w-full bg-transparent text-end text-[13px] tabular-nums focus:outline-none disabled:cursor-not-allowed"
          />
        ),
      },
      {
        id: 'discount',
        header: 'خصم · ج.م',
        widthClass: 'w-24',
        align: 'end',
        renderCell: ({ row, registerInputRef, onKeyDown }) => (
          <input
            ref={registerInputRef}
            type="number"
            min="0"
            step="0.01"
            value={row.lineDiscountValue}
            disabled={!row.productId}
            onChange={e =>
              updateRow(row.id, { lineDiscountValue: Math.max(0, Number(e.target.value) || 0) })
            }
            onKeyDown={onKeyDown}
            className="h-7 w-full bg-transparent text-end text-[13px] tabular-nums focus:outline-none disabled:cursor-not-allowed"
          />
        ),
      },
      {
        id: 'netLine',
        header: 'صافي السطر · ج.م',
        widthClass: 'w-28',
        align: 'end',
        readOnly: true,
        renderCell: ({ rowIndex }) => (
          <span className="text-[13px] font-semibold text-text-heading tabular-nums">
            {(invoiceSummary.lines[rowIndex]?.finalNetLineTotal || 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        ),
      },
      {
        id: 'margin',
        header: 'هامش %',
        widthClass: 'w-20',
        align: 'end',
        readOnly: true,
        renderCell: ({ rowIndex }) => {
          const calc = invoiceSummary.lines[rowIndex];
          if (!calc || calc.totalPieces <= 0) return <span className="text-text-subtle">—</span>;
          const lowOrNeg = calc.profitMarginPercent <= 5 || calc.guardrailStatus === 'loss';
          return (
            <span
              className={`text-xs font-medium tabular-nums ${
                lowOrNeg ? 'text-warning-text font-semibold' : 'text-text-muted'
              }`}
            >
              {calc.profitMarginPercent.toFixed(1)}%
            </span>
          );
        },
      },
    ],
    [products, unknownBarcodeMap, invoiceSummary.lines, expiryAlertDays, selectProductForRow, updateRow]
  );

  return (
    <PageContainer className="pb-24">
      <PageHeader
        title="بيع جديد"
        icon={<ShoppingCart className="size-5" />}
        actions={
          expiringProducts.length > 0 ? (
            <div ref={expiryRef} className="relative">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setShowExpiryPopover(prev => !prev)}
                icon={<Clock className="size-3.5 text-warning-text" />}
              >
                الصلاحية ({expiringProducts.length})
              </Button>
              {showExpiryPopover && (
                <div className="absolute top-full end-0 z-50 mt-1.5 w-80 rounded-lg border border-border-default bg-surface-card p-2 shadow-lg">
                  <div className="max-h-60 space-y-1.5 overflow-y-auto">
                    {expiringProducts.map(({ product, batch, shelfLife }, i) => (
                      <button
                        key={`${product.id}-${batch?.id || i}`}
                        type="button"
                        onClick={() => {
                          setShowExpiryPopover(false);
                          const empty = rows.find(r => !r.productId);
                          if (empty) {
                            selectProductForRow(empty.id, product, batch?.id);
                            updateRow(empty.id, { loosePiecesCount: 1 });
                          } else {
                            const nextRow = buildRowFromProduct(`srow-exp-${Date.now()}`, product, batch?.id);
                            nextRow.loosePiecesCount = 1;
                            setRows(prev => [...prev, nextRow]);
                          }
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded border border-border-default px-2.5 py-1.5 text-start text-xs hover:bg-surface-muted"
                      >
                        <span className="truncate font-semibold text-text-heading">
                          {product.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-warning-text">
                          {shelfLife.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Compact single-row document header strip */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label="اسم العميل"
          value={customerName}
          onChange={e => setCustomerName(e.target.value)}
          placeholder="اسم العميل (عميل نقدي عام)..."
          className="h-[var(--density-control-height)] min-w-[200px] flex-1 rounded-md border border-border-input bg-surface-card px-2.5 text-xs font-medium text-text-heading focus:border-brand-600 focus:outline-none"
        />
        <input
          type="tel"
          aria-label="رقم الهاتف"
          value={customerPhone}
          onChange={e => setCustomerPhone(e.target.value)}
          placeholder="الهاتف (اختياري)..."
          className="h-[var(--density-control-height)] w-40 rounded-md border border-border-input bg-surface-card px-2.5 text-xs text-text-heading ltr-isolate focus:border-brand-600 focus:outline-none"
        />
        <input
          type="date"
          aria-label="تاريخ الفاتورة"
          value={invoiceDate}
          onChange={e => setInvoiceDate(e.target.value)}
          className="h-[var(--density-control-height)] w-36 rounded-md border border-border-input bg-surface-card px-2 text-xs text-text-heading ltr-isolate focus:border-brand-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShowNotes(prev => !prev)}
          className={`inline-flex h-[var(--density-control-height)] cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium ${
            showNotes || invoiceNotes
              ? 'border-brand-600 bg-brand-50 text-brand-700'
              : 'border-border-input bg-surface-card text-text-muted hover:text-text-heading'
          }`}
        >
          <FileText className="size-3.5" />
          <span>{invoiceNotes ? 'ملاحظة' : '+ ملاحظة'}</span>
        </button>
        {showNotes && (
          <input
            type="text"
            value={invoiceNotes}
            onChange={e => setInvoiceNotes(e.target.value)}
            placeholder="ملاحظات الفاتورة..."
            className="h-[var(--density-control-height)] w-full rounded-md border border-border-input bg-surface-card px-2.5 text-xs text-text-heading focus:border-brand-600 focus:outline-none"
          />
        )}
      </div>

      <EntryGrid
        rows={rows}
        getRowId={r => r.id}
        columns={columns}
        onAddRow={addRow}
        onRemoveRow={removeRow}
        onSaveDocument={() => void handleSaveSale(false, false)}
        onPasteRows={handlePasteRows}
        onOpenQuickProduct={() => {
          setQuickProductTargetRowId(rows.find(r => !r.productId)?.id || null);
          setQuickProductInitialBarcode('');
          setIsQuickProductModalOpen(true);
        }}
        onOpenScanner={() => setIsScannerOpen(true)}
        draftRestored={draftRestored}
        onDiscardDraft={discardDraft}
        toolbarLabel="بنود فاتورة البيع"
      />

      {/* Sticky Bottom Totals Bar */}
      <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-3.5 py-2.5 shadow-sm md:bottom-2">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-text-muted">قبل الخصم: </span>
            <strong className="tabular-nums text-text-heading ltr-isolate">
              {invoiceSummary.grossTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
            </strong>
          </div>

          <div className="flex items-center gap-1">
            <span className="text-text-muted">خصم إضافي:</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={invoiceDiscountValue}
              onChange={e => setInvoiceDiscountValue(Math.max(0, Number(e.target.value) || 0))}
              className="h-7 w-20 rounded border border-border-input bg-surface-card px-1.5 text-end text-xs tabular-nums focus:border-brand-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                setInvoiceDiscountType(prev => (prev === 'FIXED' ? 'PERCENT' : 'FIXED'))
              }
              className="h-7 cursor-pointer rounded border border-border-input bg-surface-muted px-2 text-[11px] font-semibold text-text-heading"
            >
              {invoiceDiscountType === 'FIXED' ? 'ج.م' : '%'}
            </button>
          </div>

          <div>
            <span className="text-text-muted">متوسط الهامش: </span>
            <strong className="tabular-nums text-text-heading ltr-isolate">
              {invoiceSummary.overallMargin.toFixed(1)}%
            </strong>
          </div>

          <div>
            <span className="text-text-muted">الصافي المطلوب: </span>
            <strong className="text-sm font-bold tabular-nums text-brand-700 ltr-isolate">
              {invoiceSummary.finalNetTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border-input bg-surface-muted p-0.5 text-xs">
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
                className={`h-7 cursor-pointer rounded px-2.5 font-medium transition-colors ${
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
              className="h-8 w-24 rounded-md border border-border-input bg-surface-card px-2 text-end text-xs tabular-nums focus:border-brand-600 focus:outline-none"
            />
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={() => void handleSaveSale(false, true)}
          >
            {t('grid.saveAndNew')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            onClick={() => void handleSaveSale(false, false)}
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
          const targetId = quickProductTargetRowId || rows.find(r => !r.productId)?.id;
          if (targetId) {
            selectProductForRow(targetId, newProd);
            updateRow(targetId, { loosePiecesCount: 1 });
          } else {
            const nextRow = buildRowFromProduct(`srow-new-${Date.now()}`, newProd);
            nextRow.loosePiecesCount = 1;
            setRows(prev => [...prev, nextRow]);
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

      <ConfirmDialog
        isOpen={isLossConfirmOpen}
        onClose={() => setIsLossConfirmOpen(false)}
        onConfirm={() => void handleSaveSale(true, pendingSaveNew)}
        title="تأكيد البيع بأقل من التكلفة"
        description="تحتوي الفاتورة على صنف واحد على الأقل بسعر بيع أقل من التكلفة الفعلية. هل تريد الاستمرار؟"
        confirmText="متابعة الحفظ"
        tone="warning"
      />

      {printedInvoice && (
        <InvoiceViewModal
          invoice={{ type: 'stock_out', data: printedInvoice }}
          onClose={() => {
            setPrintedInvoice(null);
            navigate('/sales/invoices');
          }}
          storeName={storeName}
        />
      )}
    </PageContainer>
  );
};
