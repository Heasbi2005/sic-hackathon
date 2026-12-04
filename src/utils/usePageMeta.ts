import { useEffect } from 'react';
import { useLocale } from '../context/LocaleContext';

export interface PageMetaOptions {
  title: string;
  description: string;
  canonicalPath?: string;
}

function upsertMeta(attrName: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attrName}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function usePageMeta({ title, description, canonicalPath }: PageMetaOptions) {
  const { locale } = useLocale();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:locale', locale === 'ar' ? 'ar_EG' : 'en_US');

    if (typeof window !== 'undefined') {
      const targetUrl = new URL(canonicalPath || window.location.pathname, window.location.origin).toString();
      upsertMeta('property', 'og:url', targetUrl);
      upsertCanonical(targetUrl);
    }
  }, [title, description, canonicalPath, locale]);
}
