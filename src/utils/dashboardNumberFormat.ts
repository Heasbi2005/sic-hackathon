import type { Locale } from '../i18n/dictionary';

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function numberLocale(locale: Locale): string {
  return locale === 'ar' ? 'ar-EG' : 'en-EG';
}

export function formatDashboardNumber(value: number, locale: Locale, decimals = 2): string {
  const precision = Math.max(0, Math.min(20, Math.trunc(decimals)));
  return new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  }).format(finiteOrZero(value));
}

export function formatDashboardInteger(value: number, locale: Locale): string {
  return new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 0 }).format(
    Math.round(finiteOrZero(value))
  );
}
