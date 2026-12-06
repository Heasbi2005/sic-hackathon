import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { Button, Card, Input } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function initialCooldownFromParams(params: Record<string, string>): number {
  const explicit = Number.parseInt(params.cooldown || '', 10);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.min(explicit, 120);
  }
  if (params.sent === '1') {
    return 60;
  }
  return 0;
}

export const VerifyEmailPage: React.FC = () => {
  const { resendConfirmation } = useAuth();
  const { t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const isPendingExisting = params.pending === '1';
  const wasThrottled = params.sent === '0';

  const [email, setEmail] = useState(() => (params.email || '').trim().toLowerCase());
  const [emailError, setEmailError] = useState('');
  const [formError, setFormError] = useState('');
  const [resent, setResent] = useState(false);
  const [cooldown, setCooldown] = useState(() => initialCooldownFromParams(params));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (params.email) {
      setEmail(params.email.trim().toLowerCase());
    }
  }, [params.email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleResend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || cooldown > 0) return;

    setEmailError('');
    setFormError('');
    setResent(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await resendConfirmation(trimmedEmail);
      if (!result.success) {
        if (result.error?.code === 'rate_limited') {
          setCooldown(result.error.retryAfterSeconds || 60);
        }
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      setResent(true);
      setCooldown(60);
    } finally {
      setIsSubmitting(false);
    }
  };

  const loginUrl = email ? `/login?email=${encodeURIComponent(email)}` : '/login';

  return (
    <AuthLayout
      title={t('auth.verify.title')}
      subtitle={t('auth.verify.subtitle')}
      formError={formError}
    >
      <Card variant="cream" className="space-y-3 text-start">
        <div className="flex items-center gap-2.5 text-text-heading font-semibold text-sm">
          <Mail className="size-4.5 text-brand-600 shrink-0" aria-hidden="true" />
          <span className="ltr-isolate truncate">{email || '—'}</span>
        </div>
        {isPendingExisting && !resent && (
          <div className="flex items-start gap-2 text-xs font-medium text-warning-text">
            <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">
              {wasThrottled ? t('auth.verify.throttledNotice') : t('auth.verify.pendingNotice')}
            </span>
          </div>
        )}
        {resent && (
          <div className="flex items-start gap-2 text-xs font-semibold text-success-text">
            <CheckCircle2 className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('auth.verify.resent')}</span>
          </div>
        )}
        <p className="text-xs text-text-muted leading-relaxed">
          {t('auth.verify.spamHint')}
        </p>
      </Card>

      <form onSubmit={handleResend} noValidate className="space-y-4">
        {!params.email && (
          <Input
            ref={emailRef}
            type="email"
            dir="ltr"
            inputMode="email"
            autoComplete="email"
            label={t('auth.verify.emailLabel')}
            value={email}
            onChange={e => setEmail(e.target.value)}
            error={emailError}
            className="ltr-isolate text-start"
            required
          />
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isSubmitting}
          disabled={isSubmitting || cooldown > 0}
          className="w-full"
        >
          {isSubmitting ? (
            t('auth.verify.resending')
          ) : cooldown > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <span>{t('auth.verify.cooldown')}</span>
              <span className="ltr-isolate">{cooldown}</span>
              <span>{t('auth.verify.seconds')}</span>
            </span>
          ) : (
            t('auth.verify.resend')
          )}
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-center gap-4 text-sm text-text-muted">
        <a
          href={loginUrl}
          onClick={e => {
            e.preventDefault();
            navigate(loginUrl);
          }}
          className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
        >
          {t('auth.verify.backToLogin')}
        </a>
        <span aria-hidden="true">•</span>
        <a
          href="/signup"
          onClick={e => {
            e.preventDefault();
            navigate('/signup');
          }}
          className="font-medium text-text-body hover:text-text-heading hover:underline"
        >
          {t('auth.verify.useAnotherEmail')}
        </a>
      </div>
    </AuthLayout>
  );
};

export default VerifyEmailPage;
