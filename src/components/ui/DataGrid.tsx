import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnSizingState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Filter,
  RotateCcw,
  RotateCw,
  Search,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useToast } from '../../context/ToastContext';
import { Button } from './Button';
import { Skeleton } from './Spinner';

export interface DataGridColumn<T> {
  id: string;
  header: string;
  accessorFn?: (row: T) => string | number | null | undefined;
  cell?: (row: T) => React.ReactNode;
  numeric?: boolean;
  align?: 'start' | 'end' | 'center';
  sortable?: boolean;
  filterable?: boolean;
  defaultHidden?: boolean;
  width?: number;
  minWidth?: number;
  stickyStart?: boolean;
  footerAggregate?: 'sum' | 'count' | ((rows: T[]) => React.ReactNode);
  /** Used for TSV copy to Excel; falls back to accessorFn */
  copyValue?: (row: T) => string | number;
  /** Optional inline cell editor triggered on double-click or F2 */
  onInlineEdit?: (row: T) => void;
}

export interface DataGridProps<T> {
  gridId: string;
  rows: T[];
  columns: Array<DataGridColumn<T>>;
  getRowId: (row: T, index: number) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyMessage?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => React.ReactNode;
  selectable?: boolean;
  zebra?: boolean;
  /** Toolbar props (renders unified one-row toolbar if provided) */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  toolbarTabs?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  summaryText?: string;
  /** Enable virtualization automatically when rows > 60 */
  virtualThreshold?: number;
  maxHeightClass?: string;
  /** Optional server-side pagination hook */
  footerExtra?: React.ReactNode;
}

interface PersistedGridPrefs {
  visibility?: VisibilityState;
  sizing?: ColumnSizingState;
  order?: string[];
}

function readGridPrefs(userId: string | undefined, gridId: string): PersistedGridPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`hesabi_grid_${userId || 'anon'}_${gridId}`);
    return raw ? (JSON.parse(raw) as PersistedGridPrefs) : {};
  } catch {
    return {};
  }
}

