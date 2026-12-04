import React from 'react';
import { useLocale } from '../../context/LocaleContext';

export interface DateTextProps {
  value: string | Date | null | undefined;
  includeTime?: boolean;
  className?: string;
}

/**
 * Displays a date or timestamp using Latin digits in the active locale.
 */
export const DateText: React.FC<DateTextProps> = ({
  value,
  includeTime = false,
  className = '',
}) => {
  const { locale } = useLocale();
  if (!value) return <span className={`text-text-muted ${className}`}>—</span>;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return <span className={`text-text-muted ${className}`}>{String(value)}</span>;
  }

  const formatted = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);

  return <span className={`tabular-nums whitespace-nowrap ${className}`}>{formatted}</span>;
};
