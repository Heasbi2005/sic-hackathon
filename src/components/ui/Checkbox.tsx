import React, { useId } from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  description?: string;
  error?: string;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, description, error, className = '', id, checked, disabled, ...props }, ref) => {
    const generatedId = useId();
    const checkboxId = id || generatedId;

    return (
      <label
        htmlFor={checkboxId}
        className={`inline-flex items-start gap-2.5 text-start select-none ${
          disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
        } ${className}`}
      >
        <span className="relative inline-flex items-center justify-center shrink-0 mt-0.5">
          <input
            ref={ref}
            id={checkboxId}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            className="peer sr-only"
            {...props}
          />
          <span
            aria-hidden="true"
            className={`size-4.5 rounded-sm border flex items-center justify-center transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-brand-600 peer-focus-visible:outline-offset-2 peer-checked:[&>svg]:opacity-100 ${
              error
                ? 'border-danger bg-surface-card peer-checked:bg-danger peer-checked:border-danger'
                : 'border-border-strong bg-surface-card peer-checked:bg-brand-600 peer-checked:border-brand-600'
            }`}
          >
            <Check className="size-3 text-text-on-brand opacity-0 transition-opacity stroke-[3]" />
          </span>
        </span>
        {(label || description || error) && (
          <span className="flex flex-col gap-0.5">
            {label && <span className="text-sm font-medium text-text-heading">{label}</span>}
            {description && <span className="text-xs text-text-muted">{description}</span>}
            {error && <span className="text-xs font-medium text-danger-text">{error}</span>}
          </span>
        )}
      </label>
    );
  }
);

Checkbox.displayName = 'Checkbox';