function writeGridPrefs(userId: string | undefined, gridId: string, prefs: PersistedGridPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`hesabi_grid_${userId || 'anon'}_${gridId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota restrictions
  }
}

function setElementWidth(el: HTMLElement | null, widthPx?: number) {
  if (!el || widthPx === undefined) return;
  el.style.width = `${widthPx}px`;
  el.style.minWidth = `${widthPx}px`;
}

function setSpacerHeight(el: HTMLElement | null, heightPx: number) {
  if (!el) return;
  el.style.height = `${Math.max(0, heightPx)}px`;
}

export function DataGrid<T>({
  gridId,
  rows,
  columns,
  getRowId,
  loading = false,
  error = null,
  onRetry,
  emptyMessage,
  emptyAction,
  onRowClick,
  rowActions,
  selectable = false,
  zebra = true,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  toolbarTabs,
  toolbarExtra,
  summaryText,
  virtualThreshold = 60,
  maxHeightClass = 'max-h-[calc(100vh-250px)]',
  footerExtra,
}: DataGridProps<T>) {
  const { currentUser } = useAuth();
  const { isRtl, t } = useLocale();
  const { showToast } = useToast();

  const initialPrefs = useMemo(
    () => readGridPrefs(currentUser?.id, gridId),
    [currentUser?.id, gridId]
  );

  const defaultVisibility = useMemo<VisibilityState>(() => {
    const vis: VisibilityState = {};
    for (const col of columns) {
      if (col.defaultHidden) vis[col.id] = false;
    }
    return { ...vis, ...(initialPrefs.visibility || {}) };
  }, [columns, initialPrefs.visibility]);

  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(defaultVisibility);
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(initialPrefs.sizing || {});
  const [columnOrder, setColumnOrder] = useState<string[]>(initialPrefs.order || []);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [openFilterColId, setOpenFilterColId] = useState<string | null>(null);
  const [focusedCell, setFocusedCell] = useState<{ row: number; col: number } | null>(null);

  const scrollParentRef = useRef<HTMLDivElement>(null);
  const columnsMenuRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    writeGridPrefs(currentUser?.id, gridId, {
      visibility: columnVisibility,
      sizing: columnSizing,
      order: columnOrder,
    });
  }, [currentUser?.id, gridId, columnVisibility, columnSizing, columnOrder]);

  useEffect(() => {
    if (!columnsMenuOpen && !openFilterColId) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (columnsMenuOpen && !columnsMenuRef.current?.contains(target)) {
        setColumnsMenuOpen(false);
      }
      if (openFilterColId && !(e.target as HTMLElement)?.closest('[data-col-filter]')) {
        setOpenFilterColId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColumnsMenuOpen(false);
        setOpenFilterColId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [columnsMenuOpen, openFilterColId]);

  const tableColumns = useMemo<ColumnDef<T, unknown>[]>(() => {
    const defs: ColumnDef<T, unknown>[] = [];

    if (selectable) {
      defs.push({
        id: '__select',
        size: 38,
        minSize: 36,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        header: ({ table }) => (
          <input
            type="checkbox"
            checked={table.getIsAllRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
            aria-label={t('grid.selectedCount')}
            className="size-3.5 cursor-pointer accent-brand-600"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
            onClick={e => e.stopPropagation()}
            aria-label={t('grid.selectedCount')}
            className="size-3.5 cursor-pointer accent-brand-600"
          />
        ),
      });
    }

    for (const col of columns) {
      defs.push({
        id: col.id,
        accessorFn: row => (col.accessorFn ? col.accessorFn(row) : undefined),
        size: col.width || 140,
        minSize: col.minWidth || 80,
        enableSorting: col.sortable !== false && Boolean(col.accessorFn),
        enableColumnFilter: col.filterable !== false && Boolean(col.accessorFn),
        header: () => col.header,
        cell: ({ row }) => {
          if (col.cell) return col.cell(row.original);
          const val = col.accessorFn ? col.accessorFn(row.original) : '';
          if (typeof val === 'number') {
            return val.toLocaleString('en-US');
          }
          return val ?? '—';
        },
        filterFn: (row, columnId, filterValue) => {
          const needle = String(filterValue || '').trim().toLowerCase();
          if (!needle) return true;
          const v = row.getValue(columnId);
          return String(v ?? '').toLowerCase().includes(needle);
        },
      });
    }

    if (rowActions) {
      defs.push({
        id: '__actions',
        size: 64,
        minSize: 56,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        header: () => t('grid.actions'),
        cell: ({ row }) => (
          <div onClick={e => e.stopPropagation()} className="inline-flex items-center justify-center">
            {rowActions(row.original)}
          </div>
        ),
      });
    }

    return defs;
  }, [columns, selectable, rowActions, t]);

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    getRowId,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      columnSizing,
      columnOrder,
      rowSelection,
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnSizingChange: setColumnSizing,
    onColumnOrderChange: setColumnOrder,
    onRowSelectionChange: setRowSelection,
    columnResizeMode: 'onChange',
    columnResizeDirection: isRtl ? 'rtl' : 'ltr',
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const tableRows = table.getRowModel().rows;
  const visibleColumns = table.getVisibleLeafColumns();
  const shouldVirtualize = tableRows.length > virtualThreshold;

  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? tableRows.length : 0,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 36,
    overscan: 12,
  });

  const virtualItems = shouldVirtualize ? rowVirtualizer.getVirtualItems() : [];
  const paddingTop = shouldVirtualize && virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    shouldVirtualize && virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;

  const displayedRows = shouldVirtualize
    ? virtualItems.map(vi => ({ row: tableRows[vi.index], rowIndex: vi.index }))
    : tableRows.map((row, rowIndex) => ({ row, rowIndex }));

  const filteredOriginals = useMemo(() => tableRows.map(r => r.original), [tableRows]);

  const hasFooter = useMemo(
    () => columns.some(c => c.footerAggregate !== undefined),
    [columns]
  );

  // Copy selected rows or focused cell as TSV on Ctrl+C / Cmd+C
  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const selectionText = window.getSelection()?.toString();
        if (selectionText) return; // Let normal text selection copy naturally

        const selected = table.getSelectedRowModel().rows;
        const dataCols = columns.filter(c => columnVisibility[c.id] !== false);
        let tsv = '';

        if (selected.length > 0) {
          const headerLine = dataCols.map(c => c.header).join('\t');
          const lines = selected.map(r =>
            dataCols
              .map(c => {
                const raw = c.copyValue
                  ? c.copyValue(r.original)
                  : c.accessorFn
                    ? c.accessorFn(r.original)
                    : '';
                return String(raw ?? '').replace(/[\t\r\n]+/g, ' ');
              })
              .join('\t')
          );
          tsv = [headerLine, ...lines].join('\n');
        } else if (focusedCell && tableRows[focusedCell.row]) {
          const targetColDef = visibleColumns[focusedCell.col];
          const colSpec = columns.find(c => c.id === targetColDef?.id);
          if (colSpec) {
            const raw = colSpec.copyValue
              ? colSpec.copyValue(tableRows[focusedCell.row].original)
              : colSpec.accessorFn
                ? colSpec.accessorFn(tableRows[focusedCell.row].original)
                : '';
            tsv = String(raw ?? '');
          }
        }

        if (tsv) {
          e.preventDefault();
          void navigator.clipboard?.writeText(tsv);
          showToast(t('grid.copiedToClipboard'), 'info');
        }
        return;
      }

      if (!focusedCell) return;
      const maxRow = tableRows.length - 1;
      const maxCol = visibleColumns.length - 1;
      let nextRow = focusedCell.row;
      let nextCol = focusedCell.col;

      if (e.key === 'ArrowDown') nextRow = Math.min(maxRow, focusedCell.row + 1);
      else if (e.key === 'ArrowUp') nextRow = Math.max(0, focusedCell.row - 1);
      else if (e.key === 'ArrowRight') {
        nextCol = isRtl
          ? Math.max(0, focusedCell.col - 1)
          : Math.min(maxCol, focusedCell.col + 1);
      } else if (e.key === 'ArrowLeft') {
        nextCol = isRtl
          ? Math.min(maxCol, focusedCell.col + 1)
          : Math.max(0, focusedCell.col - 1);
      } else if (e.key === 'F2') {
        const colSpec = columns.find(c => c.id === visibleColumns[focusedCell.col]?.id);
        if (colSpec?.onInlineEdit && tableRows[focusedCell.row]) {
          e.preventDefault();
          colSpec.onInlineEdit(tableRows[focusedCell.row].original);
        }
        return;
      } else if (e.key === 'Enter' && tableRows[focusedCell.row] && onRowClick) {
        if ((e.target as HTMLElement)?.tagName !== 'INPUT') {
          e.preventDefault();
          onRowClick(tableRows[focusedCell.row].original);
        }
        return;
      } else {
        return;
      }

      if (nextRow !== focusedCell.row || nextCol !== focusedCell.col) {
        e.preventDefault();
        setFocusedCell({ row: nextRow, col: nextCol });
        const cellEl = gridContainerRef.current?.querySelector<HTMLElement>(
          `[data-grid-cell="${nextRow}:${nextCol}"]`
        );
        cellEl?.focus();
      }
    },
    [
      focusedCell,
      table,
      tableRows,
      visibleColumns,
      columns,
      columnVisibility,
      isRtl,
      onRowClick,
      showToast,
      t,
    ]
  );

  const renderFooterCell = (colId: string) => {
    if (colId === '__select') return null;
    if (colId === '__actions') return null;
    const spec = columns.find(c => c.id === colId);
    if (!spec?.footerAggregate) {
      return colId === columns[0]?.id ? (
        <span className="text-xs font-semibold text-text-muted">
          {t('grid.total')} ({filteredOriginals.length.toLocaleString('en-US')})
        </span>
      ) : null;
    }
    if (typeof spec.footerAggregate === 'function') {
      return spec.footerAggregate(filteredOriginals);
    }
    if (spec.footerAggregate === 'count') {
      return filteredOriginals.length.toLocaleString('en-US');
    }
    const sum = filteredOriginals.reduce((acc, r) => {
      const val = spec.accessorFn ? Number(spec.accessorFn(r)) : 0;
      return acc + (Number.isFinite(val) ? val : 0);
    }, 0);
    return sum.toLocaleString('en-US', { maximumFractionDigits: 2 });
  };

  const colMetaMap = useMemo(() => {
    const map = new Map<string, DataGridColumn<T>>();
    for (const c of columns) map.set(c.id, c);
    return map;
  }, [columns]);

  const showToolbar =
    onSearchChange !== undefined ||
    toolbarTabs !== undefined ||
    toolbarExtra !== undefined ||
    summaryText !== undefined ||
    columns.length > 0;

  const selectedCount = Object.keys(rowSelection).filter(k => rowSelection[k]).length;

  return (
    <div className="space-y-2.5" ref={gridContainerRef} onKeyDown={handleGridKeyDown}>
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-card px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            {onSearchChange !== undefined && (
              <div className="relative min-w-[200px] sm:w-64">
                <Search
                  className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchValue ?? ''}
                  onChange={e => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder || t('grid.search')}
                  aria-label={searchPlaceholder || t('grid.search')}
                  className="h-[var(--density-control-height)] w-full rounded-md border border-border-input bg-surface-card ps-8 pe-2.5 text-xs text-text-heading placeholder:text-text-subtle focus:border-brand-600 focus:outline-none"
                />
              </div>
            )}

            {toolbarTabs && <div className="flex flex-wrap items-center gap-1">{toolbarTabs}</div>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedCount > 0 && (
              <span className="rounded bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 tabular-nums ltr-isolate">
                {selectedCount} {t('grid.selectedCount')}
              </span>
            )}
            {summaryText && (
              <span className="text-xs font-medium text-text-muted tabular-nums">{summaryText}</span>
            )}
            {toolbarExtra}

            {/* Column visibility menu */}
            <div ref={columnsMenuRef} className="relative">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setColumnsMenuOpen(prev => !prev)}
                aria-expanded={columnsMenuOpen}
                icon={<Columns3 className="size-3.5" />}
                className="h-[var(--density-control-height)] text-xs"
              >
                {t('grid.columns')}
              </Button>
              {columnsMenuOpen && (
                <div className="absolute top-full end-0 z-40 mt-1 w-56 rounded-lg border border-border-default bg-surface-card p-2 shadow-lg">
                  <div className="mb-1.5 flex items-center justify-between border-b border-border-default pb-1.5">
                    <span className="text-[11px] font-semibold text-text-muted">
                      {t('grid.columns')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const resetVis: VisibilityState = {};
                        for (const c of columns) {
                          if (c.defaultHidden) resetVis[c.id] = false;
                        }
                        setColumnVisibility(resetVis);
                        setColumnSizing({});
                        setColumnOrder([]);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-brand-600 hover:underline"
                    >
                      <RotateCcw className="size-3" />
                      <span>{t('grid.resetColumns')}</span>
                    </button>
                  </div>
                  <div className="max-h-60 space-y-1 overflow-y-auto">
                    {table
                      .getAllLeafColumns()
                      .filter(c => c.getCanHide())
                      .map(col => {
                        const spec = colMetaMap.get(col.id);
                        return (
                          <label
                            key={col.id}
                            className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-text-body hover:bg-surface-muted"
                          >
                            <input
                              type="checkbox"
                              checked={col.getIsVisible()}
                              onChange={col.getToggleVisibilityHandler()}
                              className="size-3.5 accent-brand-600"
                            />
                            <span className="truncate">{spec?.header || col.id}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div
          className="space-y-1.5 rounded-lg border border-border-default bg-surface-card p-3"
          role="status"
        >
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-bg px-4 py-3 text-xs text-danger-text">
          <span className="font-medium">{error}</span>
          {onRetry && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<RotateCw className="size-3.5" />}
              onClick={onRetry}
            >
              {t('grid.retry')}
            </Button>
          )}
        </div>
      ) : tableRows.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-card px-4 py-6">
          <p className="text-xs font-medium text-text-muted">
            {emptyMessage || t('grid.empty')}
          </p>
          {emptyAction}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border-default bg-surface-card">
          <div ref={scrollParentRef} className={`w-full overflow-auto ${maxHeightClass}`}>
            <table
              role="grid"
              aria-rowcount={tableRows.length + 1}
              aria-colcount={visibleColumns.length}
              className="w-full border-collapse text-[13px] text-text-body"
            >
              <thead className="sticky top-0 z-20 bg-surface-muted text-xs font-medium text-text-muted">
                {table.getHeaderGroups().map(headerGroup => (
                  <tr key={headerGroup.id} role="row" aria-rowindex={1}>
                    {headerGroup.headers.map((header, colIdx) => {
                      const colSpec = colMetaMap.get(header.column.id);
                      const isNumeric = Boolean(colSpec?.numeric);
                      const alignClass = isNumeric || colSpec?.align === 'end'
                        ? 'text-end'
                        : colSpec?.align === 'center' || header.column.id === '__actions' || header.column.id === '__select'
                          ? 'text-center'
                          : 'text-start';
                      const isSticky =
                        Boolean(colSpec?.stickyStart) ||
                        (colIdx === 0 && header.column.id !== '__select');
                      const sorted = header.column.getIsSorted();
                      const filterVal = header.column.getFilterValue() as string | undefined;

                      return (
                        <th
                          key={header.id}
                          role="columnheader"
                          aria-colindex={colIdx + 1}
                          ref={el => setElementWidth(el, header.getSize())}
                          className={`relative h-[var(--density-row-height)] select-none whitespace-nowrap border-b border-e border-border-default bg-surface-muted px-2.5 font-medium last:border-e-0 ${alignClass} ${
                            isSticky ? 'sticky start-0 z-30' : ''
                          }`}
                        >
                          <div
                            className={`flex items-center gap-1 ${
                              isNumeric || colSpec?.align === 'end'
                                ? 'justify-end'
                                : colSpec?.align === 'center' || header.column.id === '__actions' || header.column.id === '__select'
                                  ? 'justify-center'
                                  : 'justify-between'
                            }`}
                          >
                            {header.column.getCanSort() ? (
                              <button
                                type="button"
                                onClick={header.column.getToggleSortingHandler()}
                                className="inline-flex cursor-pointer items-center gap-1 hover:text-text-heading"
                              >
                                <span className="truncate">
                                  {flexRender(header.column.columnDef.header, header.getContext())}
                                </span>
                                {sorted === 'asc' ? (
                                  <ArrowUp className="size-3 shrink-0 text-brand-600" />
                                ) : sorted === 'desc' ? (
                                  <ArrowDown className="size-3 shrink-0 text-brand-600" />
                                ) : (
                                  <ArrowUpDown className="size-3 shrink-0 opacity-40" />
                                )}
                              </button>
                            ) : (
                              <span className="truncate">
                                {flexRender(header.column.columnDef.header, header.getContext())}
                              </span>
                            )}

                            {header.column.getCanFilter() && (
                              <div className="relative" data-col-filter="true">
                                <button
                                  type="button"
                                  aria-label={t('grid.filterColumn')}
                                  onClick={() =>
                                    setOpenFilterColId(prev =>
                                      prev === header.column.id ? null : header.column.id
                                    )
                                  }
                                  className={`flex size-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-surface-card ${
                                    filterVal ? 'text-brand-600' : 'text-text-subtle hover:text-text-heading'
                                  }`}
                                >
                                  <Filter className="size-3" />
                                </button>
                                {openFilterColId === header.column.id && (
                                  <div className="absolute top-full end-0 z-50 mt-1 w-48 rounded-md border border-border-default bg-surface-card p-2 shadow-lg">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={filterVal || ''}
                                      onChange={e => header.column.setFilterValue(e.target.value)}
                                      placeholder={t('grid.filterColumn')}
                                      className="h-7 w-full rounded border border-border-input bg-surface-card px-2 text-xs text-text-heading focus:border-brand-600 focus:outline-none"
                                    />
                                    {filterVal && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          header.column.setFilterValue('');
                                          setOpenFilterColId(null);
                                        }}
                                        className="mt-1.5 text-[11px] font-medium text-brand-600 hover:underline cursor-pointer"
                                      >
                                        {t('grid.clearFilter')}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {header.column.getCanResize() && (
                            <div
                              onMouseDown={header.getResizeHandler()}
                              onTouchStart={header.getResizeHandler()}
                              className={`absolute inset-y-0 end-0 w-1 cursor-col-resize select-none touch-none hover:bg-brand-600/40 ${
                                header.column.getIsResizing() ? 'bg-brand-600' : ''
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>

              <tbody>
                {paddingTop > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={visibleColumns.length}
                      ref={el => setSpacerHeight(el, paddingTop)}
                    />
                  </tr>
                )}

                {displayedRows.map(({ row, rowIndex }) => {
                  const isEven = rowIndex % 2 === 1;
                  return (
                    <tr
                      key={row.id}
                      role="row"
                      aria-rowindex={rowIndex + 2}
                      onClick={() => onRowClick?.(row.original)}
                      className={`h-[var(--density-row-height)] transition-colors hover:bg-surface-band/60 ${
                        zebra && isEven ? 'bg-surface-page/70' : 'bg-surface-card'
                      } ${onRowClick ? 'cursor-pointer' : ''}`}
                    >
                      {row.getVisibleCells().map((cell, colIdx) => {
                        const colSpec = colMetaMap.get(cell.column.id);
                        const isNumeric = Boolean(colSpec?.numeric);
                        const alignClass = isNumeric || colSpec?.align === 'end'
                          ? 'text-end'
                          : colSpec?.align === 'center' || cell.column.id === '__actions' || cell.column.id === '__select'
                            ? 'text-center'
                            : 'text-start';
                        const isSticky =
                          Boolean(colSpec?.stickyStart) ||
                          (colIdx === 0 && cell.column.id !== '__select');
                        const isFocused =
                          focusedCell?.row === rowIndex && focusedCell?.col === colIdx;

                        return (
                          <td
                            key={cell.id}
                            role="gridcell"
                            aria-colindex={colIdx + 1}
                            tabIndex={
                              cell.column.id === '__select' || cell.column.id === '__actions'
                                ? -1
                                : 0
                            }
                            data-grid-cell={`${rowIndex}:${colIdx}`}
                            onFocus={() => setFocusedCell({ row: rowIndex, col: colIdx })}
                            onDoubleClick={() => {
                              if (colSpec?.onInlineEdit) {
                                colSpec.onInlineEdit(row.original);
                              }
                            }}
                            className={`h-[var(--density-row-height)] whitespace-nowrap border-b border-e border-border-default px-2.5 align-middle last:border-e-0 ${alignClass} ${
                              isNumeric ? 'tabular-nums' : ''
                            } ${
                              isSticky ? 'sticky start-0 z-10 bg-inherit' : ''
                            } ${
                              isFocused ? 'ring-2 ring-inset ring-brand-600/60 outline-none' : ''
                            }`}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {paddingBottom > 0 && (
                  <tr aria-hidden="true">
                    <td
                      colSpan={visibleColumns.length}
                      ref={el => setSpacerHeight(el, paddingBottom)}
                    />
                  </tr>
                )}
              </tbody>

              {hasFooter && (
                <tfoot className="sticky bottom-0 z-20 border-t border-border-input bg-surface-muted text-xs font-semibold text-text-heading">
                  <tr>
                    {visibleColumns.map((col, colIdx) => {
                      const colSpec = colMetaMap.get(col.id);
                      const isNumeric = Boolean(colSpec?.numeric);
                      const isSticky =
                        Boolean(colSpec?.stickyStart) || (colIdx === 0 && col.id !== '__select');
                      return (
                        <td
                          key={col.id}
                          className={`h-[var(--density-row-height)] whitespace-nowrap border-e border-border-default bg-surface-muted px-2.5 last:border-e-0 ${
                            isNumeric || colSpec?.align === 'end' ? 'text-end tabular-nums' : 'text-start'
                          } ${isSticky ? 'sticky start-0 z-30' : ''}`}
                        >
                          {renderFooterCell(col.id)}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {footerExtra && (
            <div className="border-t border-border-default bg-surface-card px-3 py-2">
              {footerExtra}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
