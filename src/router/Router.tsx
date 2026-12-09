/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';

interface NavigateOptions {
  replace?: boolean;
  /** When false, leave the window scroll where it is. Tab switches use this. */
  scroll?: boolean;
}

interface RouterContextType {
  path: string;
  search: string;
  hash: string;
  fullPath: string;
  navigate: (to: string, options?: NavigateOptions) => void;
  params: Record<string, string>;
}

const RouterContext = createContext<RouterContextType | undefined>(undefined);

const rawBase = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
const basePath = rawBase === '/' ? '' : rawBase.replace(/\/$/, '');

export function normalizeRouterPath(fullPath: string = (typeof window !== 'undefined' ? window.location.pathname : '/')): string {
  let p = fullPath || '/';
  if (basePath && p.startsWith(basePath)) {
    p = p.slice(basePath.length);
  }
  if (!p || !p.startsWith('/')) {
    p = '/' + p;
  }
  return p;
}

function readWindowLocation(): { path: string; search: string; hash: string } {
  if (typeof window === 'undefined') {
    return { path: '/', search: '', hash: '' };
  }
  return {
    path: normalizeRouterPath(window.location.pathname),
    search: window.location.search || '',
    hash: window.location.hash || '',
  };
}

function scrollToHashElement(hash: string) {
  if (typeof window === 'undefined' || !hash) return;
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  if (!id) return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const attemptScroll = (triesLeft: number) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (triesLeft > 0) {
      window.setTimeout(() => attemptScroll(triesLeft - 1), 60);
    }
  };
  window.requestAnimationFrame(() => attemptScroll(12));
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [loc, setLoc] = useState(readWindowLocation);

  useEffect(() => {
    const handlePopState = () => {
      const nextLoc = readWindowLocation();
      setLoc(nextLoc);
      if (nextLoc.hash) {
        scrollToHashElement(nextLoc.hash);
      }
    };

    window.addEventListener('popstate', handlePopState);
    if (loc.hash) {
      scrollToHashElement(loc.hash);
    }
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string, options?: NavigateOptions) => {
    if (typeof window === 'undefined') return;
    const internalPath = normalizeRouterPath(to);
    const fullTarget = basePath ? `${basePath}${internalPath}` : internalPath;
    const target = new URL(fullTarget, window.location.origin);
    const nextPath = normalizeRouterPath(target.pathname);
    const nextSearch = target.search || '';
    const nextHash = target.hash || '';

    const changedUrl =
      window.location.pathname !== target.pathname ||
      window.location.search !== nextSearch ||
      window.location.hash !== nextHash;

    if (changedUrl) {
      const targetHref = target.pathname + nextSearch + nextHash;
      if (options?.replace) {
        window.history.replaceState({}, '', targetHref);
      } else {
        window.history.pushState({}, '', targetHref);
      }
      setLoc({ path: nextPath, search: nextSearch, hash: nextHash });
      if (nextHash) {
        scrollToHashElement(nextHash);
      } else if (options?.scroll !== false) {
        window.scrollTo(0, 0);
      }
    } else if (nextHash) {
      scrollToHashElement(nextHash);
    }
  }, []);

  const extractParams = (): Record<string, string> => {
    const segments = loc.path.split('/').filter(Boolean);
    const params: Record<string, string> = Object.fromEntries(new URLSearchParams(loc.search));

    if (segments[0] === 'products' && segments[1] && segments[1] !== 'new') {
      params.productId = segments[1];
      if (segments[2] === 'edit') {
        params.isEdit = 'true';
      }
    }

    if (segments[0] === 'inventory' && segments[1] === 'items' && segments[2] && segments[2] !== 'new') {
      params.productId = decodeURIComponent(segments[2]);
      if (segments[3] === 'edit') {
        params.isEdit = 'true';
      }
    }

    if ((segments[0] === 'companies' || segments[0] === 'company') && segments[1]) {
      params.companyId = decodeURIComponent(segments[1]);
    }

    return params;
  };

  return (
    <RouterContext.Provider
      value={{
        path: loc.path,
        search: loc.search,
        hash: loc.hash,
        fullPath: `${loc.path}${loc.search}`,
        navigate,
        params: extractParams(),
      }}
    >
      {children}
    </RouterContext.Provider>
  );
}

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) {
    throw new Error('useRouter must be used within a RouterProvider');
  }
  return context;
}
