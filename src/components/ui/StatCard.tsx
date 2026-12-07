import React from 'react';

export type StatTone = 'default' | 'info' | 'success' | 'warning' | 'danger' | 'error' | 'brand';

const toneText: Record<StatTone, string> = {
  default: 'text-text-heading',
  info: 'text-info',
  brand: 'text-brand-600',
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger',
  error: 'text-danger',
};

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  tone?: StatTone;
  icon?: React.ReactNode;
  iconBg?: string;
  align?: 'start' | 'center';
  labelClassName?: string;
  className?: string;
}

/**
 * Calm KPI Card: one label, one big number (30-36px), one small change indicator.
 */
export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  unit,
  hint,
  action,
  tone = 'default',
  align = 'start',
  labelClassName = '',
  className = '',
}) => {
  if (align === 'center') {
    return (
      <div
        className={`flex min-h-32 flex-col items-center justify-center gap-2 rounded-lg border border-border-default bg-surface-card p-6 text-center ${className}`}
      >
        <div className={`text-[32px] font-semibold leading-tight tabular-nums ltr-isolate ${toneText[tone]}`}>
          {value}
        </div>
        {unit && <div className="text-sm font-medium text-text-muted">{unit}</div>}
        <div className={`text-[15px] font-medium text-text-muted ${labelClassName}`} title={label}>
          {label}
        </div>
        {hint && <div className="text-xs font-medium text-text-muted">{hint}</div>}
      </div>
    );
  }

  return (
    <div
      className={`flex min-h-32 flex-col justify-between gap-2 rounded-lg border border-border-default bg-surface-card p-6 text-start transition-colors duration-150 hover:border-border-strong ${className}`}
    >
      <span className={`truncate text-[15px] font-medium text-text-muted ${labelClassName}`} title={label}>
        {label}
      </span>

      <div className="flex items-baseline gap-2 tabular-nums whitespace-nowrap">
        <span className={`text-[32px] font-semibold leading-tight ltr-isolate ${toneText[tone]}`}>
          {value}
        </span>
        {unit && (
          <span className="text-sm font-medium text-text-muted whitespace-nowrap">{unit}</span>
        )}
      </div>

      {(hint || action) && (
        <div className="flex items-center justify-between gap-2">
          {hint ? (
            <div className="truncate text-xs font-medium text-text-muted" title={typeof hint === 'string' ? hint : undefined}>
              {hint}
            </div>
          ) : (
            <div />
          )}
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
    </div>
  );
};
