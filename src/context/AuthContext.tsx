import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppUser } from '../types/inventory';
import { apiFetch } from '../services/api';
import { AuthStatus } from '../utils/routeGuard';
import { Locale } from '../i18n/dictionary';
import { useLocale } from './LocaleContext';

export type AuthErrorCode =
  | 'invalid_input'
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'account_exists'
  | 'email_delivery_failed'
  | 'weak_password'
  | 'same_password'
  | 'link_expired'
  | 'rate_limited'
  | 'csrf_failed'
  | 'unauthenticated'
  | 'forbidden'
  | 'server_error'
  | 'network_error';

export interface AuthErrorInfo {
  code: AuthErrorCode;
  retryAfterSeconds?: number;
}

export interface AuthActionResult {
  success: boolean;
  error?: AuthErrorInfo;
  next?: string;
}

export interface SignupResult extends AuthActionResult {
  needsConfirmation?: boolean;
  existingUnconfirmed?: boolean;
  emailSent?: boolean;
  retryAfterSeconds?: number;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface SignupInput {
  email: string;
  password: string;
  storeName: string;
  fullName?: string;
  acceptTerms: boolean;
  locale: Locale;
  intent?: 'invite';
}

export interface OnboardingInput {
  storeName: string;
  currency?: string;
  fullName?: string;
  password: string;
}

export interface SendSignupOtpInput {
  email: string;
  acceptTerms: boolean;
  locale: Locale;
  intent?: 'invite';
}

export interface VerifyOtpInput {
  email: string;
  token: string;
  type?: 'email' | 'signup';
}

export interface OtpVerifyResult extends AuthActionResult {
  needsOnboarding?: boolean;
}

interface AuthContextValue {
  status: AuthStatus;
  currentUser: AppUser | null;
  googleEnabled: boolean;
  login: (input: LoginInput) => Promise<AuthActionResult>;
  signup: (input: SignupInput) => Promise<SignupResult>;
  sendSignupOtp: (input: SendSignupOtpInput) => Promise<AuthActionResult>;
  verifyOtpCode: (input: VerifyOtpInput) => Promise<OtpVerifyResult>;
  completeOAuthHashSession: (accessToken: string, refreshToken: string) => Promise<OtpVerifyResult>;
  logout: () => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  resetPassword: (password: string) => Promise<AuthActionResult>;
  resendConfirmation: (email: string) => Promise<AuthActionResult>;
  completeOnboarding: (input: OnboardingInput) => Promise<AuthActionResult>;
  verifyTokenHash: (tokenHash: string, type: 'signup' | 'recovery' | 'email') => Promise<AuthActionResult>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function parseErrorInfo(data: any): AuthErrorInfo {
  const err = data?.error;
  if (err && typeof err === 'object' && typeof err.code === 'string') {
    return {
      code: err.code as AuthErrorCode,
      retryAfterSeconds: typeof err.retryAfterSeconds === 'number' ? err.retryAfterSeconds : undefined,
    };
  }
  return { code: 'server_error' };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setLocale } = useLocale();
  const appliedLocaleFor = useRef<string | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState<boolean>(false);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);

  const applyAuthenticatedPayload = useCallback((data: any) => {
    if (data?.authenticated && data?.needsOnboarding) {
      setCurrentUser(data.user || null);
      setStatus('needs-onboarding');
      return;
    }
    if (data?.authenticated && data?.user) {
      setCurrentUser(data.user);
      setStatus('authenticated');
      return;
    }
    setCurrentUser(null);
    setStatus('anonymous');
  }, []);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const run = (async () => {
      try {
        const res = await apiFetch('/api/auth/me', { cache: 'no-store' });
        if (!res.ok) {
          setCurrentUser(null);
          setStatus('anonymous');
          return;
        }
        const data = await res.json().catch(() => null);
        applyAuthenticatedPayload(data);
      } catch {
        setCurrentUser(null);
        setStatus('anonymous');
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = run;
    return run;
  }, [applyAuthenticatedPayload]);

  useEffect(() => {
    if (!currentUser?.id || appliedLocaleFor.current === currentUser.id) return;
    appliedLocaleFor.current = currentUser.id;
    if (currentUser.locale === 'ar' || currentUser.locale === 'en') {
      setLocale(currentUser.locale, { persist: false });
    }
  }, [currentUser, setLocale]);

  useEffect(() => {
    void refresh();
    void (async () => {
      try {
        const res = await apiFetch('/api/auth/config', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          setGoogleEnabled(Boolean(data?.googleEnabled));
        }
      } catch {
        setGoogleEnabled(false);
      }
    })();
  }, [refresh]);

  const login = useCallback(async (input: LoginInput): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      applyAuthenticatedPayload(data);
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [applyAuthenticatedPayload]);

  const signup = useCallback(async (input: SignupInput): Promise<SignupResult> => {
    try {
      const res = await apiFetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      if (data.needsConfirmation) {
        return {
          success: true,
          needsConfirmation: true,
          existingUnconfirmed: Boolean(data.existingUnconfirmed),
          emailSent: data.emailSent !== false,
          retryAfterSeconds: typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
        };
      }
      applyAuthenticatedPayload(data);
      return { success: true, needsConfirmation: false };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [applyAuthenticatedPayload]);

  const sendSignupOtp = useCallback(async (input: SendSignupOtpInput): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/signup-otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, []);

  const verifyOtpCode = useCallback(async (input: VerifyOtpInput): Promise<OtpVerifyResult> => {
    try {
      const res = await apiFetch('/api/auth/signup-otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      applyAuthenticatedPayload(data);
      return { success: true, needsOnboarding: Boolean(data.needsOnboarding) };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [applyAuthenticatedPayload]);

  const completeOAuthHashSession = useCallback(async (
    accessToken: string,
    refreshToken: string
  ): Promise<OtpVerifyResult> => {
    try {
      const res = await apiFetch('/api/auth/oauth-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken, refreshToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      applyAuthenticatedPayload(data);
      return { success: true, needsOnboarding: Boolean(data.needsOnboarding) };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [applyAuthenticatedPayload]);

  const logout = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { success: false, error: parseErrorInfo(data) };
      }
      setCurrentUser(null);
      setStatus('anonymous');
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, []);

  const resetPassword = useCallback(async (password: string): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      await refresh();
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [refresh]);

  const resendConfirmation = useCallback(async (email: string): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, []);

  const completeOnboarding = useCallback(async (input: OnboardingInput): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      applyAuthenticatedPayload(data);
      return { success: true };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [applyAuthenticatedPayload]);

  const verifyTokenHash = useCallback(async (
    tokenHash: string,
    type: 'signup' | 'recovery' | 'email'
  ): Promise<AuthActionResult> => {
    try {
      const res = await apiFetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenHash, type }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return { success: false, error: parseErrorInfo(data) };
      }
      await refresh();
      return { success: true, next: typeof data.next === 'string' ? data.next : '/dashboard' };
    } catch {
      return { success: false, error: { code: 'network_error' } };
    }
  }, [refresh]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      currentUser,
      googleEnabled,
      login,
      signup,
      sendSignupOtp,
      verifyOtpCode,
      completeOAuthHashSession,
      logout,
      requestPasswordReset,
      resetPassword,
      resendConfirmation,
      completeOnboarding,
      verifyTokenHash,
      refresh,
    }),
    [
      status,
      currentUser,
      googleEnabled,
      login,
      signup,
      sendSignupOtp,
      verifyOtpCode,
      completeOAuthHashSession,
      logout,
      requestPasswordReset,
      resetPassword,
      resendConfirmation,
      completeOnboarding,
      verifyTokenHash,
      refresh,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
