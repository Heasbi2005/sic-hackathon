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
  className = '',
}) => (
  <div
    className={`flex flex-col justify-between p-4 rounded-lg bg-surface-card border border-border-default shadow-xs min-h-[120px] transition-colors duration-150 hover:border-border-strong text-start ${className}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-semibold text-text-muted truncate" title={label}>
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
