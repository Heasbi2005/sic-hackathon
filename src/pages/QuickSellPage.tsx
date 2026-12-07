/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ClipboardPaste, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { normalizeRole } from '../config/navigation';
import { Product } from '../types/inventory';
import { calculateShelfLifeStatus, findBestFEFOBatch } from '../utils/financialEngine';
import {
  computeSalesInvoiceSummary,
  resolveInvoicePayment,
  toTotalPieces,
} from '../lib/line-math';
import {
  Button,
  ConfirmDialog,
  Dialog,
  PageContainer,
  PageHeader,
  RowActionsMenu,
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

function withTrailingEmptyRow(list: SaleRow[]): SaleRow[] {
  if (list.length === 0) return [makeEmptySaleRow('empty')];
  const last = list[list.length - 1];
  if (last.productId) {
    return [...list, makeEmptySaleRow('tail')];
  }
  return list;
}

function fmtMoney(value: number): string {
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtInt(value: number): string {
  return Math.round(Number(value || 0)).toLocaleString('en-US');
}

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

interface RowItemInputProps {
  products: Product[];
  selectedProductId: string;
  inputRef?: (el: HTMLElement | null) => void;
  onSelectProduct: (product: Product) => void;
  onBarcodeOrEnterUnmatched: (rawText: string) => Promise<'handled' | 'not_found' | 'ignore'>;
  onCreateNewItem: (seedText: string) => void;
  onCellKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
}

const RowItemInput: React.FC<RowItemInputProps> = ({
  products,
  selectedProductId,
  inputRef,
  onSelectProduct,
  onBarcodeOrEnterUnmatched,
  onCreateNewItem,
  onCellKeyDown,
}) => {
  const selectedProduct = useMemo(
    () => products.find(p => p.id === selectedProductId),
    [products, selectedProductId]
  );

  const [query, setQuery] = useState(selectedProduct?.name || '');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const lastKeyTimeRef = useRef<number>(0);
  const burstCountRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(selectedProduct?.name || '');
  }, [selectedProduct?.name]);

  useEffect(() => {
    if (!isOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [isOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter(p => !p.isArchived);
    if (!q) return list.slice(0, 10);
    return list
      .filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.code?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q) ||
          p.additionalBarcodes?.some(b => b.toLowerCase().includes(q))
      )
      .slice(0, 10);
  }, [products, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const totalOptions = matches.length + 1; // Last option: إضافة صنف جديد

  const pickProduct = (prod: Product) => {
    setQuery(prod.name);
    setIsOpen(false);
    onSelectProduct(prod);
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    const now = performance.now();
    if (e.key.length === 1) {
      burstCountRef.current = now - lastKeyTimeRef.current < 45 ? burstCountRef.current + 1 : 1;
      lastKeyTimeRef.current = now;
    }

    if (e.key === 'ArrowDown' && isOpen) {
      e.preventDefault();
      setActiveIdx(prev => (prev + 1) % totalOptions);
      return;
    }
    if (e.key === 'ArrowUp' && isOpen) {
      e.preventDefault();
      setActiveIdx(prev => (prev - 1 + totalOptions) % totalOptions);
      return;
    }
    if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery(selectedProduct?.name || '');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const trimmed = query.trim();
      const isBurst = burstCountRef.current >= 4;
      burstCountRef.current = 0;

      if (trimmed && (isBurst || /^[0-9A-Za-z\-_()]+$/.test(trimmed))) {
        const exactProd = products.find(
          p =>
            !p.isArchived &&
            (p.barcode === trimmed ||
              p.code === trimmed ||
              p.additionalBarcodes?.includes(trimmed))
        );
        if (exactProd) {
          pickProduct(exactProd);
          return;
        }
        if (isBurst || trimmed.length >= 6) {
          const res = await onBarcodeOrEnterUnmatched(trimmed);
          if (res === 'handled' || res === 'not_found') {
            setIsOpen(false);
            return;
          }
        }
      }

      if (isOpen) {
        if (activeIdx < matches.length && matches[activeIdx]) {
          pickProduct(matches[activeIdx]);
          return;
        }
        if (activeIdx === matches.length) {
          setIsOpen(false);
          onCreateNewItem(trimmed);
          return;
        }
      }
      return;
    }

    onCellKeyDown(e);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={isOpen}
        aria-autocomplete="list"
        value={query}
        onFocus={() => setIsOpen(true)}
        onChange={e => {
          setQuery(e.target.value);
          setIsOpen(true);
        }}
        onKeyDown={e => void handleKeyDown(e)}
        placeholder="اختر صنفاً..."
        className="h-12 w-full min-w-0 rounded-md border border-border-input bg-surface-card px-3 text-base font-medium text-text-heading placeholder:text-text-subtle transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
      />

      {isOpen && (
        <div
          role="listbox"
          className="absolute start-0 top-full z-50 mt-1 max-h-64 w-80 max-w-[90vw] overflow-y-auto rounded-lg border border-border-default bg-surface-card p-1 shadow-lg"
        >
          {matches.map((prod, idx) => (
            <button
              key={prod.id}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              onMouseDown={e => {
                e.preventDefault();
                pickProduct(prod);
              }}
              className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-start text-sm ${
                idx === activeIdx
                  ? 'bg-surface-muted font-semibold text-text-heading'
                  : 'text-text-body hover:bg-surface-muted/60'
              }`}
            >
              <span className="truncate font-medium">{prod.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-text-muted ltr-isolate">
                <span>متاح {fmtInt(prod.quantity)}</span>
                <span className="font-semibold text-text-heading">
                  {prod.salePrice.toLocaleString('en-US')}
                </span>
              </span>
            </button>
          ))}

          <button
            type="button"
            role="option"
            aria-selected={activeIdx === matches.length}
            onMouseDown={e => {
              e.preventDefault();
              setIsOpen(false);
              onCreateNewItem(query.trim());
            }}
            className={`mt-1 flex min-h-11 w-full cursor-pointer items-center gap-2 border-t border-border-default px-3 py-2 text-start text-sm font-semibold ${
              activeIdx === matches.length
                ? 'bg-surface-muted text-text-heading'
                : 'text-text-heading hover:bg-surface-muted/60'
            }`}
          >
            <Plus className="size-4 text-text-muted" aria-hidden="true" />
            <span>إضافة صنف جديد</span>
          </button>
        </div>
      )}
    </div>
  );
};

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
  const { isRtl } = useLocale();
  const { navigate, search } = useRouter();

  const isAdmin = normalizeRole(currentUser?.role) === 'admin';
  const draftKey = `hesabi_draft_${currentUser?.id || 'anon'}_sales_new`;
  const [draftRestored, setDraftRestored] = useState(false);

  const [customerName, setCustomerName] = useState('عميل نقدي عام');
  const [customerPhone, setCustomerPhone] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [showExtras, setShowExtras] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'credit' | 'partial'>('paid');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<'PERCENT' | 'FIXED'>('FIXED');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState<number>(0);
  const [rows, setRows] = useState<SaleRow[]>(() => [makeEmptySaleRow('init')]);

  const [topSearch, setTopSearch] = useState('');
  const [isTopSearchOpen, setIsTopSearchOpen] = useState(false);
  const [topSearchIdx, setTopSearchIdx] = useState(0);
  const topSearchRef = useRef<HTMLDivElement>(null);
  const topSearchInputRef = useRef<HTMLInputElement>(null);
  const topBurstRef = useRef<number>(0);
  const topLastKeyRef = useRef<number>(0);

  const [pasteReport, setPasteReport] = useState<{
    matched: number;
    unmatched: number;
    unmatchedSamples?: string[];
  } | null>(null);

  const [discountDialogRowId, setDiscountDialogRowId] = useState<string | null>(null);
  const [discountInputValue, setDiscountInputValue] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLossConfirmOpen, setIsLossConfirmOpen] = useState(false);
  const [pendingSaveNew, setPendingSaveNew] = useState(false);
  const [printedInvoice, setPrintedInvoice] = useState<any>(null);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickProductModalOpen, setIsQuickProductModalOpen] = useState(false);
  const [quickProductTargetRowId, setQuickProductTargetRowId] = useState<string | null>(null);
  const [quickProductInitialBarcode, setQuickProductInitialBarcode] = useState('');
  const [quickProductInitialName, setQuickProductInitialName] = useState('');

  const cellRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const pendingFocusRef = useRef<{ rowIdx: number; colId: string } | null>(null);
  const editableCols = useMemo(() => ['item', 'cartons', 'pieces', 'price'] as const, []);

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
        if (parsed.customerPhone || parsed.invoiceNotes) {
          setShowExtras(true);
        }
        setPaymentStatus(parsed.paymentStatus || 'paid');
        setPaidAmount(parsed.paidAmount ?? '');
        setInvoiceDiscountType(parsed.invoiceDiscountType || 'FIXED');
        setInvoiceDiscountValue(parsed.invoiceDiscountValue || 0);
        setRows(withTrailingEmptyRow(parsed.rows));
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
        if (prev.some(r => r.productId === prod.id)) return withTrailingEmptyRow(prev);
        const firstEmpty = prev.find(r => !r.productId);
        if (!firstEmpty) {
          return withTrailingEmptyRow([...prev, buildRowFromProduct(`srow-${Date.now()}`, prod)]);
        }
        return withTrailingEmptyRow(
          prev.map(r => (r.id === firstEmpty.id ? buildRowFromProduct(r.id, prod) : r))
        );
      });
    }
  }, [search, products]);

  // Autosave draft
  useEffect(() => {
    try {
      const hasContent = rows.some(r => r.productId);
      if (!hasContent && !invoiceNotes.trim() && !customerPhone.trim()) {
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
    if (!isTopSearchOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (!topSearchRef.current?.contains(e.target as Node)) setIsTopSearchOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [isTopSearchOpen]);

  const focusCell = useCallback((rowIdx: number, colId: string) => {
    const el = cellRefs.current.get(`${rowIdx}:${colId}`);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement && el.type !== 'checkbox') {
        el.select();
      }
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!pendingFocusRef.current) return;
    const { rowIdx, colId } = pendingFocusRef.current;
    const timer = window.setTimeout(() => {
      focusCell(rowIdx, colId);
      pendingFocusRef.current = null;
    }, 30);
    return () => window.clearTimeout(timer);
  }, [rows.length, focusCell]);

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
    setShowExtras(false);
    setPaymentStatus('paid');
    setPaidAmount('');
    setInvoiceDiscountType('FIXED');
    setInvoiceDiscountValue(0);
    setRows([makeEmptySaleRow('reset')]);
    setDraftRestored(false);
  };

  const updateRow = useCallback((id: string, updates: Partial<SaleRow>) => {
    setRows(prev => withTrailingEmptyRow(prev.map(r => (r.id === id ? { ...r, ...updates } : r))));
  }, []);

  const addRow = useCallback(() => {
    setRows(prev => [...prev, makeEmptySaleRow()]);
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows(prev => withTrailingEmptyRow(prev.filter(r => r.id !== id)));
  }, []);

  const selectProductForRow = useCallback(
    (rowId: string, prod: Product, preferredBatchId?: string) => {
      setRows(prev =>
        withTrailingEmptyRow(
          prev.map(r => (r.id === rowId ? buildRowFromProduct(rowId, prod, preferredBatchId) : r))
        )
      );
    },
    []
  );

  const openQuickCreate = (targetRowId: string | null, seedText = '') => {
    const trimmed = seedText.trim();
    const looksLikeBarcode = /^[0-9A-Za-z\-_()]{4,}$/.test(trimmed);
    setQuickProductTargetRowId(targetRowId);
    setQuickProductInitialBarcode(looksLikeBarcode ? trimmed : '');
    setQuickProductInitialName(looksLikeBarcode ? '' : trimmed);
    setIsQuickProductModalOpen(true);
  };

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
      openQuickCreate(rowId || rows.find(r => !r.productId)?.id || null, query);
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
      setRows(prev =>
        withTrailingEmptyRow(
          prev.map(r => {
            if (r.id !== targetId) return r;
            const next = buildRowFromProduct(targetId, matched, result.parsed?.gs1Data?.batchNumber);
            next.loosePiecesCount = 1;
            return next;
          })
        )
      );
    } else {
      const nextRow = buildRowFromProduct(
        `srow-${Date.now()}`,
        matched,
        result.parsed?.gs1Data?.batchNumber
      );
      nextRow.loosePiecesCount = 1;
      setRows(prev => withTrailingEmptyRow([...prev, nextRow]));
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
      setRows(prev => withTrailingEmptyRow([...prev.filter(r => r.productId), ...newRows]));
    }
    return { matched, unmatched, unmatchedSamples };
  };

  const handleContainerPaste = (e: React.ClipboardEvent<HTMLElement>) => {
    const text = e.clipboardData?.getData('text/plain');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    const parsed = text
      .split(/\r?\n/)
      .map(line => line.trimEnd())
      .filter(Boolean)
      .map(line => line.split('\t').map(cell => cell.trim()));
    if (parsed.length === 0) return;
    e.preventDefault();
    const res = handlePasteRows(parsed);
    setPasteReport(res);
  };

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

  const partialPaymentPreview = useMemo(
    () => resolveInvoicePayment(invoiceSummary.finalNetTotal, paymentStatus, paidAmount),
    [invoiceSummary.finalNetTotal, paymentStatus, paidAmount]
  );

  const handleSaveSale = useCallback(
    async (lossAccepted = false, resetAfterSave = false) => {
      if (isSubmitting) return;

      const missingQty = rows.find(
        r =>
          r.productId && toTotalPieces(r.cartonsCount, r.loosePiecesCount, r.piecesPerCarton) <= 0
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
          setShowExtras(false);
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
    },
    [
      isSubmitting,
      rows,
      invoiceSummary.hasLossRow,
      invoiceSummary.finalNetTotal,
      paymentStatus,
      paidAmount,
      customerName,
      customerPhone,
      invoiceDate,
      invoiceNotes,
      invoiceDiscountType,
      invoiceDiscountValue,
      createStockOutInvoice,
      showToast,
      draftKey,
    ]
  );

  const topSearchMatches = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    const list = products.filter(p => !p.isArchived);
    if (!q) return list.slice(0, 12);
    return list
      .filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.code?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q) ||
          p.additionalBarcodes?.some(b => b.toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [products, topSearch]);

  useEffect(() => {
    setTopSearchIdx(0);
  }, [topSearch]);

  const pickFromTopSearch = (prod: Product) => {
    setTopSearch('');
    setIsTopSearchOpen(false);
    const existing = rows.find(r => r.productId === prod.id);
    if (existing) {
      updateRow(existing.id, { loosePiecesCount: existing.loosePiecesCount + 1 });
      const idx = rows.findIndex(r => r.id === existing.id);
      if (idx >= 0) {
        window.setTimeout(
          () => focusCell(idx, prod.piecesPerCarton > 1 ? 'cartons' : 'pieces'),
          20
        );
      }
      return;
    }

    const emptyIdx = rows.findIndex(r => !r.productId);
    const targetIdx = emptyIdx >= 0 ? emptyIdx : rows.length;
    if (emptyIdx >= 0) {
      const emptyId = rows[emptyIdx].id;
      setRows(prev =>
        withTrailingEmptyRow(
          prev.map(r => {
            if (r.id !== emptyId) return r;
            const next = buildRowFromProduct(emptyId, prod);
            next.loosePiecesCount = 1;
            return next;
          })
        )
      );
    } else {
      const next = buildRowFromProduct(`srow-${Date.now()}`, prod);
      next.loosePiecesCount = 1;
      setRows(prev => withTrailingEmptyRow([...prev, next]));
    }
    window.setTimeout(
      () => focusCell(targetIdx, prod.piecesPerCarton > 1 ? 'cartons' : 'pieces'),
      30
    );
  };

  const handleTopSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    const now = performance.now();
    if (e.key.length === 1) {
      topBurstRef.current = now - topLastKeyRef.current < 45 ? topBurstRef.current + 1 : 1;
      topLastKeyRef.current = now;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSaveSale(false, false);
      return;
    }

    const total = topSearchMatches.length + 1;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsTopSearchOpen(true);
      setTopSearchIdx(prev => (prev + 1) % total);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIsTopSearchOpen(true);
      setTopSearchIdx(prev => (prev - 1 + total) % total);
      return;
    }
    if (e.key === 'Escape') {
      setIsTopSearchOpen(false);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = topSearch.trim();
      const isBurst = topBurstRef.current >= 4;
      topBurstRef.current = 0;

      if (trimmed && (isBurst || /^[0-9A-Za-z\-_()]+$/.test(trimmed))) {
        const exactProd = products.find(
          p =>
            !p.isArchived &&
            (p.barcode === trimmed ||
              p.code === trimmed ||
              p.additionalBarcodes?.includes(trimmed))
        );
        if (exactProd) {
          pickFromTopSearch(exactProd);
          return;
        }
        if (isBurst || trimmed.length >= 6) {
          setTopSearch('');
          setIsTopSearchOpen(false);
          await handleBarcodeEntry(trimmed);
          return;
        }
      }

      if (topSearchIdx < topSearchMatches.length && topSearchMatches[topSearchIdx]) {
        pickFromTopSearch(topSearchMatches[topSearchIdx]);
      } else {
        setIsTopSearchOpen(false);
        openQuickCreate(rows.find(r => !r.productId)?.id || null, trimmed);
      }
    }
  };

  const moveNextEditable = useCallback(
    (rowIdx: number, colId: (typeof editableCols)[number]) => {
      const currentRow = rows[rowIdx];
      const idx = editableCols.indexOf(colId);
      for (let i = idx + 1; i < editableCols.length; i++) {
        const nextCol = editableCols[i];
        if (nextCol === 'cartons' && currentRow && (!currentRow.productId || currentRow.piecesPerCarton <= 1)) {
          continue;
        }
        if (focusCell(rowIdx, nextCol)) return;
      }
      if (rowIdx + 1 < rows.length) {
        focusCell(rowIdx + 1, editableCols[0]);
      } else {
        pendingFocusRef.current = { rowIdx: rows.length, colId: editableCols[0] };
        addRow();
      }
    },
    [rows, editableCols, focusCell, addRow]
  );

  const handleCellKeyDown = useCallback(
    (rowIdx: number, colId: (typeof editableCols)[number], e: React.KeyboardEvent<HTMLElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSaveSale(false, false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Backspace') {
        e.preventDefault();
        removeRow(rows[rowIdx].id);
        pendingFocusRef.current = {
          rowIdx: Math.max(0, rowIdx - 1),
          colId: editableCols[0],
        };
        return;
      }
      if (e.key === 'Insert') {
        e.preventDefault();
        pendingFocusRef.current = { rowIdx: rows.length, colId: editableCols[0] };
        addRow();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const isLastCol = editableCols[editableCols.length - 1] === colId;
        if (rowIdx === rows.length - 1 && isLastCol) {
          pendingFocusRef.current = { rowIdx: rows.length, colId: editableCols[0] };
          addRow();
        } else if (rowIdx + 1 < rows.length) {
          focusCell(rowIdx + 1, colId);
        } else {
          moveNextEditable(rowIdx, colId);
        }
        return;
      }
      if (e.key === 'F2') {
        const el = cellRefs.current.get(`${rowIdx}:${colId}`);
        if (el instanceof HTMLInputElement) {
          e.preventDefault();
          el.select();
        }
        return;
      }
      if (e.key === 'ArrowDown' && rowIdx + 1 < rows.length) {
        e.preventDefault();
        focusCell(rowIdx + 1, colId);
        return;
      }
      if (e.key === 'ArrowUp' && rowIdx > 0) {
        e.preventDefault();
        focusCell(rowIdx - 1, colId);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const target = e.currentTarget;
        if (target instanceof HTMLInputElement && target.type === 'text') {
          const pos = target.selectionStart ?? 0;
          const len = target.value.length;
          if (e.key === 'ArrowRight' && pos < len && !isRtl) return;
          if (e.key === 'ArrowLeft' && pos > 0 && !isRtl) return;
        }
        const idx = editableCols.indexOf(colId);
        const step =
          (e.key === 'ArrowRight' && !isRtl) || (e.key === 'ArrowLeft' && isRtl) ? 1 : -1;
        for (let nextIdx = idx + step; nextIdx >= 0 && nextIdx < editableCols.length; nextIdx += step) {
          const nextCol = editableCols[nextIdx];
          if (
            nextCol === 'cartons' &&
            rows[rowIdx] &&
            (!rows[rowIdx].productId || rows[rowIdx].piecesPerCarton <= 1)
          ) {
            continue;
          }
          e.preventDefault();
          focusCell(rowIdx, nextCol);
          break;
        }
      }
    },
    [rows, editableCols, focusCell, moveNextEditable, addRow, removeRow, handleSaveSale, isRtl]
  );

  // Global Ctrl+Enter on page
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSaveSale(false, false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [handleSaveSale]);

  const discountDialogRow = useMemo(
    () => rows.find(r => r.id === discountDialogRowId) || null,
    [rows, discountDialogRowId]
  );

  const openLineDiscount = (row: SaleRow) => {
    setDiscountDialogRowId(row.id);
    setDiscountInputValue(row.lineDiscountValue > 0 ? String(row.lineDiscountValue) : '');
  };

  const applyLineDiscount = () => {
    if (!discountDialogRow) return;
    const val = Math.max(0, Number(discountInputValue) || 0);
    updateRow(discountDialogRow.id, { lineDiscountValue: val });
    setDiscountDialogRowId(null);
  };

  const getExpiryWarningText = (row: SaleRow): string | null => {
    if (!row.productId || !row.batchExpiryDate) return null;
    const status = calculateShelfLifeStatus(row.batchExpiryDate, expiryAlertDays);
    if (status.status === 'expired') {
      return status.daysRemaining < 0
        ? `منتهية الصلاحية منذ ${fmtInt(Math.abs(status.daysRemaining))} يوم`
        : 'منتهية الصلاحية';
    }
    if (status.status === 'critical') {
      return status.daysRemaining <= 0
        ? 'تنتهي اليوم'
        : `تنتهي خلال ${fmtInt(status.daysRemaining)} يوم`;
    }
    return null;
  };

  return (
    <PageContainer className="min-h-[calc(100dvh-8.5rem)] gap-6 pb-8">
      <PageHeader
        title="فاتورة بيع جديدة"
        badge={
          <span className="inline-flex items-center rounded-md border border-border-default bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-text-muted">
            مسودة
          </span>
        }
      />

      {/* Top Block: One row only (Customer 56px + Date 56px), Phone & Note collapsed under it */}
      <section className="space-y-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            aria-label="اسم العميل"
            value={customerName}
            onChange={e => setCustomerName(e.target.value)}
            placeholder="اسم العميل (عميل نقدي عام)..."
            className="h-14 min-w-[240px] flex-1 rounded-md border border-border-input bg-surface-card px-4 text-base font-medium text-text-heading placeholder:text-text-subtle transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
          />
          <input
            type="date"
            aria-label="تاريخ الفاتورة"
            value={invoiceDate}
            onChange={e => setInvoiceDate(e.target.value)}
            className="h-14 w-full rounded-md border border-border-input bg-surface-card px-4 text-base text-text-heading ltr-isolate transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none sm:w-52"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowExtras(prev => !prev)}
            className="min-h-10 cursor-pointer text-sm font-medium text-text-muted transition-colors duration-150 hover:text-text-heading"
          >
            {showExtras ? 'إخفاء رقم الهاتف والملاحظة' : 'إضافة رقم هاتف أو ملاحظة'}
          </button>
        </div>

        {showExtras && (
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <input
              type="tel"
              aria-label="رقم الهاتف"
              value={customerPhone}
              onChange={e => setCustomerPhone(e.target.value)}
              placeholder="رقم الهاتف"
              className="h-12 rounded-md border border-border-input bg-surface-card px-3.5 text-base text-text-heading ltr-isolate transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
            />
            <input
              type="text"
              aria-label="ملاحظات الفاتورة"
              value={invoiceNotes}
              onChange={e => setInvoiceNotes(e.target.value)}
              placeholder="ملاحظة على الفاتورة"
              className="h-12 rounded-md border border-border-input bg-surface-card px-3.5 text-base text-text-heading transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
            />
          </div>
        )}
      </section>

      {/* Items Card (Single flat card) */}
      <section
        className="rounded-lg border border-border-default bg-surface-card"
        onPaste={handleContainerPaste}
      >
        <div className="space-y-4 border-b border-border-default p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-heading">الأصناف</h2>

            {draftRestored && (
              <div className="flex items-center gap-3 text-sm text-text-muted">
                <span>تم استرجاع مسودة غير محفوظة</span>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="cursor-pointer font-semibold text-text-heading underline"
                >
                  تجاهل المسودة
                </button>
              </div>
            )}
          </div>

          {/* ONE full-width search field with camera icon inside */}
          <div ref={topSearchRef} className="relative w-full">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute start-3.5 size-5 text-text-muted"
                aria-hidden="true"
              />
              <input
                ref={topSearchInputRef}
                type="text"
                role="combobox"
                aria-expanded={isTopSearchOpen}
                aria-autocomplete="list"
                value={topSearch}
                onFocus={() => setIsTopSearchOpen(true)}
                onChange={e => {
                  setTopSearch(e.target.value);
                  setIsTopSearchOpen(true);
                }}
                onKeyDown={e => void handleTopSearchKeyDown(e)}
                placeholder="ابحث بالاسم أو امسح الباركود"
                className="h-12 w-full rounded-md border border-border-input bg-surface-card ps-11 pe-12 text-base text-text-heading placeholder:text-text-subtle transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                aria-label="مسح بالكاميرا"
                className="absolute end-1 flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
              >
                <Camera className="size-5" aria-hidden="true" />
              </button>
            </div>

            {isTopSearchOpen && (
              <div
                role="listbox"
                className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border-default bg-surface-card p-1.5 shadow-lg"
              >
                {topSearchMatches.map((prod, idx) => (
                  <button
                    key={prod.id}
                    type="button"
                    role="option"
                    aria-selected={idx === topSearchIdx}
                    onMouseDown={e => {
                      e.preventDefault();
                      pickFromTopSearch(prod);
                    }}
                    className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-start text-base ${
                      idx === topSearchIdx
                        ? 'bg-surface-muted font-semibold text-text-heading'
                        : 'text-text-body hover:bg-surface-muted/60'
                    }`}
                  >
                    <span className="truncate font-medium">{prod.name}</span>
                    <span className="flex shrink-0 items-center gap-3 text-sm tabular-nums text-text-muted ltr-isolate">
                      <span>المتاح: {fmtInt(prod.quantity)} قطعة</span>
                      <span className="font-semibold text-text-heading">
                        {fmtMoney(prod.salePrice)}
                      </span>
                    </span>
                  </button>
                ))}

                <button
                  type="button"
                  role="option"
                  aria-selected={topSearchIdx === topSearchMatches.length}
                  onMouseDown={e => {
                    e.preventDefault();
                    setIsTopSearchOpen(false);
                    openQuickCreate(rows.find(r => !r.productId)?.id || null, topSearch.trim());
                  }}
                  className={`mt-1 flex min-h-11 w-full cursor-pointer items-center gap-2 border-t border-border-default px-3 py-2 text-start text-base font-semibold ${
                    topSearchIdx === topSearchMatches.length
                      ? 'bg-surface-muted text-text-heading'
                      : 'text-text-heading hover:bg-surface-muted/60'
                  }`}
                >
                  <Plus className="size-4 text-text-muted" aria-hidden="true" />
                  <span>إضافة صنف جديد</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {pasteReport && (
          <div className="flex items-center justify-between gap-2 border-b border-border-default bg-surface-muted px-6 py-2.5 text-sm text-text-body">
            <span className="flex items-center gap-2">
              <ClipboardPaste className="size-4 shrink-0 text-text-muted" />
              <span>
                تم إدراج {pasteReport.matched} سطر
                {pasteReport.unmatched > 0
                  ? ` · لم يتم مطابقة ${pasteReport.unmatched}: ${(pasteReport.unmatchedSamples || []).slice(0, 3).join('، ')}`
                  : ''}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setPasteReport(null)}
              className="cursor-pointer rounded p-1 text-text-muted hover:text-text-heading"
              aria-label="إغلاق"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {/* Desktop Table (>= 768px): الصنف | كرتونة | قطعة | سعر القطعة | الإجمالي | row menu */}
        <div className="hidden overflow-x-auto md:block">
          <table role="grid" className="w-full border-collapse text-start">
            <thead className="border-b border-border-default bg-surface-muted/60 text-sm font-medium text-text-muted">
              <tr>
                <th className="h-12 min-w-[260px] px-6 text-start font-medium">الصنف</th>
                <th className="h-12 w-28 px-3 text-end font-medium">كرتونة</th>
                <th className="h-12 w-28 px-3 text-end font-medium">قطعة</th>
                <th className="h-12 w-36 px-3 text-end font-medium">سعر القطعة</th>
                <th className="h-12 w-36 px-4 text-end font-medium">الإجمالي</th>
                <th className="h-12 w-14 px-2 text-center" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map((row, rowIndex) => {
                const calc = invoiceSummary.lines[rowIndex];
                const totalPieces = toTotalPieces(
                  row.cartonsCount,
                  row.loosePiecesCount,
                  row.piecesPerCarton
                );
                const expiryText = getExpiryWarningText(row);
                const isLoss =
                  Boolean(row.productId) &&
                  Boolean(calc && calc.totalPieces > 0 && calc.guardrailStatus === 'loss');
                const isOverStock =
                  Boolean(row.productId) && totalPieces > row.availableStock;

                return (
                  <tr
                    key={row.id}
                    className="min-h-16 bg-surface-card transition-colors duration-150 hover:bg-surface-muted/40"
                  >
                    {/* الصنف */}
                    <td className="px-6 py-2 align-top">
                      <RowItemInput
                        products={products}
                        selectedProductId={row.productId}
                        inputRef={el => {
                          cellRefs.current.set(`${rowIndex}:item`, el);
                        }}
                        onSelectProduct={prod => {
                          selectProductForRow(row.id, prod);
                          window.setTimeout(
                            () =>
                              focusCell(
                                rowIndex,
                                prod.piecesPerCarton > 1 ? 'cartons' : 'pieces'
                              ),
                            20
                          );
                        }}
                        onBarcodeOrEnterUnmatched={code => handleBarcodeEntry(code, row.id)}
                        onCreateNewItem={seed => openQuickCreate(row.id, seed)}
                        onCellKeyDown={e => handleCellKeyDown(rowIndex, 'item', e)}
                      />

                      {row.productId && (
                        <div className="mt-1.5 space-y-0.5">
                          <div
                            className={`text-sm tabular-nums ${
                              isOverStock ? 'font-medium text-warning-text' : 'text-text-muted'
                            }`}
                          >
                            المتاح: {fmtInt(row.availableStock)} قطعة
                            {row.cartonsCount > 0 ? ` = ${fmtInt(totalPieces)} قطعة` : ''}
                          </div>
                          {expiryText && (
                            <div className="text-xs font-medium text-warning-text">
                              {expiryText}
                            </div>
                          )}
                          {isLoss && (
                            <div className="text-xs font-medium text-warning-text">
                              سعر البيع أقل من التكلفة
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    {/* كرتونة */}
                    <td className="px-3 py-2 align-top">
                      <input
                        ref={el => {
                          cellRefs.current.set(`${rowIndex}:cartons`, el);
                        }}
                        type="number"
                        min="0"
                        value={row.cartonsCount}
                        disabled={!row.productId || row.piecesPerCarton <= 1}
                        onChange={e =>
                          updateRow(row.id, {
                            cartonsCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                          })
                        }
                        onKeyDown={e => handleCellKeyDown(rowIndex, 'cartons', e)}
                        aria-label="كرتونة"
                        className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] text-text-heading tabular-nums transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-muted/40 disabled:text-text-subtle"
                      />
                    </td>

                    {/* قطعة */}
                    <td className="px-3 py-2 align-top">
                      <input
                        ref={el => {
                          cellRefs.current.set(`${rowIndex}:pieces`, el);
                        }}
                        type="number"
                        min="0"
                        value={row.loosePiecesCount}
                        disabled={!row.productId}
                        onChange={e =>
                          updateRow(row.id, {
                            loosePiecesCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                          })
                        }
                        onKeyDown={e => handleCellKeyDown(rowIndex, 'pieces', e)}
                        aria-label="قطعة"
                        className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] text-text-heading tabular-nums transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-muted/40 disabled:text-text-subtle"
                      />
                    </td>

                    {/* سعر القطعة */}
                    <td className="px-3 py-2 align-top">
                      <input
                        ref={el => {
                          cellRefs.current.set(`${rowIndex}:price`, el);
                        }}
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.baseSellPrice}
                        disabled={!row.productId}
                        onChange={e =>
                          updateRow(row.id, {
                            baseSellPrice: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        onKeyDown={e => handleCellKeyDown(rowIndex, 'price', e)}
                        aria-label="سعر القطعة"
                        className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] text-text-heading tabular-nums transition-colors duration-150 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-muted/40 disabled:text-text-subtle"
                      />
                    </td>

                    {/* الإجمالي (plain text, calculated) */}
                    <td className="px-4 py-2 text-end align-top">
                      <div className="flex min-h-12 flex-col items-end justify-center">
                        <span className="text-[18px] font-semibold text-text-heading tabular-nums ltr-isolate">
                          {fmtMoney(calc?.finalNetLineTotal || 0)}
                        </span>
                        {row.lineDiscountValue > 0 && (
                          <span className="text-xs text-text-muted tabular-nums">
                            خصم {fmtMoney(row.lineDiscountValue)}
                          </span>
                        )}
                        {isAdmin && row.productId && calc && calc.totalPieces > 0 && (
                          <span className="text-xs text-text-muted tabular-nums">
                            الهامش {calc.profitMarginPercent.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Row menu (...) */}
                    <td className="px-2 py-2 text-center align-top">
                      <div className="flex min-h-12 items-center justify-center">
                        <RowActionsMenu
                          label="إجراءات السطر"
                          actions={[
                            {
                              label: 'خصم على السطر',
                              disabled: !row.productId,
                              onSelect: () => openLineDiscount(row),
                            },
                            {
                              label: 'حذف',
                              danger: true,
                              disabled: rows.length <= 1 && !row.productId,
                              onSelect: () => removeRow(row.id),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Rows (< 768px) */}
        <div className="divide-y divide-border-default md:hidden">
          {rows.map((row, rowIndex) => {
            const calc = invoiceSummary.lines[rowIndex];
            const totalPieces = toTotalPieces(
              row.cartonsCount,
              row.loosePiecesCount,
              row.piecesPerCarton
            );
            const expiryText = getExpiryWarningText(row);
            const isLoss =
              Boolean(row.productId) &&
              Boolean(calc && calc.totalPieces > 0 && calc.guardrailStatus === 'loss');

            return (
              <div key={row.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <RowItemInput
                      products={products}
                      selectedProductId={row.productId}
                      onSelectProduct={prod => selectProductForRow(row.id, prod)}
                      onBarcodeOrEnterUnmatched={code => handleBarcodeEntry(code, row.id)}
                      onCreateNewItem={seed => openQuickCreate(row.id, seed)}
                      onCellKeyDown={() => undefined}
                    />
                    {row.productId && (
                      <div className="mt-1.5 space-y-0.5">
                        <div className="text-sm text-text-muted tabular-nums">
                          المتاح: {fmtInt(row.availableStock)} قطعة
                          {row.cartonsCount > 0 ? ` = ${fmtInt(totalPieces)} قطعة` : ''}
                        </div>
                        {expiryText && (
                          <div className="text-xs font-medium text-warning-text">{expiryText}</div>
                        )}
                        {isLoss && (
                          <div className="text-xs font-medium text-warning-text">
                            سعر البيع أقل من التكلفة
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <RowActionsMenu
                    label="إجراءات السطر"
                    actions={[
                      {
                        label: 'خصم على السطر',
                        disabled: !row.productId,
                        onSelect: () => openLineDiscount(row),
                      },
                      {
                        label: 'حذف',
                        danger: true,
                        disabled: rows.length <= 1 && !row.productId,
                        onSelect: () => removeRow(row.id),
                      },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="block text-sm text-text-muted">كرتونة</span>
                    <input
                      type="number"
                      min="0"
                      value={row.cartonsCount}
                      disabled={!row.productId || row.piecesPerCarton <= 1}
                      onChange={e =>
                        updateRow(row.id, {
                          cartonsCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        })
                      }
                      className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:bg-surface-muted/40"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-sm text-text-muted">قطعة</span>
                    <input
                      type="number"
                      min="0"
                      value={row.loosePiecesCount}
                      disabled={!row.productId}
                      onChange={e =>
                        updateRow(row.id, {
                          loosePiecesCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                        })
                      }
                      className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:bg-surface-muted/40"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-sm text-text-muted">سعر القطعة</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.baseSellPrice}
                      disabled={!row.productId}
                      onChange={e =>
                        updateRow(row.id, {
                          baseSellPrice: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3 text-end text-[18px] tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none disabled:bg-surface-muted/40"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-sm text-text-muted">الإجمالي</span>
                  <div className="text-end">
                    <span className="text-[18px] font-semibold text-text-heading tabular-nums ltr-isolate">
                      {fmtMoney(calc?.finalNetLineTotal || 0)}
                    </span>
                    {row.lineDiscountValue > 0 && (
                      <span className="block text-xs text-text-muted tabular-nums">
                        خصم {fmtMoney(row.lineDiscountValue)}
                      </span>
                    )}
                    {isAdmin && row.productId && calc && calc.totalPieces > 0 && (
                      <span className="block text-xs text-text-muted tabular-nums">
                        الهامش {calc.profitMarginPercent.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Fixed/Sticky Bottom Footer Bar: soft top shadow, 24px padding */}
      <footer className="sticky bottom-16 z-30 mt-auto rounded-lg border border-border-default bg-surface-card p-6 shadow-top md:bottom-2">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          {/* Start Group: Payment Method */}
          <div className="space-y-3">
            <span className="block text-sm font-medium text-text-muted">طريقة الدفع</span>
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="radiogroup"
                aria-label="طريقة الدفع"
                className="inline-flex rounded-lg border border-border-default bg-surface-muted p-1"
              >
                {(
                  [
                    ['paid', 'نقدي'],
                    ['credit', 'آجل'],
                    ['partial', 'جزئي'],
                  ] as const
                ).map(([mode, label]) => {
                  const active = paymentStatus === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPaymentStatus(mode)}
                      className={`min-h-10 cursor-pointer rounded-md px-4 text-base font-medium transition-colors duration-150 ${
                        active
                          ? 'bg-navy font-semibold text-text-on-dark'
                          : 'text-text-body hover:text-text-heading'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {paymentStatus === 'partial' && (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="sell-partial-paid" className="text-sm text-text-muted">
                      المدفوع
                    </label>
                    <input
                      id="sell-partial-paid"
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={paidAmount}
                      onChange={e =>
                        setPaidAmount(
                          e.target.value === '' ? '' : Math.max(0, Number(e.target.value))
                        )
                      }
                      placeholder="0.00"
                      className="h-11 w-32 rounded-md border border-border-input bg-surface-card px-3 text-end text-base font-medium text-text-heading tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-base">
                    <span className="text-sm text-text-muted">المتبقي:</span>
                    <span className="font-semibold text-text-heading tabular-nums ltr-isolate">
                      {fmtMoney(partialPaymentPreview.remainingAmount)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* End Group: Stacked Summary + Buttons */}
          <div className="flex flex-col gap-4 sm:min-w-[360px]">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-4 text-base">
                <span className="text-text-muted">المجموع</span>
                <span className="font-medium text-text-heading tabular-nums ltr-isolate">
                  {fmtMoney(invoiceSummary.grossTotal)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 text-base">
                <label htmlFor="invoice-discount-val" className="text-text-muted">
                  خصم على الفاتورة
                </label>
                <div className="flex h-11 w-44 items-center overflow-hidden rounded-md border border-border-input bg-surface-card focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
                  <input
                    id="invoice-discount-val"
                    type="number"
                    min="0"
                    step="0.01"
                    value={invoiceDiscountValue}
                    onChange={e =>
                      setInvoiceDiscountValue(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="h-full min-w-0 flex-1 bg-transparent px-3 text-end text-base font-medium text-text-heading tabular-nums focus:outline-none"
                  />
                  <div className="flex h-full shrink-0 items-center border-s border-border-input bg-surface-muted p-0.5">
                    {(
                      [
                        ['FIXED', 'ج.م'],
                        ['PERCENT', '%'],
                      ] as const
                    ).map(([unitKey, unitLabel]) => {
                      const active = invoiceDiscountType === unitKey;
                      return (
                        <button
                          key={unitKey}
                          type="button"
                          onClick={() => setInvoiceDiscountType(unitKey)}
                          className={`h-full min-w-9 cursor-pointer rounded px-2 text-xs font-semibold transition-colors duration-150 ${
                            active
                              ? 'bg-navy text-text-on-dark'
                              : 'text-text-muted hover:text-text-heading'
                          }`}
                        >
                          {unitLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-4 border-t border-border-default pt-2.5">
                <span className="text-base font-semibold text-text-heading">الإجمالي المطلوب</span>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span
                    className={`text-[34px] font-bold leading-tight ltr-isolate ${
                      invoiceSummary.finalNetTotal < 0 ? 'text-danger' : 'text-text-heading'
                    }`}
                  >
                    {fmtMoney(invoiceSummary.finalNetTotal)}
                  </span>
                  <span className="text-sm font-medium text-text-muted">ج.م</span>
                </div>
              </div>

              {isAdmin && invoiceSummary.grossTotal > 0 && (
                <div className="text-end text-xs text-text-muted tabular-nums">
                  متوسط الهامش: {invoiceSummary.overallMargin.toFixed(1)}%
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={isSubmitting}
                onClick={() => void handleSaveSale(false, true)}
              >
                حفظ وفاتورة جديدة
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                title="Ctrl+Enter"
                isLoading={isSubmitting}
                onClick={() => void handleSaveSale(false, false)}
              >
                حفظ
              </Button>
            </div>
          </div>
        </div>
      </footer>

      <Dialog
        isOpen={Boolean(discountDialogRow)}
        onClose={() => setDiscountDialogRowId(null)}
        title={discountDialogRow ? `خصم على السطر — ${discountDialogRow.productName}` : 'خصم على السطر'}
        size="sm"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="row-discount-amount" className="block text-sm font-medium text-text-body">
              قيمة الخصم (ج.م)
            </label>
            <input
              id="row-discount-amount"
              type="number"
              min="0"
              step="0.01"
              autoFocus
              value={discountInputValue}
              onChange={e => setDiscountInputValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLineDiscount();
                }
              }}
              placeholder="0.00"
              className="h-12 w-full rounded-md border border-border-input bg-surface-card px-3.5 text-end text-base font-medium text-text-heading tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20 focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="md" onClick={() => setDiscountDialogRowId(null)}>
              إلغاء
            </Button>
            <Button type="button" variant="primary" size="md" onClick={applyLineDiscount}>
              تطبيق
            </Button>
          </div>
        </div>
      </Dialog>

      <QuickProductModal
        isOpen={isQuickProductModalOpen}
        initialBarcode={quickProductInitialBarcode}
        initialName={quickProductInitialName}
        invoiceType="sales"
        onClose={() => setIsQuickProductModalOpen(false)}
        onProductCreated={newProd => {
          setIsQuickProductModalOpen(false);
          const targetId = quickProductTargetRowId || rows.find(r => !r.productId)?.id;
          if (targetId) {
            setRows(prev =>
              withTrailingEmptyRow(
                prev.map(r => {
                  if (r.id !== targetId) return r;
                  const next = buildRowFromProduct(targetId, newProd);
                  next.loosePiecesCount = 1;
                  return next;
                })
              )
            );
          } else {
            const nextRow = buildRowFromProduct(`srow-new-${Date.now()}`, newProd);
            nextRow.loosePiecesCount = 1;
            setRows(prev => withTrailingEmptyRow([...prev, nextRow]));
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
