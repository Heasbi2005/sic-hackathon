import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { Button, Card, Input } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';
import { readInviteNext } from '../../utils/inviteIntent';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const OTP_RE = /^[A-Za-z0-9]{6,12}$/;

export const VerifyEmailPage: React.FC = () => {
  const { resendConfirmation, verifyOtpCode } = useAuth();
  const { t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const [email, setEmail] = useState(() => (params.email || '').trim().toLowerCase());
  const [otpCode, setOtpCode] = useState('');
  const [emailError, setEmailError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [formError, setFormError] = useState('');
  const [resent, setResent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);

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

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isVerifying) return;

    setEmailError('');
    setOtpError('');
    setFormError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }

    const cleanOtp = otpCode.replace(/[\s-]+/g, '').trim();
    if (!OTP_RE.test(cleanOtp)) {
      setOtpError(t('auth.validation.otpRequired'));
      otpRef.current?.focus();
      return;
    }

    setIsVerifying(true);
    try {
      const result = await verifyOtpCode({
        email: trimmedEmail,
        token: cleanOtp,
        type: 'signup',
      });
      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      const inviteNext = readInviteNext();
      if (inviteNext) {
        navigate(inviteNext, { replace: true });
        return;
      }
      navigate(result.needsOnboarding ? '/onboarding?source=otp' : '/dashboard', { replace: true });
    } finally {
      setIsVerifying(false);
    }
  };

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
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      setResent(true);
      setCooldown(60);
    } finally {
      setIsSubmitting(false);
    }
  };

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
        {resent && (
          <div className="flex items-start gap-2 text-xs font-semibold text-success-text">
            <CheckCircle2 className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('auth.verify.resent')}</span>
          </div>
        )}
      </Card>

      <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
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

        <Input
          ref={otpRef}
          type="text"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          label={t('auth.otp.codeLabel')}
          placeholder="123456"
          value={otpCode}
          onChange={e => setOtpCode(e.target.value)}
          error={otpError}
          className="ltr-isolate text-center font-mono text-lg tracking-[0.3em]"
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isVerifying}
          disabled={isVerifying}
          className="w-full"
        >
          {isVerifying ? t('auth.otp.verifying') : t('auth.otp.verify')}
        </Button>
      </form>

      <form onSubmit={handleResend} noValidate>
        <Button
          type="submit"
          variant="outline"
          size="md"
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

      <p className="text-center text-sm text-text-muted">
        <a
          href="/login"
          onClick={e => {
            e.preventDefault();
            navigate('/login');
          }}
          className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
        >
          {t('auth.verify.backToLogin')}
        </a>
      </p>
    </AuthLayout>
  );
};

export default VerifyEmailPage;
