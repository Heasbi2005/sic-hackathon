import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { Badge, Button, Card, Checkbox, Input } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { getPlanByKey } from '../../config/plans';
import { rememberInviteNext } from '../../utils/inviteIntent';
import { safeRedirect } from '../../utils/safeRedirect';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const OTP_RE = /^[A-Za-z0-9]{6,12}$/;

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

type SignupStep = 'email' | 'otp';

export const SignupPage: React.FC = () => {
  const { sendSignupOtp, verifyOtpCode, googleEnabled } = useAuth();
  const { locale, t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const selectedPlan = getPlanByKey(params.plan);
  const inviteMode = params.intent === 'invite' || (params.next || '').startsWith('/invite');
  const googleNext = inviteMode && params.next ? safeRedirect(params.next, '/dashboard') : '/dashboard';

  const [step, setStep] = useState<SignupStep>('email');
  const [email, setEmail] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);

  const [emailError, setEmailError] = useState('');
  const [termsError, setTermsError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (step === 'otp') {
      otpRef.current?.focus();
    }
  }, [step]);

  const handleSendOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setEmailError('');
    setTermsError('');
    setFormError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }
    if (!acceptTerms) {
      setTermsError(t('auth.validation.termsRequired'));
      termsRef.current?.focus();
      return;
    }
    if (inviteMode) rememberInviteNext(params.next);

    setIsSubmitting(true);
    try {
      const result = await sendSignupOtp({
        email: trimmedEmail,
        acceptTerms: true,
        locale,
        intent: inviteMode ? 'invite' : undefined,
      });

      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }

      setEmail(trimmedEmail);
      setOtpCode('');
      setOtpError('');
      setResent(false);
      setCooldown(60);
      setStep('otp');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setOtpError('');
    setFormError('');

    const cleanOtp = otpCode.replace(/[\s-]+/g, '').trim();
    if (!OTP_RE.test(cleanOtp)) {
      setOtpError(t('auth.validation.otpRequired'));
      otpRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await verifyOtpCode({
        email: email.trim().toLowerCase(),
        token: cleanOtp,
        type: 'email',
      });

      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }

      if (inviteMode && params.next && params.next.startsWith('/invite')) {
        navigate(safeRedirect(params.next, '/invite'), { replace: true });
        return;
      }

      if (result.needsOnboarding) {
        navigate('/onboarding?source=otp', { replace: true });
        return;
      }

      navigate('/dashboard', { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (isResending || cooldown > 0) return;
    setFormError('');
    setResent(false);
    setIsResending(true);
    try {
      const result = await sendSignupOtp({
        email: email.trim().toLowerCase(),
        acceptTerms: true,
        locale,
        intent: inviteMode ? 'invite' : undefined,
      });
      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      setResent(true);
      setCooldown(60);
    } finally {
      setIsResending(false);
    }
  };

  return (
    <AuthLayout
      title={step === 'otp' ? t('auth.otp.title') : t('auth.signup.title')}
      subtitle={step === 'otp' ? t('auth.otp.subtitle') : t('auth.signup.subtitle')}
      formError={formError}
    >
      {selectedPlan && (
        <div className="rounded-lg border border-border-default bg-surface-cream p-3 text-xs text-text-body flex flex-wrap items-center gap-2">
          <span>{t('auth.signup.planNoticePrefix')}</span>
          <Badge variant="brand">{selectedPlan.displayName[locale]}</Badge>
          <span className="text-text-muted">{t('auth.signup.planNoticeSuffix')}</span>
        </div>
      )}

      {step === 'email' ? (
        <div className="space-y-4">
          {googleEnabled && (
            <>
              <a
                href={`/api/auth/google?next=${encodeURIComponent(googleNext)}`}
                onClick={() => {
                  if (inviteMode) rememberInviteNext(params.next);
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

          <form onSubmit={handleSendOtp} noValidate className="space-y-4">
            <Input
              ref={emailRef}
              type="email"
              dir="ltr"
              inputMode="email"
              autoComplete="email"
              label={t('auth.signup.email')}
              value={email}
              onChange={e => setEmail(e.target.value)}
              error={emailError}
              className="ltr-isolate text-start"
              required
            />

            <Checkbox
              ref={termsRef}
              checked={acceptTerms}
              onChange={e => setAcceptTerms(e.target.checked)}
              error={termsError}
              label={
                <span className="text-xs text-text-body leading-relaxed">
                  {t('auth.signup.termsPrefix')}{' '}
                  <a
                    href="/terms"
                    onClick={e => {
                      e.preventDefault();
                      navigate('/terms');
                    }}
                    className="font-semibold text-brand-600 hover:underline"
                  >
                    {t('auth.signup.termsLink')}
                  </a>{' '}
                  {t('auth.signup.and')}{' '}
                  <a
                    href="/privacy"
                    onClick={e => {
                      e.preventDefault();
                      navigate('/privacy');
                    }}
                    className="font-semibold text-brand-600 hover:underline"
                  >
                    {t('auth.signup.privacyLink')}
                  </a>
                </span>
              }
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="w-full"
            >
              {isSubmitting ? t('auth.otp.sending') : t('auth.otp.sendCode')}
            </Button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <Card variant="cream" className="space-y-2.5 text-start">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-text-heading font-semibold text-sm min-w-0">
                <Mail className="size-4.5 text-brand-600 shrink-0" aria-hidden="true" />
                <span className="ltr-isolate truncate">{email}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setOtpError('');
                  setStep('email');
                }}
                className="text-xs font-semibold text-brand-600 hover:underline shrink-0"
              >
                {t('auth.otp.changeEmail')}
              </button>
            </div>
            {resent && (
              <div className="flex items-start gap-2 text-xs font-semibold text-success-text">
                <CheckCircle2 className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('auth.otp.resent')}</span>
              </div>
            )}
          </Card>

          <form onSubmit={handleVerifyOtp} noValidate className="space-y-4">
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
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="w-full"
            >
              {isSubmitting ? t('auth.otp.verifying') : t('auth.otp.verify')}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="md"
              isLoading={isResending}
              disabled={isResending || cooldown > 0}
              onClick={handleResendOtp}
              className="w-full"
            >
              {isResending ? (
                t('auth.verify.resending')
              ) : cooldown > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <span>{t('auth.verify.cooldown')}</span>
                  <span className="ltr-isolate">{cooldown}</span>
                  <span>{t('auth.verify.seconds')}</span>
                </span>
              ) : (
                t('auth.otp.resend')
              )}
            </Button>
          </form>
        </div>
      )}

      <p className="text-center text-sm text-text-muted">
        {t('auth.signup.hasAccount')}{' '}
        <a
          href="/login"
          onClick={e => {
            e.preventDefault();
            navigate('/login');
          }}
          className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
        >
          {t('auth.signup.signIn')}
        </a>
      </p>
    </AuthLayout>
  );
};

export default SignupPage;
