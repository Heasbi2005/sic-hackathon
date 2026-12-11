import React from 'react';
import type { Locale } from '../../../i18n/dictionary';
import { formatDashboardNumber } from '../../../utils/dashboardNumberFormat';
import { CHART_SVG_FILL, type ChartTokenColor } from './ChartCard';

export interface HorizontalBarItem {
  id: string;
  label: string;
  value: number;
  formattedValue?: string;
  secondaryText?: string;
  color?: ChartTokenColor;
  onClick?: () => void;
}

export interface DashboardHorizontalBarChartProps {
  items: HorizontalBarItem[];
  locale: Locale;
  unit?: string;
  decimals?: number;
  defaultColor?: ChartTokenColor;
  ariaLabel: string;
}

export const DashboardHorizontalBarChart: React.FC<DashboardHorizontalBarChartProps> = ({
  items,
  locale,
  unit = '',
  decimals = 0,
  defaultColor = 'navy',
  ariaLabel,
}) => {
  const maxAbs = Math.max(1, ...items.map(item => Math.abs(item.value)));

  return (
    <ul className="divide-y divide-border-dash-divider" aria-label={ariaLabel}>
      {items.map(item => {
        const pct = Math.min(100, Math.max(item.value === 0 ? 0 : 2, (Math.abs(item.value) / maxAbs) * 100));
        const fill = CHART_SVG_FILL[item.value < 0 ? 'danger' : item.color || defaultColor];
        const valueLabel =
          item.formattedValue ??
          `${formatDashboardNumber(item.value, locale, decimals)}${unit ? ` ${unit}` : ''}`;

        const inner = (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium text-text-heading" title={item.label}>
                {item.label}
              </span>
              <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                {item.secondaryText && (
                  <span className="text-xs text-text-muted">{item.secondaryText}</span>
                )}
                <span className="font-semibold text-text-heading ltr-isolate">{valueLabel}</span>
              </span>
            </div>
            <div className="w-full" dir="ltr">
              <svg
                viewBox="0 0 100 8"
                preserveAspectRatio="none"
                className="h-2.5 w-full rounded-full"
                aria-hidden="true"
              >
                <rect x="0" y="0" width="100" height="8" rx="4" fill="var(--color-border-dash-divider)" fillOpacity="0.55" />
                {pct > 0 && <rect x="0" y="0" width={pct} height="8" rx="4" fill={fill} />}
              </svg>
            </div>
          </div>
        );

        return (
          <li key={item.id} className="py-2.5 first:pt-0 last:pb-0">
            {item.onClick ? (
              <button
                type="button"
                onClick={item.onClick}
                className="w-full cursor-pointer rounded-md p-1.5 -m-1.5 text-start transition-colors duration-150 hover:bg-surface-muted/70"
              >
                {inner}
              </button>
            ) : (
              <div className="p-0.5">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
