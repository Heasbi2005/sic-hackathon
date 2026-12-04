import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, RotateCw, Search } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Pagination } from '../ui/Pagination';
import { Skeleton } from '../ui/Spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/Table';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'start' | 'end' | 'center';
  numeric?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  mobileLabel?: string;
  hideOnMobile?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: Array<DataTableColumn<T>>;
  getRowId: (row: T, index: number) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  filterSlot?: React.ReactNode;
  pageSize?: number;
  stickyHeader?: boolean;
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => React.ReactNode;
  selectable?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onToggleSelectAll?: (ids: string[]) => void;
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  loading = false,
  error = null,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  searchable = false,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  filterSlot,
  pageSize = 25,
  stickyHeader = false,
  onRowClick,
  rowActions,
  selectable = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
}: DataTableProps<T>) {
  const { locale } = useLocale();
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find(c => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), locale);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rows, sortKey, sortDir, columns, locale]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedRows, safePage, pageSize]
  );

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const alignClass = (col: DataTableColumn<T>) => {
    if (col.numeric || col.align === 'end') return 'text-end';
    if (col.align === 'center') return 'text-center';
    return 'text-start';
  };

  const allPageIds = pageRows.map((r, i) => getRowId(r, (safePage - 1) * pageSize + i));
  const allSelected = Boolean(selectable && allPageIds.length > 0 && allPageIds.every(id => selectedIds?.has(id)));

  return (
    <div className="space-y-3">
      {(searchable || filterSlot) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border-default bg-surface-card p-3">
          {searchable && (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3 size-4 text-text-muted" />
              <input
                type="search"
                value={searchValue ?? ''}
                onChange={e => {
                  onSearchChange?.(e.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder || (locale === 'ar' ? 'بحث...' : 'Search...')}
                className="w-full rounded-md border border-border-input bg-surface-card py-1.5 ps-9 pe-3 text-sm text-text-body placeholder:text-text-subtle focus:border-border-brand focus:outline-none"
              />
            </div>
          )}
          {filterSlot && <div className="flex flex-wrap items-center gap-2">{filterSlot}</div>}
        </div>
      )}

      {loading ? (
        <div className="space-y-2 rounded-lg border border-border-default bg-surface-card p-4" role="status">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-bg p-6 text-center">
          <p className="text-sm font-medium text-danger-text">{error}</p>
          {onRetry && (
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              icon={<RotateCw className="size-3.5" />}
              onClick={onRetry}
            >
              {locale === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            </Button>
          )}
        </div>
      ) : sortedRows.length === 0 ? (
        <EmptyState
          title={emptyTitle || (locale === 'ar' ? 'لا توجد بيانات' : 'No records found')}
          description={emptyDescription}
          action={emptyAction}
        />
      ) : (
        <>
          {/* Desktop / Tablet table */}
          <TableContainer className="hidden md:block">
            <Table>
              <TableHeader className={stickyHeader ? 'sticky top-0 z-10' : ''}>
                <TableRow className="hover:bg-transparent">
                  {selectable && (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={() => onToggleSelectAll?.(allPageIds)}
                        aria-label={locale === 'ar' ? 'تحديد الكل' : 'Select all'}
                      />
                    </TableHead>
                  )}
                  {columns.map(col => (
                    <TableHead key={col.key} className={`${alignClass(col)} ${col.className || ''}`}>
                      {col.sortable && col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          className="inline-flex items-center gap-1 font-semibold hover:text-text-heading"
                        >
                          <span>{col.header}</span>
                          {sortKey === col.key ? (
                            sortDir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />
                          ) : (
                            <ArrowUpDown className="size-3 opacity-50" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </TableHead>
                  ))}
                  {rowActions && (
                    <TableHead className="text-end">
                      {locale === 'ar' ? 'إجراءات' : 'Actions'}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((row, idx) => {
                  const id = getRowId(row, (safePage - 1) * pageSize + idx);
                  return (
                    <TableRow
                      key={id}
                      className={onRowClick ? 'cursor-pointer' : ''}
                      onClick={() => onRowClick?.(row)}
                    >
                      {selectable && (
                        <TableCell onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds?.has(id) ?? false}
                            onChange={() => onToggleSelect?.(id)}
                            aria-label={locale === 'ar' ? 'تحديد الصف' : 'Select row'}
                          />
                        </TableCell>
                      )}
                      {columns.map(col => (
                        <TableCell
                          key={col.key}
                          className={`${alignClass(col)} ${col.numeric ? 'tabular-nums' : ''} ${col.className || ''}`}
                        >
                          {col.render(row)}
                        </TableCell>
                      ))}
                      {rowActions && (
                        <TableCell className="text-end" onClick={e => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-1">{rowActions(row)}</div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Mobile card layout (< 768px) */}
          <div className="grid grid-cols-1 gap-2.5 md:hidden">
            {pageRows.map((row, idx) => {
              const id = getRowId(row, (safePage - 1) * pageSize + idx);
              return (
                <div
                  key={id}
                  onClick={() => onRowClick?.(row)}
                  className={`rounded-lg border border-border-default bg-surface-card p-3.5 shadow-xs space-y-2 ${
                    onRowClick ? 'cursor-pointer active:bg-surface-muted' : ''
                  }`}
                >
                  {columns
                    .filter(col => !col.hideOnMobile)
                    .map(col => (
                      <div key={col.key} className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-text-muted font-medium shrink-0">
                          {col.mobileLabel || col.header}
                        </span>
                        <div className={`text-text-heading font-medium ${col.numeric ? 'tabular-nums' : ''}`}>
                          {col.render(row)}
                        </div>
                      </div>
                    ))}
                  {rowActions && (
                    <div
                      className="flex items-center justify-end gap-1.5 border-t border-border-default pt-2"
                      onClick={e => e.stopPropagation()}
                    >
                      {rowActions(row)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={sortedRows.length}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </div>
  );
}
