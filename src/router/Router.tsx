/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface RouterContextType {
  path: string;
  navigate: (to: string) => void;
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

export function RouterProvider({ children }: { children: ReactNode }) {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return typeof window !== 'undefined' ? normalizeRouterPath(window.location.pathname) + window.location.search : '/';
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizeRouterPath(window.location.pathname) + window.location.search);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (to: string) => {
    const internalPath = normalizeRouterPath(to);
    const fullTarget = basePath ? `${basePath}${internalPath}` : internalPath;
    const target = new URL(fullTarget, window.location.origin);
    if (window.location.pathname !== target.pathname || window.location.search !== target.search) {
      window.history.pushState({}, '', target.pathname + target.search + target.hash);
      setCurrentPath(internalPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo(0, 0);
    }
  };

  // Helper to extract path params (e.g., /products/:id)
  const extractParams = (): Record<string, string> => {
    const segments = currentPath.split('?')[0].split('/').filter(Boolean);
    const params: Record<string, string> = Object.fromEntries(new URLSearchParams(currentPath.split('?')[1] || ''));

    if (segments[0] === 'products' && segments[1] && segments[1] !== 'new') {
      params.productId = segments[1];
      if (segments[2] === 'edit') {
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
        path: currentPath.split('?')[0],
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
