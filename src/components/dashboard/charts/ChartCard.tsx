import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Badge } from '../../ui';

export type ChartTokenColor =
  | 'navy'
  | 'info'
  | 'success'
  | 'danger'
  | 'warning'
  | 'muted'
  | 'brand';

export const CHART_SVG_FILL: Record<ChartTokenColor, string> = {
  navy: 'var(--color-navy)',
  info: 'var(--color-info)',
  success: 'var(--color-success)',
  danger: 'var(--color-danger)',
  warning: 'var(--color-warning)',
  muted: 'var(--color-border-strong)',
  brand: 'var(--color-brand-600)',
};

export const CHART_SWATCH_CLASS: Record<ChartTokenColor, string> = {
  navy: 'bg-navy',
  info: 'bg-info',
  success: 'bg-success',
  danger: 'bg-danger',
  warning: 'bg-warning',
  muted: 'bg-border-strong',
  brand: 'bg-brand-600',
};

export interface ChartLegendItem {
  key: string;
  label: string;
  color: ChartTokenColor;
}

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeVariant?: 'neutral' | 'info' | 'warning' | 'danger' | 'success';
  legend?: ChartLegendItem[];
  actionLabel?: string;
  onAction?: () => void;
  empty?: boolean;
  emptyMessage?: string;
  sectionId?: string;
  children: React.ReactNode;
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  badge,
  badgeVariant = 'neutral',
  legend,
  actionLabel,
  onAction,
  empty = false,
  emptyMessage,
  sectionId,
  children,
}) => {
  return (
    <section
      data-ai-section={sectionId}
      data-ai-title={title}
      className="flex h-full flex-col rounded-lg border-2 border-border-dash-section bg-surface-card p-5 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2 border-b-2 border-border-dash-divider pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-text-heading">{title}</h3>
            {badge && <Badge variant={badgeVariant}>{badge}</Badge>}
          </div>
          {subtitle && (
            <p className="mt-0.5 text-xs leading-relaxed text-text-muted">{subtitle}</p>
          )}
        </div>

        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-text-body transition-colors duration-150 hover:bg-surface-muted hover:text-text-heading"
          >
            <span>{actionLabel}</span>
            <ArrowUpRight aria-hidden="true" className="size-3.5 rtl-flip" />
          </button>
        )}
      </div>

      {legend && legend.length > 0 && !empty && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-text-muted">
          {legend.map(item => (
            <span key={item.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-xs ${CHART_SWATCH_CLASS[item.color]}`} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
      )}

      {empty ? (
        <div className="flex min-h-56 flex-1 items-center justify-center rounded-md border-2 border-dashed border-border-dash-inner bg-surface-page/60 px-4 py-8 text-center text-sm text-text-muted">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex min-h-56 flex-1 flex-col justify-end">{children}</div>
      )}
    </section>
  );
};
