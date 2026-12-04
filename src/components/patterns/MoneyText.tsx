import React from 'react';
import { useLocale } from '../../context/LocaleContext';

export interface MoneyTextProps {
  amount: number | null | undefined;
  currency?: string;
  className?: string;
  showSign?: boolean;
}

/**
 * Displays a monetary figure with Latin digits, tabular numerals, and LTR isolation.
 */
export const MoneyText: React.FC<MoneyTextProps> = ({
  amount,
  currency,
  className = '',
  showSign = false,
}) => {
  const { locale } = useLocale();
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return <span className={`tabular-nums text-text-muted ${className}`}>—</span>;
  }

  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount));

  const prefix = amount < 0 ? '-' : showSign && amount > 0 ? '+' : '';
  const unit = currency ?? (locale === 'ar' ? 'ج.م' : 'EGP');

  return (
    <span className={`inline-flex items-baseline gap-1 tabular-nums whitespace-nowrap ${className}`}>
      <span className="ltr-isolate">{prefix}{formatted}</span>
      {unit && <span className="text-[0.8em] font-medium text-text-muted">{unit}</span>}
    </span>
  );
};
