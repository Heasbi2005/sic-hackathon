/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { LocaleProvider, useLocale } from './context/LocaleContext';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './router/Router';
import { NotificationToast } from './components/common/NotificationToast';
import { Skeleton } from './components/ui';
import { resolveRouteRedirect } from './utils/routeGuard';
import { readInviteNext } from './utils/inviteIntent';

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
  const { path, search, hash, fullPath, navigate } = useRouter();
  const { status, completeOAuthHashSession } = useAuth();
  const { dir, t } = useLocale();

  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(search) : null;
  const hashParams = typeof window !== 'undefined' && hash ? new URLSearchParams(hash.replace(/^#/, '')) : null;
  const hasOAuthCode = Boolean(searchParams?.get('code')) && (path === '/' || path === '/login' || path === '/signup' || path === '/auth/confirm');
  const rawErrorCode = searchParams?.get('error_code') || hashParams?.get('error_code') || '';
  const hasRootAuthError =
    path === '/' &&
    Boolean(searchParams?.get('error') || searchParams?.get('error_code') || hashParams?.get('error') || hashParams?.get('error_code'));
  const hashAccessToken = hashParams?.get('access_token') || '';
  const hashRefreshToken = hashParams?.get('refresh_token') || '';
  const hashType = hashParams?.get('type') || '';
  const hasHashSession =
    Boolean(hashAccessToken && hashRefreshToken) &&
    (path === '/' || path === '/login' || path === '/signup' || path === '/auth/confirm');
  const hashHandledRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (hasOAuthCode) {
      window.location.replace(`/api/auth/callback${window.location.search}`);
      return;
    }
    if (hasRootAuthError) {
      if (rawErrorCode === 'otp_expired') {
        navigate('/auth/confirm', { replace: true });
      } else {
        navigate('/login?error=oauth_failed', { replace: true });
      }
      return;
    }
    if (hasHashSession && !hashHandledRef.current) {
      hashHandledRef.current = true;
      window.history.replaceState({}, '', `${path}${search}`);
      void (async () => {
        const res = await completeOAuthHashSession(hashAccessToken, hashRefreshToken);
        if (!res.success) {
          navigate(path === '/auth/confirm' ? '/auth/confirm' : '/login?error=oauth_failed', { replace: true });
          return;
        }
        if (hashType === 'recovery') {
          navigate('/reset-password', { replace: true });
          return;
        }
        const inviteNext = readInviteNext();
        if (inviteNext) {
          navigate(inviteNext, { replace: true });
          return;
        }
        navigate(res.needsOnboarding ? '/onboarding' : '/dashboard', { replace: true });
      })();
    }
  }, [
    hasOAuthCode,
    hasRootAuthError,
    rawErrorCode,
    hasHashSession,
    hashAccessToken,
    hashRefreshToken,
    hashType,
    path,
    search,
    navigate,
    completeOAuthHashSession,
  ]);

  const redirectTo = resolveRouteRedirect(status, path, fullPath);

  useEffect(() => {
    if (hasOAuthCode || hasRootAuthError || hasHashSession) return;
    if (redirectTo && redirectTo !== fullPath) {
      navigate(redirectTo, { replace: true });
    }
  }, [hasOAuthCode, hasRootAuthError, hasHashSession, redirectTo, fullPath, navigate]);

  const LoadingFallback = (
    <div className="min-h-screen bg-surface-page p-6 md:p-8" dir={dir} role="status" aria-label={t('app.loading', 'جاري تحميل منصة المخازن...')}>
      <div className="mx-auto max-w-7xl space-y-6">
        <Skeleton className="h-10 w-56" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  );

  if (hasOAuthCode || hasRootAuthError || hasHashSession || status === 'loading' || redirectTo) {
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
