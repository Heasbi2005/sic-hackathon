import React from 'react';
import { useLocale } from '../../context/LocaleContext';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  tone?: 'brand' | 'info' | 'indigo' | 'emerald' | 'rose' | 'amber';
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const toneActiveStyles: Record<
  'brand' | 'info' | 'indigo' | 'emerald' | 'rose' | 'amber',
  string
> = {
  brand: 'bg-brand-50 border-2 border-brand-600 text-brand-700 font-bold shadow-xs',
  info: 'bg-info-bg border-2 border-info text-info-text font-bold shadow-xs',
  indigo: 'bg-brand-50 border-2 border-brand-600 text-brand-700 font-bold shadow-xs',
  emerald: 'bg-success-bg border-2 border-success text-success-text font-bold shadow-xs',
  rose: 'bg-danger-bg border-2 border-danger text-danger-text font-bold shadow-xs',
  amber: 'bg-warning-bg border-2 border-warning text-warning-text font-bold shadow-xs',
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  size = 'md',
}: SegmentedControlProps<T>) {
  const { isRtl } = useLocale();

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    const prevKey = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const nextKey = isRtl ? 'ArrowLeft' : 'ArrowRight';
    let next = index;
    if (e.key === nextKey) next = (index + 1) % options.length;
    else if (e.key === prevKey) next = (index - 1 + options.length) % options.length;
    else return;
    e.preventDefault();
    onChange(options[next].value);
  };

  const heightClass =
    size === 'sm' ? 'h-9 text-xs' : size === 'lg' ? 'h-12 text-base' : 'h-10 text-xs sm:text-sm';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`grid grid-flow-col auto-cols-fr gap-1.5 rounded-lg bg-surface-muted p-1 border border-border-default ${className}`}
    >
      {options.map((opt, i) => {
        const active = opt.value === value;
        const tone = opt.tone || 'brand';

        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={e => handleKeyDown(e, i)}
            className={`flex items-center justify-center gap-2 rounded-md transition-all duration-150 cursor-pointer select-none px-3 ${heightClass} ${
              active
                ? toneActiveStyles[tone]
                : 'bg-surface-card border border-border-default text-text-body hover:bg-surface-cream/50 font-medium'
            }`}
          >
            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
