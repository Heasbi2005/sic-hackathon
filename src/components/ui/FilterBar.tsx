import React from 'react';

interface FilterBarProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * One compact toolbar for every list page. Fields wrap on smaller screens:
 * 1 column (mobile) → 2 (tablet) → 12-col grid (desktop, see FilterField `span`).
 */
export const FilterBar: React.FC<FilterBarProps> = ({ children, className = '' }) => (
  <div
    role="search"
    className={`grid grid-cols-1 gap-3 rounded-xl border border-[#DDE3F0] bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-12 ${className}`}
  >
    {children}
  </div>
);

const spanClass: Record<number, string> = {
  2: 'lg:col-span-2',
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  5: 'lg:col-span-5',
  6: 'lg:col-span-6',
};

interface FilterFieldProps {
  label: string;
  /** Desktop column span out of 12. */
  span?: 2 | 3 | 4 | 5 | 6;
  /** Associates the label with a control (use the control's id). */
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}

export const FilterField: React.FC<FilterFieldProps> = ({
  label,
  span = 3,
  htmlFor,
  children,
  className = '',
}) => (
  <div className={`flex min-w-0 flex-col gap-1.5 ${spanClass[span]} ${className}`}>
    <label htmlFor={htmlFor} className="text-xs font-medium text-[#69738D]">
      {label}
    </label>
    {children}
  </div>
);
