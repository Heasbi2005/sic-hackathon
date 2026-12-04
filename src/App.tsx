/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useEffect } from 'react';
import { LocaleProvider, useLocale } from './context/LocaleContext';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './router/Router';
import { NotificationToast } from './components/common/NotificationToast';
import { Spinner } from './components/ui';
import { resolveRouteRedirect } from './utils/routeGuard';

// Code-split website, auth, and authenticated app bundles so none pollute each other's initial chunk.
const HomePage = lazy(() => import('./pages/website/HomePage'));
const TermsPage = lazy(() => import('./pages/website/TermsPage'));
const PrivacyPage = lazy(() => import('./pages/website/PrivacyPage'));
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));
const AuthenticatedShell = lazy(() => import('./components/layout/AuthenticatedShell'));

const AUTH_ROUTES = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/confirm',
  '/onboarding',
]);

const AppRouter: React.FC = () => {
  const { path, fullPath, navigate } = useRouter();
  const { status } = useAuth();
  const { dir, t } = useLocale();

  const redirectTo = resolveRouteRedirect(status, path, fullPath);

  useEffect(() => {
    if (redirectTo && redirectTo !== fullPath) {
      navigate(redirectTo, { replace: true });
    }
  }, [redirectTo, fullPath, navigate]);

  const LoadingFallback = (
    <div className="min-h-screen bg-surface-page flex items-center justify-center" dir={dir}>
      <div className="text-center p-6 flex flex-col items-center gap-4">
        <Spinner size="lg" tone="brand" label={t('app.loading', 'جاري تحميل منصة المخازن...')} />
        <p className="text-sm font-bold text-text-heading">
          {t('app.loading', 'جاري تحميل منصة المخازن...')}
        </p>
      </div>
    </div>
  );

  if (status === 'loading' || redirectTo) {
    return LoadingFallback;
  }

  if (path === '/') {
    return (
      <Suspense fallback={LoadingFallback}>
        <HomePage />
      </Suspense>
    );
  }

  if (path === '/terms') {
    return (
      <Suspense fallback={LoadingFallback}>
        <TermsPage />
      </Suspense>
    );
  }

  if (path === '/privacy') {
    return (
      <Suspense fallback={LoadingFallback}>
        <PrivacyPage />
      </Suspense>
    );
  }

  if (AUTH_ROUTES.has(path)) {
    return (
      <Suspense fallback={LoadingFallback}>
        <LoginPage />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={LoadingFallback}>
      <AuthenticatedShell />
    </Suspense>
  );
};

export default function App() {
  return (
    <LocaleProvider>
      <ToastProvider>
        <RouterProvider>
          <AuthProvider>
            <AppRouter />
            <NotificationToast />
          </AuthProvider>
        </RouterProvider>
      </ToastProvider>
    </LocaleProvider>
  );
}
