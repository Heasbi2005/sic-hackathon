import React from 'react';
import { ArrowDownLeft, ArrowUpRight, Info, Minus } from 'lucide-react';
import { Badge, Tooltip } from '../ui';

export interface KpiCardProps {
  label: string;
  value: string;
  unit?: string;
  basisLabel: string;
  formulaTooltip: string;
  deltaPct?: number | null;
  deltaPts?: number | null;
  deltaUnit?: string;
  comparisonLabel?: string;
  invertDeltaTone?: boolean;
  tone?: 'default' | 'success' | 'danger' | 'warning' | 'info';
  coverageBadge?: string;
  coverageVariant?: 'warning' | 'danger' | 'info' | 'neutral';
  subtext?: string;
  onClick?: () => void;
}

const VALUE_TONE_CLASS: Record<NonNullable<KpiCardProps['tone']>, string> = {
  default: 'text-text-heading',
  success: 'text-success-text',
  danger: 'text-danger-text',
  warning: 'text-warning-text',
  info: 'text-info-text',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  unit,
  basisLabel,
  formulaTooltip,
  deltaPct,
  deltaPts,
  deltaUnit = '%',
  comparisonLabel,
  invertDeltaTone = false,
  tone = 'default',
  coverageBadge,
  coverageVariant = 'warning',
  subtext,
  onClick,
}) => {
  const deltaValue = deltaPts !== undefined ? deltaPts : deltaPct;
  const hasDelta = typeof deltaValue === 'number' && Number.isFinite(deltaValue);
  const isPositive = hasDelta && deltaValue > 0;
  const isNegative = hasDelta && deltaValue < 0;
  const isGood = invertDeltaTone ? isNegative : isPositive;
  const isBad = invertDeltaTone ? isPositive : isNegative;

  const deltaToneClass = isGood
    ? 'text-success-text bg-success-bg'
    : isBad
      ? 'text-danger-text bg-danger-bg'
      : 'text-text-muted bg-surface-muted';

  const content = (
    <div className="flex h-full min-h-36 flex-col justify-between gap-2.5 rounded-lg border-2 border-border-dash-section bg-surface-card p-4 text-start shadow-xs transition-colors duration-150 hover:border-border-dash-hover">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-text-body" title={label}>
              {label}
            </span>
            <Tooltip content={<span className="max-w-xs whitespace-normal block">{formulaTooltip}</span>}>
              <span
                tabIndex={0}
                role="note"
                aria-label={formulaTooltip}
                onClick={e => e.stopPropagation()}
                className="inline-flex shrink-0 cursor-help items-center justify-center rounded-full p-0.5 text-text-muted hover:text-text-heading"
              >
                <Info aria-hidden="true" className="size-3.5" />
              </span>
            </Tooltip>
          </div>
          <span className="mt-0.5 inline-block text-xs text-text-muted">{basisLabel}</span>
        </div>

        {coverageBadge && (
          <Badge variant={coverageVariant} className="shrink-0">
            {coverageBadge}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums">
        <span className={`text-2xl font-bold leading-tight ltr-isolate ${VALUE_TONE_CLASS[tone]}`}>
          {value}
        </span>
        {unit && (
          <span className="text-xs font-medium text-text-muted whitespace-nowrap">{unit}</span>
        )}
      </div>

      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs">
        {hasDelta ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums ltr-isolate ${deltaToneClass}`}
            >
              {isPositive ? (
                <ArrowUpRight aria-hidden="true" className="size-3" />
              ) : isNegative ? (
                <ArrowDownLeft aria-hidden="true" className="size-3" />
              ) : (
                <Minus aria-hidden="true" className="size-3" />
              )}
              {isPositive ? '+' : ''}
              {deltaValue}
              {deltaUnit === '%' ? '%' : ` ${deltaUnit}`}
            </span>
            {comparisonLabel && (
              <span className="truncate text-text-muted">{comparisonLabel}</span>
            )}
          </span>
        ) : subtext ? (
          <span className="truncate text-text-muted" title={subtext}>
            {subtext}
          </span>
        ) : (
          <span className="text-text-subtle">—</span>
        )}
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="block h-full w-full cursor-pointer rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        {content}
      </button>
    );
  }

  return content;
};
