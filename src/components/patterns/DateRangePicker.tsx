import React from 'react';
import { Calendar } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { SegmentedControl } from '../ui/SegmentedControl';

export type DateRangePreset = '7d' | '30d' | '90d' | 'ytd' | 'custom';

export interface DateRangePickerProps {
  preset: DateRangePreset;
  from: string;
  to: string;
  onPresetChange: (preset: DateRangePreset) => void;
  onCustomChange?: (from: string, to: string) => void;
  className?: string;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  preset,
  from,
  to,
  onPresetChange,
  onCustomChange,
  className = '',
}) => {
  const { locale } = useLocale();
  const options: Array<{ value: DateRangePreset; label: string }> = [
    { value: '7d', label: locale === 'ar' ? '7 أيام' : '7D' },
    { value: '30d', label: locale === 'ar' ? '30 يوم' : '30D' },
    { value: '90d', label: locale === 'ar' ? '90 يوم' : '90D' },
    { value: 'ytd', label: locale === 'ar' ? 'منذ بداية العام' : 'YTD' },
    { value: 'custom', label: locale === 'ar' ? 'مخصص' : 'Custom' },
  ];

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <SegmentedControl
        ariaLabel={locale === 'ar' ? 'نطاق التاريخ' : 'Date range'}
        value={preset}
        onChange={val => onPresetChange(val as DateRangePreset)}
        options={options}
        size="sm"
      />
      {preset === 'custom' && onCustomChange && (
        <div className="flex items-center gap-1.5 rounded-md border border-border-input bg-surface-card px-2.5 py-1 text-xs">
          <Calendar className="size-3.5 text-text-muted shrink-0" />
          <input
            type="date"
            aria-label={locale === 'ar' ? 'من تاريخ' : 'From date'}
            value={from}
            onChange={e => onCustomChange(e.target.value, to)}
            className="bg-transparent text-text-body outline-none ltr-isolate"
          />
          <span className="text-text-muted">—</span>
          <input
            type="date"
            aria-label={locale === 'ar' ? 'إلى تاريخ' : 'To date'}
            value={to}
            onChange={e => onCustomChange(from, e.target.value)}
            className="bg-transparent text-text-body outline-none ltr-isolate"
          />
        </div>
      )}
    </div>
  );
};
