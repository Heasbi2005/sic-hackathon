import React, { useMemo } from 'react';
import { useLocale } from '../../context/LocaleContext';
import { salesCopy } from '../../i18n/salesPagesCopy';

export type DiscountInputType = 'percentage' | 'fixed';

export interface DiscountInputProps {
  /** Raw displayed value (number or empty string). */
  value: number | string;
  /** Whether the value is a percentage or a fixed cash amount. */
  type: DiscountInputType;
  /** Emits the raw input string so callers can sanitize as they already do. */
  onChangeValue: (rawValue: string) => void;
  /** Switches between percentage and fixed cash amount. */
  onToggleType: () => void;
  /** md = h-9 (desktop), lg = h-11 (mobile thumb zone), xl = h-12. */
  size?: 'md' | 'lg' | 'xl';
  min?: number;
  max?: number;
  step?: number | 'any';
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Full width for invoice-level fields; line-item fields stay compact by default. */
  fullWidth?: boolean;
  className?: string;
  inputClassName?: string;
  /** Label shown on the toggle when the discount is a cash amount. */
  fixedLabel?: string;
  ariaLabel?: string;
  title?: string;
}

/**
 * Joined input group: a borderless number field plus an addon button that
 * toggles the discount between a percentage and a fixed cash amount.
 */
export const DiscountInput: React.FC<DiscountInputProps> = ({
  value,
  type,
  onChangeValue,
  onToggleType,
  size = 'md',
  min = 0,
  max,
  step = 'any',
  placeholder = '0',
  disabled = false,
  id,
  fullWidth = false,
  className = '',
  inputClassName = '',
  fixedLabel,
  ariaLabel,
  title,
}) => {
  const { locale, dir } = useLocale();
  const c = useMemo(() => salesCopy(locale), [locale]);
  const resolvedFixedLabel = fixedLabel ?? c.currencyShort;
  const resolvedAriaLabel = ariaLabel ?? c.discountValueAria;
  const resolvedTitle = title ?? c.discountToggleTitle;
  const isPercentage = type === 'percentage';
  const heightClass = size === 'lg' ? 'h-11' : size === 'xl' ? 'h-12' : 'h-9';
  const textClass = size === 'md' ? 'text-xs' : 'text-sm';
  const widthClass = fullWidth ? 'w-full' : 'w-24';

  return (
    <div
      dir={dir}
      className={`flex ${widthClass} items-center overflow-hidden rounded-md border border-border-input bg-surface-card transition-colors focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20 ${heightClass} ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => onChangeValue(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={resolvedAriaLabel}
        className={`h-full min-w-0 flex-1 border-0 bg-transparent px-2 text-center font-bold tabular-nums ltr-isolate text-text-heading outline-none placeholder:text-text-subtle ${textClass} ${inputClassName}`}
      />
      <button
        type="button"
        onClick={onToggleType}
        disabled={disabled}
        aria-label={resolvedTitle}
        aria-pressed={!isPercentage}
        title={resolvedTitle}
        className={`h-full shrink-0 cursor-pointer border-0 px-2 font-bold transition-colors duration-200 ${textClass} ${
          isPercentage
            ? 'bg-surface-muted text-text-body hover:bg-border-default'
            : 'bg-brand-50 text-brand-700 hover:bg-brand-50/80'
        } ${disabled ? 'cursor-not-allowed' : ''}`}
      >
        {isPercentage ? '%' : resolvedFixedLabel}
      </button>
    </div>
  );
};
