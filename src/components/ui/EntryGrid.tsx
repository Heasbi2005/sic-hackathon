import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ClipboardPaste, Plus, Trash2, X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { sharedComponentsCopy } from '../../i18n/assistantPagesCopy';
import { Product } from '../../types/inventory';
import { Button } from './Button';

export interface CellValidation {
  level: 'error' | 'warning';
  message: string;
}

export interface EntryGridColumn<TRow> {
  id: string;
  header: string;
  widthClass?: string;
  align?: 'start' | 'end' | 'center';
  readOnly?: boolean;
  disabled?: (row: TRow) => boolean;
  validation?: (row: TRow, rowIndex: number) => CellValidation | null;
  renderCell: (ctx: {
    row: TRow;
    rowIndex: number;
    focusNextEditable: () => void;
    registerInputRef: (el: HTMLElement | null) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  }) => React.ReactNode;
  /** Compact mobile stacked field renderer (falls back to renderCell if omitted) */
  renderMobileField?: (ctx: {
    row: TRow;
    rowIndex: number;
    focusNextEditable: () => void;
    registerInputRef: (el: HTMLElement | null) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  }) => React.ReactNode;
}

export interface EntryGridItemComboboxProps {
  products: Product[];
  selectedProductId: string;
  customName?: string;
  placeholder?: string;
  showStock?: boolean;
  inputRef?: (el: HTMLElement | null) => void;
  onSelectProduct: (product: Product) => void;
  onBarcodeOrEnterUnmatched?: (rawText: string) => Promise<'handled' | 'not_found' | 'ignore'>;
  onCustomNameChange?: (name: string) => void;
  onCellKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void;
  unknownBarcode?: string | null;
  onCreateUnknownBarcode?: (code: string) => void;
  allowCustomName?: boolean;
}

/**
 * Compact spreadsheet-cell combobox for item selection + barcode burst handling.
 */
