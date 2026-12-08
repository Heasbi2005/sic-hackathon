import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { safeRedirect } from '../../utils/safeRedirect';
import { rememberInviteNext } from '../../utils/inviteIntent';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const GoogleIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4.5">
    <path
      fill="currentColor"
      d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.3c1.9-1.8 3-4.4 3-7.5z"
    />
    <path
      fill="currentColor"
      d="M12 22c2.7 0 5-.9 6.7-2.4l-3.3-2.6c-.9.6-2.1 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3v2.6A10 10 0 0 0 12 22z"
    />
    <path
      fill="currentColor"
      d="M6.4 13.9A6 6 0 0 1 6.1 12c0-.7.1-1.3.3-1.9V7.5H3A10 10 0 0 0 2 12c0 1.6.4 3.2 1 4.5l3.4-2.6z"
    />
    <path
      fill="currentColor"
      d="M12 6c1.5 0 2.8.5 3.8 1.5l2.8-2.8C17 3.1 14.7 2 12 2A10 10 0 0 0 3 7.5l3.4 2.6C7.2 7.8 9.4 6 12 6z"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const { login, googleEnabled } = useAuth();
  const { t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const [email, setEmail] = useState(() => (params.email || '').trim().toLowerCase());
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [formError, setFormError] = useState('');
  const [showResendLink, setShowResendLink] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (params.email) {
      setEmail(params.email.trim().toLowerCase());
    }
  }, [params.email]);

  useEffect(() => {
    if (params.error === 'oauth_disabled' || params.error === 'oauth_failed' || params.error === 'link_expired') {
      setFormError(errorText(params.error));
    }
  }, [params.error]);

  const targetNext = safeRedirect(params.next, '/dashboard');

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setEmailError('');
    setPasswordError('');
    setFormError('');
    setShowResendLink(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }
    if (!password) {
      setPasswordError(t('auth.validation.passwordRequired'));
      passwordRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login({ email: trimmedEmail, password });
      if (!result.success) {
        if (result.error?.code === 'email_not_confirmed') {
          setShowResendLink(true);
        }
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      navigate(targetNext, { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      formError={formError}
      className="font-public-display"
    >
      <div className="space-y-4">
        {googleEnabled && (
          <>
            <a
              href={`/api/auth/google?next=${encodeURIComponent(targetNext)}`}
              onClick={() => {
                if (targetNext.startsWith('/invite')) rememberInviteNext(targetNext);
              }}
              className="inline-flex w-full min-h-12 items-center justify-center gap-2.5 rounded-md border border-border-input bg-surface-card px-4 py-2.5 text-sm font-semibold text-text-heading shadow-xs transition-colors hover:bg-surface-muted"
            >
              <GoogleIcon />
              <span>{t('auth.login.google')}</span>
            </a>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-border-default" />
              <span className="mx-3 shrink-0 text-xs font-medium text-text-muted">
                {t('auth.login.or')}
              </span>
              <div className="flex-grow border-t border-border-default" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Input
            ref={emailRef}
            type="email"
            dir="ltr"
            inputMode="email"
            autoComplete="email"
            label={t('auth.login.email')}
            value={email}
            onChange={e => setEmail(e.target.value)}
            error={emailError}
            className="ltr-isolate text-start"
            required
          />

          <div className="space-y-1.5">
            <PasswordInput
              ref={passwordRef}
              autoComplete="current-password"
              label={t('auth.login.password')}
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={passwordError}
              required
            />
            <div className="flex justify-end">
              <a
                href="/forgot-password"
                onClick={e => {
                  e.preventDefault();
                  navigate('/forgot-password');
                }}
                className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline"
              >
                {t('auth.login.forgot')}
              </a>
            </div>
          </div>

          {showResendLink && (
            <div className="text-start">
              <a
                href={`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`}
                onClick={e => {
                  e.preventDefault();
                  navigate(`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`);
                }}
                className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline"
              >
                {t('auth.login.resendPrompt')}
              </a>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            disabled={isSubmitting}
            className="w-full"
          >
            {isSubmitting ? t('auth.login.submitting') : t('auth.login.submit')}
          </Button>
        </form>
      </div>

      <p className="text-center text-sm text-text-muted">
        {t('auth.login.noAccount')}{' '}
        <a
          href="/signup"
          onClick={e => {
            e.preventDefault();
            navigate('/signup');
          }}
          className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
        >
          {t('auth.login.createAccount')}
        </a>
      </p>
    </AuthLayout>
  );
};

export default LoginPage;
