import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  icon?: React.ReactNode;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, hint, error, icon, children, className = '', id, ...props }, ref) => {
    const generatedId = useId();
    const selectId = id || generatedId;
    const errorId = error ? `${selectId}-error` : undefined;
    const hintId = hint ? `${selectId}-hint` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    const selectEl = (
      <div className="relative w-full">
        {icon && (
          <div className="absolute inset-y-0 start-3 flex items-center text-text-muted pointer-events-none">
            {icon}
          </div>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`w-full min-h-11 appearance-none bg-surface-card border rounded-md text-base font-medium text-text-heading text-start transition-colors duration-150 focus:outline-none focus:ring-2 disabled:bg-surface-muted disabled:text-text-subtle disabled:cursor-not-allowed py-2 pe-10 cursor-pointer ${
            error
              ? 'border-danger focus:border-danger focus:ring-danger/15'
              : 'border-border-input hover:border-border-strong focus:border-brand-600 focus:ring-brand-600/15'
          } ${icon ? 'ps-10' : 'ps-3'} ${className}`}
          {...props}
        >
          {children}
        </select>
        <div className="absolute inset-y-0 end-3 flex items-center text-text-muted pointer-events-none">
          <ChevronDown className="size-4 stroke-[2]" aria-hidden="true" />
        </div>
      </div>
    );

    if (!label && !hint && !error) return selectEl;

    return (
      <div className="flex flex-col gap-1.5 w-full text-start">
        {label && (
          <label htmlFor={selectId} className="text-sm font-semibold text-text-body">
            {label}
          </label>
        )}
        {selectEl}
        {error && (
          <p id={errorId} className="text-xs font-medium text-danger-text">
            {error}
          </p>
        )}
        {!error && hint && (
          <p id={hintId} className="text-xs text-text-muted">
            {hint}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
