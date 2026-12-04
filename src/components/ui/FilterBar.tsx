import React from 'react';

interface FilterBarProps {
  children: React.ReactNode;
  className?: string;
}

export const FilterBar: React.FC<FilterBarProps> = ({ children, className = '' }) => (
  <div
    role="search"
    className={`grid grid-cols-1 gap-3 rounded-lg border border-border-default bg-surface-card p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-12 ${className}`}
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
  span?: 2 | 3 | 4 | 5 | 6;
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
  <div className={`flex min-w-0 flex-col gap-1.5 text-start ${spanClass[span]} ${className}`}>
    <label htmlFor={htmlFor} className="text-xs font-medium text-text-muted">
      {label}
    </label>
    {children}
  </div>
);
