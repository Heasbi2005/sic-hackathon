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
const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const SignupPage = lazy(() => import('./pages/auth/SignupPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'));
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage'));
const AuthConfirmPage = lazy(() => import('./pages/auth/AuthConfirmPage'));
const OnboardingPage = lazy(() => import('./pages/auth/OnboardingPage'));
const AuthenticatedShell = lazy(() => import('./components/layout/AuthenticatedShell'));
const InvitePage = lazy(() => import('./pages/InvitePage').then(m => ({ default: m.InvitePage })));
const DevUiPage = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/UiGalleryPage').then(m => ({ default: m.UiGalleryPage })))
  : null;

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

  if (path === '/login') {
    return (
      <Suspense fallback={LoadingFallback}>
        <LoginPage />
      </Suspense>
    );
  }
  if (path === '/signup') {
    return (
      <Suspense fallback={LoadingFallback}>
        <SignupPage />
      </Suspense>
    );
  }
  if (path === '/forgot-password') {
    return (
      <Suspense fallback={LoadingFallback}>
        <ForgotPasswordPage />
      </Suspense>
    );
  }
  if (path === '/reset-password') {
    return (
      <Suspense fallback={LoadingFallback}>
        <ResetPasswordPage />
      </Suspense>
    );
  }
  if (path === '/verify-email') {
    return (
      <Suspense fallback={LoadingFallback}>
        <VerifyEmailPage />
      </Suspense>
    );
  }
  if (path === '/auth/confirm') {
    return (
      <Suspense fallback={LoadingFallback}>
        <AuthConfirmPage />
      </Suspense>
    );
  }
  if (path === '/onboarding') {
    return (
      <Suspense fallback={LoadingFallback}>
        <OnboardingPage />
      </Suspense>
    );
  }
  if (path === '/invite') {
    return (
      <Suspense fallback={LoadingFallback}>
        <InvitePage />
      </Suspense>
    );
  }
  if (path === '/dev/ui') {
    if (import.meta.env.DEV && DevUiPage) {
      return (
        <Suspense fallback={LoadingFallback}>
          <DevUiPage />
        </Suspense>
      );
    }
    return null;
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
