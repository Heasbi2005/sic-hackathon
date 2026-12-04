import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Locale, MessageKey, messages } from '../i18n/dictionary';

const STORAGE_KEY = 'vinventory_locale';

interface LocaleContextValue {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  isRtl: boolean;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (key: MessageKey | (string & {}), fallback?: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'ar';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'ar';
}

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);
  const dir: 'rtl' | 'ltr' = locale === 'ar' ? 'rtl' : 'ltr';
  const isRtl = dir === 'rtl';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    document.body.dir = dir;
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors
    }
  }, [locale, dir]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState(prev => (prev === 'ar' ? 'en' : 'ar'));
  }, []);

  const t = useCallback(
    (key: MessageKey | (string & {}), fallback?: string): string => {
      const dict = messages[locale] as Record<string, string>;
      if (key in dict) return dict[key];
      const arDict = messages.ar as Record<string, string>;
      if (key in arDict) return arDict[key];
      return fallback ?? key;
    },
    [locale]
  );

  const value = useMemo(
    () => ({ locale, dir, isRtl, setLocale, toggleLocale, t }),
    [locale, dir, isRtl, setLocale, toggleLocale, t]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
};

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }
  return ctx;
}

export function useTranslation() {
  const { locale, dir, isRtl, t, setLocale, toggleLocale } = useLocale();
  return { locale, dir, isRtl, t, setLocale, toggleLocale };
}