export const EntryGridItemCombobox: React.FC<EntryGridItemComboboxProps> = ({
  products,
  selectedProductId,
  customName,
  placeholder,
  showStock = true,
  inputRef,
  onSelectProduct,
  onBarcodeOrEnterUnmatched,
  onCustomNameChange,
  onCellKeyDown,
  unknownBarcode,
  onCreateUnknownBarcode,
  allowCustomName = false,
}) => {
  const { locale, t } = useLocale();
  const gridCopy = sharedComponentsCopy(locale).entryGrid;
  const selectedProduct = useMemo(
    () => products.find(p => p.id === selectedProductId),
    [products, selectedProductId]
  );

  const [query, setQuery] = useState(selectedProduct?.name || customName || '');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const lastKeyTimeRef = useRef<number>(0);
  const burstCountRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(selectedProduct?.name || customName || '');
  }, [selectedProduct?.name, customName]);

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
  }, [products, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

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

    if (e.key === 'ArrowDown') {
      if (isOpen && matches.length > 0) {
        e.preventDefault();
        setActiveIdx(prev => (prev + 1) % matches.length);
        return;
      }
    }
    if (e.key === 'ArrowUp') {
      if (isOpen && matches.length > 0) {
        e.preventDefault();
        setActiveIdx(prev => (prev - 1 + matches.length) % matches.length);
        return;
      }
    }
    if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery(selectedProduct?.name || customName || '');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const trimmed = query.trim();
      const isBurst = burstCountRef.current >= 4;
      burstCountRef.current = 0;

      // Exact barcode match or scanner burst
      if (trimmed && (isBurst || /^[0-9A-Za-z\-_()]+$/.test(trimmed)) && onBarcodeOrEnterUnmatched) {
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

      if (isOpen && matches[activeIdx]) {
        pickProduct(matches[activeIdx]);
        return;
      }

      if (allowCustomName && trimmed && onCustomNameChange) {
        onCustomNameChange(trimmed);
        setIsOpen(false);
      }
      return;
    }

    onCellKeyDown?.(e);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={e => {
            const val = e.target.value;
            setQuery(val);
            setIsOpen(true);
            if (allowCustomName && onCustomNameChange && !selectedProduct) {
              onCustomNameChange(val);
            }
          }}
          onKeyDown={e => void handleKeyDown(e)}
          placeholder={placeholder || t('grid.search')}
          className="h-10 w-full min-w-0 bg-transparent px-2 text-[15px] font-medium text-text-heading placeholder:text-text-subtle focus:outline-none"
        />
        {showStock && selectedProduct && (
          <span className="shrink-0 text-[11px] text-text-muted tabular-nums ltr-isolate">
            ({selectedProduct.quantity})
          </span>
        )}
      </div>

      {unknownBarcode && onCreateUnknownBarcode && (
        <div className="mt-0.5 flex items-center justify-between gap-2 rounded bg-warning-bg px-1.5 py-0.5 text-[11px] text-warning-text">
          <span className="truncate">
            {t('grid.unknownBarcode')}: <strong className="ltr-isolate">{unknownBarcode}</strong>
          </span>
          <button
            type="button"
            onClick={() => onCreateUnknownBarcode(unknownBarcode)}
            className="shrink-0 cursor-pointer font-semibold text-brand-700 underline"
          >
            {t('grid.createItemPrompt')}
          </button>
        </div>
      )}

      {isOpen && (matches.length > 0 || (allowCustomName && query.trim())) && (
        <div
          role="listbox"
          className="absolute start-0 top-full z-50 mt-1 max-h-56 w-80 max-w-[90vw] overflow-y-auto rounded-lg border border-border-default bg-surface-card p-1 shadow-lg"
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
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-start text-xs ${
                idx === activeIdx
                  ? 'bg-brand-50 font-semibold text-brand-700'
                  : 'text-text-body hover:bg-surface-muted'
              }`}
            >
              <span className="min-w-0 truncate">
                <span className="block truncate">{prod.name}</span>
                {prod.brand && (
                  <span className="text-[10px] font-normal text-text-muted">{prod.brand}</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-text-muted ltr-isolate">
                <span>
                  {prod.quantity} {gridCopy.qtyAbbr}
                </span>
                <span className="font-semibold text-text-heading">
                  {prod.salePrice.toLocaleString('en-US')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export interface EntryGridProps<TRow> {
  rows: TRow[];
  getRowId: (row: TRow) => string;
  columns: Array<EntryGridColumn<TRow>>;
  onAddRow: () => void;
  onRemoveRow: (rowId: string) => void;
  onSaveDocument?: () => void;
  onPasteRows?: (tsvRows: string[][]) => { matched: number; unmatched: number; unmatchedSamples?: string[] } | void;
  onOpenQuickProduct?: () => void;
  onOpenScanner?: () => void;
  draftRestored?: boolean;
  onDiscardDraft?: () => void;
  toolbarLabel?: string;
}

export function EntryGrid<TRow>({
  rows,
  getRowId,
  columns,
  onAddRow,
  onRemoveRow,
  onSaveDocument,
  onPasteRows,
  onOpenQuickProduct,
  onOpenScanner,
  draftRestored = false,
  onDiscardDraft,
  toolbarLabel,
}: EntryGridProps<TRow>) {
  const { isRtl, locale, t } = useLocale();
  const gridCopy = sharedComponentsCopy(locale).entryGrid;
  const [pasteReport, setPasteReport] = useState<{
    matched: number;
    unmatched: number;
    unmatchedSamples?: string[];
  } | null>(null);

  const cellRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const pendingFocusRef = useRef<{ rowIdx: number; colId: string } | null>(null);

  const editableColIds = useMemo(
    () => columns.filter(c => !c.readOnly).map(c => c.id),
    [columns]
  );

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

  const moveNextEditable = useCallback(
    (rowIdx: number, currentColId: string) => {
      const currentRow = rows[rowIdx];
      const idx = editableColIds.indexOf(currentColId);
      for (let i = idx + 1; i < editableColIds.length; i++) {
        const candidateId = editableColIds[i];
        const colSpec = columns.find(c => c.id === candidateId);
        if (currentRow && colSpec?.disabled?.(currentRow)) continue;
        if (focusCell(rowIdx, candidateId)) return;
      }
      if (rowIdx + 1 < rows.length) {
        const firstCol = editableColIds[0];
        if (firstCol) focusCell(rowIdx + 1, firstCol);
      } else {
        const firstCol = editableColIds[0];
        if (firstCol) pendingFocusRef.current = { rowIdx: rows.length, colId: firstCol };
        onAddRow();
      }
    },
    [rows, editableColIds, columns, focusCell, onAddRow]
  );

  const handleCellKeyDown = useCallback(
    (rowIdx: number, colId: string, e: React.KeyboardEvent<HTMLElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (onSaveDocument) {
          e.preventDefault();
          onSaveDocument();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Backspace') {
        e.preventDefault();
        const rowId = getRowId(rows[rowIdx]);
        onRemoveRow(rowId);
        pendingFocusRef.current = {
          rowIdx: Math.max(0, rowIdx - 1),
          colId: editableColIds[0] || colId,
        };
        return;
      }
      if (e.key === 'Insert') {
        e.preventDefault();
        const firstCol = editableColIds[0];
        if (firstCol) pendingFocusRef.current = { rowIdx: rows.length, colId: firstCol };
        onAddRow();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const isLastCol = editableColIds[editableColIds.length - 1] === colId;
        if (rowIdx === rows.length - 1 && isLastCol) {
          const firstCol = editableColIds[0];
          if (firstCol) pendingFocusRef.current = { rowIdx: rows.length, colId: firstCol };
          onAddRow();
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
      if (e.key === 'ArrowDown') {
        if (rowIdx + 1 < rows.length) {
          e.preventDefault();
          focusCell(rowIdx + 1, colId);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        if (rowIdx > 0) {
          e.preventDefault();
          focusCell(rowIdx - 1, colId);
        }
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
        const idx = editableColIds.indexOf(colId);
        const step =
          (e.key === 'ArrowRight' && !isRtl) || (e.key === 'ArrowLeft' && isRtl) ? 1 : -1;
        const nextIdx = idx + step;
        if (nextIdx >= 0 && nextIdx < editableColIds.length) {
          const nextCol = editableColIds[nextIdx];
          const colSpec = columns.find(c => c.id === nextCol);
          if (!colSpec?.disabled?.(rows[rowIdx])) {
            e.preventDefault();
            focusCell(rowIdx, nextCol);
          }
        }
      }
    },
    [
      rows,
      editableColIds,
      columns,
      getRowId,
      focusCell,
      moveNextEditable,
      onAddRow,
      onRemoveRow,
      onSaveDocument,
      isRtl,
    ]
  );

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!onPasteRows) return;
    const text = e.clipboardData?.getData('text/plain');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    const parsed = text
      .split(/\r?\n/)
      .map(line => line.trimEnd())
      .filter(Boolean)
      .map(line => line.split('\t').map(cell => cell.trim()));
    if (parsed.length === 0) return;
    e.preventDefault();
    const res = onPasteRows(parsed);
    if (res) setPasteReport(res);
  };

  return (
    <div
      className="overflow-hidden rounded-lg border border-border-default bg-surface-card"
      onPaste={handlePaste}
    >
      {/* Compact Grid Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default bg-surface-muted/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {toolbarLabel && (
            <span className="text-xs font-semibold text-text-heading">{toolbarLabel}</span>
          )}
          {draftRestored && onDiscardDraft && (
            <span className="inline-flex items-center gap-2 rounded border border-warning/40 bg-warning-bg px-2 py-0.5 text-[11px] font-medium text-warning-text">
              <span>{t('grid.draftRestored')}</span>
              <button
                type="button"
                onClick={onDiscardDraft}
                className="cursor-pointer font-semibold underline"
              >
                {t('grid.discardDraft')}
              </button>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenQuickProduct && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenQuickProduct}
              icon={<Plus className="size-3.5" />}
              className="h-[var(--density-control-height)] text-xs"
            >
              {t('grid.newItem')}
            </Button>
          )}
          {onOpenScanner && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenScanner}
              title={t('grid.scanCamera')}
              aria-label={t('grid.scanCamera')}
              icon={<Camera className="size-3.5" />}
              className="h-[var(--density-control-height)] text-xs"
            >
              {t('grid.scanCamera')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              const firstCol = editableColIds[0];
              if (firstCol) pendingFocusRef.current = { rowIdx: rows.length, colId: firstCol };
              onAddRow();
            }}
            icon={<Plus className="size-3.5" />}
            className="h-[var(--density-control-height)] text-xs"
          >
            {t('grid.addRow')}
          </Button>
        </div>
      </div>

      {pasteReport && (
        <div className="flex items-center justify-between gap-2 border-b border-border-default bg-info-bg px-3 py-1.5 text-xs text-info-text">
          <span className="flex items-center gap-1.5">
            <ClipboardPaste className="size-3.5 shrink-0" />
            <span>
              {gridCopy.pasteInserted(
                pasteReport.matched,
                pasteReport.unmatched,
                pasteReport.unmatchedSamples || []
              )}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setPasteReport(null)}
            className="cursor-pointer rounded p-0.5 hover:bg-black/5"
            aria-label={t('common.close')}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Desktop / Tablet Entry Table (>= 768px) */}
      <div className="hidden overflow-x-auto md:block">
        <table role="grid" className="w-full border-collapse text-[15px] text-text-body">
          <thead className="bg-surface-muted text-sm font-semibold text-text-muted">
            <tr>
              <th className="h-14 w-10 border-b border-border-default px-2 text-center">
                #
              </th>
              {columns.map(col => (
                <th
                  key={col.id}
                  className={`h-14 whitespace-nowrap border-b border-border-default px-3 font-semibold ${
                    col.align === 'end'
                      ? 'text-end'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-start'
                  } ${col.widthClass || ''}`}
                >
                  {col.header}
                </th>
              ))}
              <th className="h-14 w-12 border-b border-border-default px-2 text-center" />
            </tr>
          </thead>

          <tbody>
            {rows.map((row, rowIndex) => {
              const rowId = getRowId(row);
              return (
                <tr
                  key={rowId}
                  className="h-14 border-b border-border-default bg-surface-card transition-colors duration-150 hover:bg-surface-muted/60"
                >
                  <td className="px-2 text-center text-sm text-text-muted tabular-nums">
                    {rowIndex + 1}
                  </td>

                  {columns.map(col => {
                    const disabled = Boolean(col.disabled?.(row));
                    const validation = col.validation?.(row, rowIndex);
                    const cellTone =
                      validation?.level === 'error'
                        ? 'ring-1 ring-inset ring-danger bg-danger-bg/40'
                        : validation?.level === 'warning'
                          ? 'ring-1 ring-inset ring-accent-yellow bg-warning-bg/50'
                          : col.readOnly || disabled
                            ? 'bg-surface-muted/40 text-text-muted'
                            : '';

                    return (
                      <td
                        key={col.id}
                        title={validation?.message}
                        className={`h-14 px-2.5 align-middle ${
                          col.align === 'end'
                            ? 'text-end tabular-nums'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-start'
                        } ${cellTone}`}
                      >
                        {col.renderCell({
                          row,
                          rowIndex,
                          focusNextEditable: () => moveNextEditable(rowIndex, col.id),
                          registerInputRef: el => {
                            cellRefs.current.set(`${rowIndex}:${col.id}`, el);
                          },
                          onKeyDown: e => handleCellKeyDown(rowIndex, col.id, e),
                        })}
                      </td>
                    );
                  })}

                  <td className="px-2 text-center">
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => onRemoveRow(rowId)}
                      aria-label={gridCopy.deleteRowAria}
                      className="inline-flex size-10 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-danger-bg hover:text-danger-text"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Per-Line Rows (< 768px) */}
      <div className="divide-y divide-border-default md:hidden">
        {rows.map((row, rowIndex) => {
          const rowId = getRowId(row);
          return (
            <div key={rowId} className="space-y-2 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted tabular-nums">
                  #{rowIndex + 1}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveRow(rowId)}
                  className="flex size-8 items-center justify-center rounded text-text-muted hover:bg-danger-bg hover:text-danger-text"
                  aria-label={gridCopy.deleteRowAria}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {columns.map(col => (
                  <div
                    key={col.id}
                    className={`rounded border border-border-default px-2 py-1.5 ${
                      col.id === 'item' ? 'col-span-2' : ''
                    } ${col.readOnly ? 'bg-surface-muted/50' : 'bg-surface-card'}`}
                  >
                    <span className="mb-0.5 block text-[10px] font-medium text-text-muted">
                      {col.header}
                    </span>
                    {(col.renderMobileField || col.renderCell)({
                      row,
                      rowIndex,
                      focusNextEditable: () => moveNextEditable(rowIndex, col.id),
                      registerInputRef: () => undefined,
                      onKeyDown: () => undefined,
                    })}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
