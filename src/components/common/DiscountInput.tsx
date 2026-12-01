import React from 'react';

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
  fixedLabel = 'ج.م',
  ariaLabel = 'قيمة الخصم',
  title = 'تبديل نوع الخصم بين نسبة مئوية ومبلغ ثابت',
}) => {
  const isPercentage = type === 'percentage';
  const heightClass = size === 'lg' ? 'h-11' : size === 'xl' ? 'h-12' : 'h-9';
  const textClass = size === 'md' ? 'text-xs' : 'text-sm';
  const widthClass = fullWidth ? 'w-full' : 'w-24';

  return (
    <div
      dir="rtl"
      className={`flex ${widthClass} items-center overflow-hidden rounded-lg border border-slate-200 bg-white transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500 ${heightClass} ${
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
        aria-label={ariaLabel}
        className={`h-full min-w-0 flex-1 border-0 bg-transparent px-2 text-center font-bold font-mono tabular-nums text-slate-900 outline-none placeholder:text-slate-400 ${textClass} ${inputClassName}`}
      />
      <button
        type="button"
        onClick={onToggleType}
        disabled={disabled}
        aria-label={title}
        aria-pressed={!isPercentage}
        title={title}
        className={`h-full shrink-0 cursor-pointer border-0 px-2 font-bold transition-colors duration-200 ${textClass} ${
          isPercentage
            ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100'
        } ${disabled ? 'cursor-not-allowed' : ''}`}
      >
        {isPercentage ? '%' : fixedLabel}
      </button>
    </div>
  );
};
