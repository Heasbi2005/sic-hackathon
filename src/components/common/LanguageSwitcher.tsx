import React from 'react';
import { Globe } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import type { Locale } from '../../i18n/dictionary';

interface LanguageSwitcherProps {
  variant?: 'pill' | 'compact' | 'card';
  theme?: 'light' | 'dark';
  className?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'pill',
  theme = 'light',
  className = '',
}) => {
  const { locale, setLocale, t } = useLocale();

  const handleSelect = (next: Locale) => {
    if (next !== locale) {
      setLocale(next);
    }
  };

  if (variant === 'compact') {
    const nextLocale: Locale = locale === 'ar' ? 'en' : 'ar';
    return (
      <button
        type="button"
        onClick={() => handleSelect(nextLocale)}
        aria-label={t('locale.label')}
        title={t('locale.label')}
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors cursor-pointer ${
          theme === 'dark'
            ? 'border-border-dark-subtle bg-surface-sidebar-hover text-text-on-dark hover:bg-surface-sidebar'
            : 'border-border-input bg-surface-card text-text-heading hover:bg-surface-muted'
        } ${className}`}
      >
        <Globe className="size-3.5 text-brand-600 shrink-0" aria-hidden="true" />
        <span className="ltr-isolate">{nextLocale === 'en' ? 'EN' : 'عربي'}</span>
      </button>
    );
  }

  if (variant === 'card') {
    const options: Array<{ code: Locale; native: string; secondary: string; dirHint: string }> = [
      { code: 'ar', native: 'العربية', secondary: 'Arabic (RTL)', dirHint: 'RTL' },
      { code: 'en', native: 'English', secondary: 'الإنجليزية (LTR)', dirHint: 'LTR' },
    ];
    return (
      <div
        role="radiogroup"
        aria-label={t('locale.languageLabel')}
        className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${className}`}
      >
        {options.map(opt => {
          const active = locale === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleSelect(opt.code)}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-start transition-all cursor-pointer ${
                active
                  ? 'border-brand-600 bg-brand-50/70 ring-2 ring-brand-600/15'
                  : 'border-border-default bg-surface-card hover:border-border-strong hover:bg-surface-muted/50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    active
                      ? 'bg-brand-600 text-text-on-brand'
                      : 'bg-surface-muted text-text-muted'
                  }`}
                >
                  {opt.code === 'ar' ? 'ع' : 'EN'}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-text-heading truncate">{opt.native}</div>
                  <div className="text-[11px] text-text-muted truncate">{opt.secondary}</div>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ltr-isolate ${
                  active
                    ? 'bg-brand-600 text-text-on-brand'
                    : 'bg-surface-muted text-text-muted'
                }`}
              >
                {opt.dirHint}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  // Default 'pill' segmented bilingual toggle
  const isDark = theme === 'dark';
  return (
    <div
      role="group"
      aria-label={t('locale.languageLabel')}
      className={`inline-flex h-8 items-center rounded-lg border p-0.5 ${
        isDark
          ? 'border-border-dark-subtle bg-surface-sidebar-hover/80'
          : 'border-border-input bg-surface-muted/80'
      } ${className}`}
    >
      <Globe
        className={`mx-1.5 hidden sm:block size-3.5 shrink-0 ${
          isDark ? 'text-text-on-dark-muted' : 'text-text-muted'
        }`}
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={() => handleSelect('ar')}
        aria-pressed={locale === 'ar'}
        className={`h-6.5 rounded-md px-2 text-[11px] font-bold transition-all cursor-pointer ${
          locale === 'ar'
            ? 'bg-brand-600 text-text-on-brand shadow-xs'
            : isDark
              ? 'text-text-on-dark-muted hover:text-text-on-dark'
              : 'text-text-muted hover:text-text-heading'
        }`}
      >
        عربي
      </button>
      <button
        type="button"
        onClick={() => handleSelect('en')}
        aria-pressed={locale === 'en'}
        className={`h-6.5 rounded-md px-2 text-[11px] font-bold transition-all cursor-pointer ltr-isolate ${
          locale === 'en'
            ? 'bg-brand-600 text-text-on-brand shadow-xs'
            : isDark
              ? 'text-text-on-dark-muted hover:text-text-on-dark'
              : 'text-text-muted hover:text-text-heading'
        }`}
      >
        EN
      </button>
    </div>
  );
};
