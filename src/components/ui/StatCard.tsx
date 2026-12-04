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
 * KPI Metric Card aligned with Sales Activity cards in reference 06:
 * clean white surface, hairline border, colored tabular figure, unit, icon, and label.
 */
export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  unit,
  hint,
  action,
  tone = 'default',
  icon,
  iconBg = 'bg-info-bg text-info border border-info/15',
  align = 'start',
  labelClassName = '',
  className = '',
}) => {
  if (align === 'center') {
    return (
      <div
        className={`flex min-h-[132px] flex-col items-center justify-center gap-1 rounded-lg border border-border-default bg-surface-card p-4 text-center shadow-xs ${className}`}
      >
        <div className={`text-3xl font-bold tabular-nums ltr-isolate ${toneText[tone]}`}>{value}</div>
        {unit && <div className="text-xs font-medium text-text-muted">{unit}</div>}
        <div className={`mt-2 flex items-center justify-center gap-1.5 text-text-muted ${labelClassName}`} title={label}>
          {icon && <span className="inline-flex size-3.5 items-center justify-center">{icon}</span>}
          <span className="text-[11px] font-semibold">{label}</span>
        </div>
        {hint && <div className="mt-1 text-xs text-text-muted">{hint}</div>}
      </div>
    );
  }

  return (
  <div
    className={`flex flex-col justify-between p-4 rounded-lg bg-surface-card border border-border-default shadow-xs min-h-[120px] transition-colors duration-150 hover:border-border-strong text-start ${className}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className={`text-xs font-semibold text-text-muted truncate ${labelClassName}`} title={label}>
        {label}
      </span>
      {icon && (
        <div className={`flex size-8 shrink-0 items-center justify-center rounded-md ${iconBg}`}>
          {icon}
        </div>
      )}
    </div>

    <div className="my-2 flex items-baseline gap-1.5 tabular-nums whitespace-nowrap">
      <span className={`text-2xl font-bold ltr-isolate ${toneText[tone]}`}>
        {value}
      </span>
      {unit && (
        <span className="text-xs font-medium text-text-muted whitespace-nowrap">{unit}</span>
      )}
    </div>

    {(hint || action) && (
      <div className="flex items-center justify-between gap-2 min-h-[18px]">
        {hint ? (
          <div className="text-xs text-text-muted truncate" title={typeof hint === 'string' ? hint : undefined}>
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
