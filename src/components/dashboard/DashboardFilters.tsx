import React from 'react';
import { Calendar, Download, RefreshCw, RotateCcw } from 'lucide-react';
import type {
  AnalyticsRangePreset,
  ComparisonMode,
  DashboardAnalyticsResponse,
} from '../../../server/analytics/types';
import type { DashboardCopy } from '../../i18n/dashboardCopy';
import { Button, Select } from '../ui';

const PRESET_ORDER: AnalyticsRangePreset[] = [
  'today',
  'yesterday',
  '7d',
  '30d',
  '90d',
  'this_month',
  'prev_month',
  'qtd',
  'ytd',
  'custom',
];

const COMPARISON_ORDER: ComparisonMode[] = [
  'previous_period',
  'previous_month',
  'previous_year',
  'none',
];

export interface DashboardFiltersProps {
  copy: DashboardCopy;
  preset: AnalyticsRangePreset;
  customFrom: string;
  customTo: string;
  comparison: ComparisonMode;
  hasActiveNonDefaultFilters: boolean;
  data: DashboardAnalyticsResponse | null;
  isRefreshing: boolean;
  onPresetChange: (preset: AnalyticsRangePreset) => void;
  onCustomFromChange: (from: string) => void;
  onCustomToChange: (to: string) => void;
  onComparisonChange: (comparison: ComparisonMode) => void;
  onReset: () => void;
  onRefresh: () => void;
  onExportCsv: () => void;
}

export const DashboardFilters: React.FC<DashboardFiltersProps> = ({
  copy,
  preset,
  customFrom,
  customTo,
  comparison,
  hasActiveNonDefaultFilters,
  data,
  isRefreshing,
  onPresetChange,
  onCustomFromChange,
  onCustomToChange,
  onComparisonChange,
  onReset,
  onRefresh,
  onExportCsv,
}) => {
  const formattedUpdatedAt = data?.generatedAt
    ? new Intl.DateTimeFormat(copy.ar ? 'ar-EG' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: data.timeZone || 'Africa/Cairo',
      }).format(new Date(data.generatedAt))
    : null;

  return (
    <section
      aria-label={copy.header.periodLabel}
      className="flex flex-col gap-3 rounded-lg border-2 border-border-dash-section bg-surface-card p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Calendar aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
            <Select
              aria-label={copy.header.periodLabel}
              value={preset}
              onChange={e => onPresetChange(e.target.value as AnalyticsRangePreset)}
              className="w-40"
            >
              {PRESET_ORDER.map(p => (
                <option key={p} value={p}>
                  {copy.presetLabels[p]}
                </option>
              ))}
            </Select>
          </div>

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label={copy.header.from}
                value={customFrom}
                onChange={e => onCustomFromChange(e.target.value)}
                className="h-11 rounded-md border-2 border-border-dash-inner bg-surface-card px-3 text-sm text-text-heading ltr-isolate"
              />
              <span className="text-text-muted">—</span>
              <input
                type="date"
                aria-label={copy.header.to}
                value={customTo}
                onChange={e => onCustomToChange(e.target.value)}
                className="h-11 rounded-md border-2 border-border-dash-inner bg-surface-card px-3 text-sm text-text-heading ltr-isolate"
              />
            </div>
          )}

          <Select
            aria-label={copy.header.comparisonLabel}
            value={comparison}
            onChange={e => onComparisonChange(e.target.value as ComparisonMode)}
            className="w-48"
          >
            {COMPARISON_ORDER.map(c => (
              <option key={c} value={c}>
                {copy.comparisonLabels[c]}
              </option>
            ))}
          </Select>

          {hasActiveNonDefaultFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onReset}
              icon={<RotateCcw className="size-3.5" />}
            >
              {copy.header.resetFilters}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExportCsv}
              icon={<Download className="size-3.5" />}
            >
              {copy.sections.exportSummary}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isRefreshing}
            onClick={onRefresh}
            icon={<RefreshCw className="size-3.5" />}
          >
            {isRefreshing ? copy.header.refreshing : copy.header.refresh}
          </Button>
        </div>
      </div>

      {/* Effective date window, timezone & last updated metadata */}
      {data && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-border-dash-divider pt-2.5 text-xs text-text-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              {copy.header.effectiveRange}:{' '}
              <strong className="font-semibold text-text-body ltr-isolate">
                {data.range.from} → {data.range.to}
              </strong>
            </span>
            {data.comparison !== 'none' && (
              <span>
                {copy.comparisonLabels[data.comparison]}:{' '}
                <span className="ltr-isolate">
                  {data.previousRange.from} → {data.previousRange.to}
                </span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              {copy.header.timezone}: <span className="ltr-isolate">{data.timeZone}</span>
            </span>
            {formattedUpdatedAt && (
              <span>
                {copy.header.lastUpdated}: <span className="ltr-isolate">{formattedUpdatedAt}</span>
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
