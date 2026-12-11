import React, { useMemo, useState } from 'react';
import type { Locale } from '../../../i18n/dictionary';
import { formatDashboardNumber } from '../../../utils/dashboardNumberFormat';
import { CHART_SVG_FILL, CHART_SWATCH_CLASS, type ChartTokenColor } from './ChartCard';

export interface BarSeriesDef {
  key: string;
  label: string;
  color: ChartTokenColor;
}

export interface BarDatum {
  id: string;
  label: string;
  tooltipTitle?: string;
  values: Record<string, number | null | undefined>;
}

export interface DashboardBarChartProps {
  data: BarDatum[];
  series: BarSeriesDef[];
  locale: Locale;
  unit?: string;
  decimals?: number;
  mode?: 'grouped' | 'stacked' | 'diverging';
  ariaLabel: string;
  onBarClick?: (datum: BarDatum) => void;
}

function formatCompactTick(val: number, locale: Locale): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return formatDashboardNumber(val, locale, 0);
}

export const DashboardBarChart: React.FC<DashboardBarChartProps> = ({
  data,
  series,
  locale,
  unit = '',
  decimals = 0,
  mode = 'grouped',
  ariaLabel,
  onBarClick,
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const width = 560;
  const height = 250;
  const padStart = 54;
  const padEnd = 12;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padStart - padEnd;
  const plotH = height - padTop - padBottom;

  const { minVal, maxVal, zeroY, ticks } = useMemo(() => {
    let rawMin = 0;
    let rawMax = 0;

    if (mode === 'stacked') {
      for (const d of data) {
        let posSum = 0;
        let negSum = 0;
        for (const s of series) {
          const v = d.values[s.key];
          if (typeof v === 'number' && Number.isFinite(v)) {
            if (v >= 0) posSum += v;
            else negSum += v;
          }
        }
        if (posSum > rawMax) rawMax = posSum;
        if (negSum < rawMin) rawMin = negSum;
      }
    } else {
      for (const d of data) {
        for (const s of series) {
          const v = d.values[s.key];
          if (typeof v === 'number' && Number.isFinite(v)) {
            if (v > rawMax) rawMax = v;
            if (v < rawMin) rawMin = v;
          }
        }
      }
    }

    // Always anchor zero in range so axes never truncate and exaggerate differences
    const paddedMax = rawMax > 0 ? rawMax * 1.12 : rawMin < 0 ? 0 : 100;
    const paddedMin = rawMin < 0 ? rawMin * 1.12 : 0;
    const span = Math.max(1, paddedMax - paddedMin);
    const zY = padTop + (paddedMax / span) * plotH;

    const tickVals =
      paddedMin < 0 && paddedMax > 0
        ? [paddedMin, 0, paddedMax]
        : paddedMin < 0
          ? [paddedMin, paddedMin / 2, 0]
          : [0, paddedMax / 2, paddedMax];

    return { minVal: paddedMin, maxVal: paddedMax, zeroY: zY, ticks: tickVals };
  }, [data, series, mode, plotH]);

  const span = Math.max(1, maxVal - minVal);
  const yForValue = (v: number) => padTop + ((maxVal - v) / span) * plotH;

  const groupStep = data.length > 0 ? plotW / data.length : plotW;
  const groupPad = Math.min(10, groupStep * 0.18);
  const usableGroupW = Math.max(4, groupStep - groupPad * 2);

  // Choose readable sparse X-axis labels so they never collide
  const maxXLabels = data.length <= 7 ? data.length : 6;
  const xLabelSet = useMemo(() => {
    const set = new Set<number>();
    if (data.length === 0) return set;
    if (data.length <= maxXLabels) {
      data.forEach((_, idx) => set.add(idx));
      return set;
    }
    const step = (data.length - 1) / (maxXLabels - 1);
    for (let i = 0; i < maxXLabels; i++) {
      set.add(Math.round(i * step));
    }
    return set;
  }, [data, maxXLabels]);

  const activeDatum = activeIdx !== null ? data[activeIdx] : null;

  return (
    <div className="relative flex flex-col gap-2">
      {/* Live accessible tooltip strip — fixed height prevents layout shift */}
      <div className="min-h-8 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-dash-inner bg-surface-page px-3 py-1.5 text-xs">
        {activeDatum ? (
          <>
            <span className="font-semibold text-text-heading ltr-isolate">
              {activeDatum.tooltipTitle || activeDatum.label}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {series.map(s => {
                const rawVal = activeDatum.values[s.key];
                const swatch =
                  mode === 'diverging' && typeof rawVal === 'number'
                    ? rawVal >= 0
                      ? 'success'
                      : 'danger'
                    : s.color;
                return (
                  <span key={s.key} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span
                      aria-hidden="true"
                      className={`size-2 rounded-xs ${CHART_SWATCH_CLASS[swatch]}`}
                    />
                    <span className="text-text-muted">{s.label}:</span>
                    <span className="font-semibold text-text-heading ltr-isolate">
                      {typeof rawVal === 'number' && Number.isFinite(rawVal)
                        ? `${formatDashboardNumber(rawVal, locale, decimals)}${unit ? ` ${unit}` : ''}`
                        : '—'}
                    </span>
                  </span>
                );
              })}
            </div>
          </>
        ) : (
          <span className="text-text-muted">
            {locale === 'ar'
              ? 'مرّر أو استخدم لوحة المفاتيح على الأعمدة لعرض القيم الدقيقة'
              : 'Hover or focus any bar column to inspect exact figures'}
          </span>
        )}
      </div>

      {/* Numeric geometry stays LTR for consistent horizontal time/category progression */}
      <div className="w-full" dir="ltr">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full overflow-visible"
          role="img"
          aria-label={ariaLabel}
        >
          {/* Horizontal grid lines and Y ticks */}
          {ticks.map((tickVal, idx) => {
            const y = yForValue(tickVal);
            const isZero = Math.abs(tickVal) < 0.0001;
            return (
              <g key={idx}>
                <line
                  x1={padStart}
                  y1={y}
                  x2={width - padEnd}
                  y2={y}
                  stroke={isZero ? 'var(--color-border-dash-section)' : 'var(--color-border-dash-divider)'}
                  strokeWidth={isZero ? 1.8 : 1.2}
                  strokeDasharray={isZero ? undefined : '4 3'}
                />
                <text
                  x={padStart - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--color-text-muted)"
                  fontSize="11"
                >
                  {formatCompactTick(tickVal, locale)}
                </text>
              </g>
            );
          })}

          {/* Bar columns */}
          {data.map((datum, idx) => {
            const groupX = padStart + idx * groupStep;
            const innerX = groupX + groupPad;
            const isActive = activeIdx === idx;

            const ariaSummary = `${datum.tooltipTitle || datum.label}: ${series
              .map(s => {
                const v = datum.values[s.key];
                return `${s.label} ${typeof v === 'number' ? formatDashboardNumber(v, locale, decimals) : 'N/A'}`;
              })
              .join(', ')}`;

            return (
              <g
                key={datum.id}
                tabIndex={0}
                role={onBarClick ? 'button' : 'graphics-symbol'}
                aria-label={ariaSummary}
                className="cursor-pointer outline-none"
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() => setActiveIdx(null)}
                onFocus={() => setActiveIdx(idx)}
                onBlur={() => setActiveIdx(null)}
                onClick={() => onBarClick?.(datum)}
                onKeyDown={e => {
                  if (onBarClick && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onBarClick(datum);
                  }
                }}
              >
                {/* Hover/Focus highlight band */}
                <rect
                  x={groupX}
                  y={padTop}
                  width={groupStep}
                  height={plotH}
                  rx="4"
                  fill="var(--color-surface-muted)"
                  fillOpacity={isActive ? 0.65 : 0}
                />

                {mode === 'stacked'
                  ? (() => {
                      let posCursor = 0;
                      let negCursor = 0;
                      const barW = Math.min(34, usableGroupW);
                      const bx = innerX + (usableGroupW - barW) / 2;
                      return series.map(s => {
                        const raw = datum.values[s.key];
                        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return null;
                        if (raw > 0) {
                          const yBottom = yForValue(posCursor);
                          posCursor += raw;
                          const yTop = yForValue(posCursor);
                          return (
                            <rect
                              key={s.key}
                              x={bx}
                              y={yTop}
                              width={barW}
                              height={Math.max(1.5, yBottom - yTop)}
                              rx="2"
                              fill={CHART_SVG_FILL[s.color]}
                              fillOpacity={activeIdx !== null && !isActive ? 0.55 : 0.95}
                            />
                          );
                        } else {
                          const yTop = yForValue(negCursor);
                          negCursor += raw;
                          const yBottom = yForValue(negCursor);
                          return (
                            <rect
                              key={s.key}
                              x={bx}
                              y={yTop}
                              width={barW}
                              height={Math.max(1.5, yBottom - yTop)}
                              rx="2"
                              fill={CHART_SVG_FILL[s.color]}
                              fillOpacity={activeIdx !== null && !isActive ? 0.55 : 0.95}
                            />
                          );
                        }
                      });
                    })()
                  : (() => {
                      const count = Math.max(1, series.length);
                      const gap = count > 1 ? Math.min(3, usableGroupW * 0.08) : 0;
                      const rawBarW = (usableGroupW - gap * (count - 1)) / count;
                      const barW = Math.max(2, Math.min(28, rawBarW));
                      const totalBarsW = barW * count + gap * (count - 1);
                      const offsetStart = innerX + (usableGroupW - totalBarsW) / 2;

                      return series.map((s, sIdx) => {
                        const raw = datum.values[s.key];
                        if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
                        const bx = offsetStart + sIdx * (barW + gap);
                        const valY = yForValue(raw);
                        const y = Math.min(valY, zeroY);
                        const h = raw === 0 ? 0 : Math.max(2, Math.abs(valY - zeroY));
                        const fillColor =
                          mode === 'diverging'
                            ? raw >= 0
                              ? CHART_SVG_FILL.success
                              : CHART_SVG_FILL.danger
                            : CHART_SVG_FILL[s.color];
                        return (
                          <rect
                            key={s.key}
                            x={bx}
                            y={y}
                            width={barW}
                            height={h}
                            rx="2"
                            fill={fillColor}
                            fillOpacity={activeIdx !== null && !isActive ? 0.55 : 0.95}
                          />
                        );
                      });
                    })()}

                {/* X-axis label */}
                {xLabelSet.has(idx) && (
                  <text
                    x={groupX + groupStep / 2}
                    y={height - 10}
                    textAnchor="middle"
                    fill="var(--color-text-muted)"
                    fontSize="11"
                  >
                    {datum.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
