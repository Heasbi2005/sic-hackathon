import React from 'react';

type StatTone = 'default' | 'success' | 'warning' | 'error' | 'brand';

const toneText: Record<StatTone, string> = {
  default: 'text-slate-900',
  brand: 'text-indigo-600',
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  error: 'text-rose-700',
};

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  /** Unit rendered next to the value (e.g. "ج", "قطعة"). Smaller and muted. */
  unit?: string;
  /** Short supporting line under the value. */
  hint?: React.ReactNode;
  /** Quick action button or badge at the bottom row */
  action?: React.ReactNode;
  /** Colour is reserved for real status — leave as "default" otherwise. */
  tone?: StatTone;
  /** Optional Lucide icon. */
  icon?: React.ReactNode;
  /** Background & text color classes for the icon container. */
  iconBg?: string;
  className?: string;
}

/**
 * Metric Card matching UI/UX Specifications:
 * Fixed min-h-[130px], p-5, flex flex-col justify-between, rounded-2xl, border border-slate-200/80, shadow-xs.
 * Top row: label + icon
 * Middle row: big tabular number
 * Bottom row: hint / action
 */
export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  unit,
  hint,
  action,
  tone = 'default',
  icon,
  iconBg = 'bg-indigo-50 text-indigo-600 border border-indigo-100',
  className = '',
}) => (
  <div
    className={`flex flex-col justify-between p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs min-h-[130px] transition-all duration-200 hover:border-slate-300 ${className}`}
  >
    {/* Top Row: Label + Circular Icon */}
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-semibold text-slate-500 truncate" title={label}>
        {label}
      </span>
      {icon && (
        <div className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
          {icon}
        </div>
      )}
    </div>

    {/* Middle Row: Large Tabular Amount */}
    <div className="my-1.5 flex items-baseline gap-1.5 tabular-nums whitespace-nowrap">
      <span className={`text-2xl font-extrabold tracking-tight ${toneText[tone]}`}>
        {value}
      </span>
      {unit && (
        <span className="text-xs font-bold text-slate-500 whitespace-nowrap">{unit}</span>
      )}
    </div>

    {/* Bottom Row: Hint / Action */}
    <div className="flex items-center justify-between gap-2 min-h-[18px]">
      {hint ? (
        <div className="text-[11px] text-slate-500 truncate" title={typeof hint === 'string' ? hint : undefined}>
          {hint}
        </div>
      ) : (
        <div />
      )}
      {action && <div className="shrink-0">{action}</div>}
    </div>
  </div>
);
