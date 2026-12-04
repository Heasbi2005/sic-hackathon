import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
}) => {
  const { t } = useLocale();
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-border-default bg-surface-card text-xs text-text-muted">
      <div className="flex items-center gap-2 order-2 sm:order-1">
        <span>{t('pagination.perPage')}</span>
        {onPageSizeChange ? (
          <select
            value={pageSize}
            onChange={e => onPageSizeChange(Number(e.target.value))}
            aria-label={t('pagination.perPage')}
            className="bg-surface-muted border border-border-input rounded-md px-2.5 py-1 text-xs font-semibold text-text-heading focus:outline-none focus:border-brand-600 cursor-pointer"
          >
            {pageSizeOptions.map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <span className="font-semibold text-text-heading">{pageSize}</span>
        )}
      </div>

      <div className="font-medium order-1 sm:order-2">
        {t('pagination.showing')}{' '}
        <span className="font-semibold text-text-heading tabular-nums ltr-isolate">
          {startItem}-{endItem}
        </span>{' '}
        {t('pagination.of')}{' '}
        <span className="font-semibold text-text-heading tabular-nums ltr-isolate">
          {totalItems}
        </span>{' '}
        {t('pagination.items')}
      </div>

      <div className="flex items-center gap-1 order-3">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          className="p-1.5 rounded-md border border-border-input hover:bg-surface-muted text-text-heading disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          aria-label={t('pagination.prev')}
        >
          <ChevronLeft className="size-4 rtl-flip" aria-hidden="true" />
        </button>

        {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
          let pageNum = i + 1;
          if (totalPages > 5 && currentPage > 3) {
            pageNum = currentPage - 2 + i;
            if (pageNum > totalPages) pageNum = totalPages - 4 + i;
          }
          if (pageNum <= 0) return null;
          const isActive = pageNum === currentPage;
          return (
            <button
              key={pageNum}
              type="button"
              onClick={() => onPageChange(pageNum)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-w-8 h-8 px-2 rounded-md text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                isActive
                  ? 'bg-brand-600 text-text-on-brand shadow-xs'
                  : 'border border-border-input hover:bg-surface-muted text-text-heading'
              }`}
            >
              {pageNum}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          className="p-1.5 rounded-md border border-border-input hover:bg-surface-muted text-text-heading disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          aria-label={t('pagination.next')}
        >
          <ChevronRight className="size-4 rtl-flip" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
