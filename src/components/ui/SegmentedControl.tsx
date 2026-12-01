import React from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  tone?: 'indigo' | 'emerald' | 'rose' | 'amber';
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name for the group (e.g. "نوع الحركة"). */
  ariaLabel: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const toneActiveStyles: Record<'indigo' | 'emerald' | 'rose' | 'amber', string> = {
  emerald: 'bg-emerald-50 border-2 border-emerald-500 text-emerald-800 font-bold shadow-xs',
  rose: 'bg-rose-50 border-2 border-rose-500 text-rose-800 font-bold shadow-xs',
  amber: 'bg-amber-50 border-2 border-amber-500 text-amber-800 font-bold shadow-xs',
  indigo: 'bg-indigo-50 border-2 border-indigo-600 text-indigo-900 font-bold shadow-xs',
};

/**
 * Segmented Toggle Buttons matching UI/UX Specifications:
 * Equal-height buttons inside a unified container (p-1.5 bg-slate-100 rounded-2xl).
 * Active options get high contrast colored borders and tint.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  size = 'md',
}: SegmentedControlProps<T>) {
  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    let next = index;
    if (e.key === 'ArrowLeft') next = (index + 1) % options.length;
    else if (e.key === 'ArrowRight') next = (index - 1 + options.length) % options.length;
    else return;
    e.preventDefault();
    onChange(options[next].value);
  };

  const heightClass = size === 'sm' ? 'h-9 text-xs' : size === 'lg' ? 'h-13 text-base' : 'h-12 text-xs sm:text-sm';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`grid grid-flow-col auto-cols-fr gap-2 rounded-2xl bg-slate-100 p-1.5 ${className}`}
    >
      {options.map((opt, i) => {
        const active = opt.value === value;
        const tone = opt.tone || 'indigo';

        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={e => handleKeyDown(e, i)}
            className={`flex items-center justify-center gap-2 rounded-xl transition-all duration-150 cursor-pointer select-none ${heightClass} ${
              active
                ? toneActiveStyles[tone]
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium'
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
