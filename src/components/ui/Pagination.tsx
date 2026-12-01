import React from 'react';
import { ChevronRight, ChevronLeft } from 'lucide-react';

interface PaginationProps {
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
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-[#DDE3F0] bg-white text-xs text-[#69738D]">
      {/* Right in RTL: Items per page selector */}
      <div className="flex items-center gap-2 order-2 sm:order-1">
        <span>عدد العناصر في الصفحة:</span>
        {onPageSizeChange ? (
          <select
            value={pageSize}
            onChange={e => onPageSizeChange(Number(e.target.value))}
            className="bg-[#F5F6FA] border border-[#DDE3F0] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#151D3B] focus:outline-none focus:border-[#5148D8] cursor-pointer"
          >
            {pageSizeOptions.map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <span className="font-semibold text-[#151D3B]">{pageSize}</span>
        )}
      </div>

      {/* Center: Record range count */}
      <div className="font-medium order-1 sm:order-2">
        عرض <span className="font-semibold text-[#151D3B] tabular-nums">{startItem}-{endItem}</span> من{' '}
        <span className="font-semibold text-[#151D3B] tabular-nums">{totalItems}</span> عنصر
      </div>

      {/* Left in RTL: Navigation buttons (< [1] >) */}
      <div className="flex items-center gap-1 order-3">
        {/* Next page in RTL is chevron right (towards older or next) */}
        <button
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          className="p-1.5 rounded-lg border border-[#DDE3F0] hover:bg-[#F5F6FA] text-[#151D3B] disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
          aria-label="الصفحة السابقة"
        >
          <ChevronRight className="w-4 h-4" />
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
              onClick={() => onPageChange(pageNum)}
              className={`min-w-8 h-8 px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                isActive
                  ? 'bg-[#5148D8] text-white shadow-xs'
                  : 'border border-[#DDE3F0] hover:bg-[#F5F6FA] text-[#151D3B]'
              }`}
            >
              {pageNum}
            </button>
          );
        })}

        <button
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          className="p-1.5 rounded-lg border border-[#DDE3F0] hover:bg-[#F5F6FA] text-[#151D3B] disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
          aria-label="الصفحة التالية"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
