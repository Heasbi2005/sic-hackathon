import React, { useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Badge, Button, Card, Checkbox, Input, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { getPlanByKey } from '../../config/plans';
import { rememberInviteNext } from '../../utils/inviteIntent';
import { safeRedirect } from '../../utils/safeRedirect';
import { AuthLayout, PasswordStrengthHint, useAuthErrorMessage } from './AuthLayout';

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

export const SignupPage: React.FC = () => {
  const { signup, googleEnabled } = useAuth();
  const { locale, t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const selectedPlan = getPlanByKey(params.plan);
  const inviteMode = params.intent === 'invite' || (params.next || '').startsWith('/invite');
  const googleNext = inviteMode && params.next ? safeRedirect(params.next, '/dashboard') : '/onboarding';

  const [storeName, setStoreName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);

  const [storeError, setStoreError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [termsError, setTermsError] = useState('');
  const [formError, setFormError] = useState('');
  const [existingAccountEmail, setExistingAccountEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const storeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  const buildLoginUrl = (prefillEmail?: string) => {
    const q = new URLSearchParams();
    if (prefillEmail) q.set('email', prefillEmail);
    if (inviteMode && params.next) q.set('next', safeRedirect(params.next, '/invite'));
    const qs = q.toString();
    return qs ? `/login?${qs}` : '/login';
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setStoreError('');
    setEmailError('');
    setPasswordError('');
    setTermsError('');
    setFormError('');
    setExistingAccountEmail('');

    const trimmedStore = storeName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!inviteMode && (!trimmedStore || trimmedStore.length > 150)) {
      setStoreError(t('auth.validation.storeRequired'));
      storeRef.current?.focus();
      return;
    }
    if (inviteMode) rememberInviteNext(params.next);
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }
    if (password.length < 8 || password.length > 72) {
      setPasswordError(t('auth.validation.passwordLength'));
      passwordRef.current?.focus();
      return;
    }
    if (!acceptTerms) {
      setTermsError(t('auth.validation.termsRequired'));
      termsRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signup({
        storeName: inviteMode ? '' : trimmedStore,
        fullName: fullName.trim() || undefined,
        email: trimmedEmail,
        password,
        acceptTerms,
        locale,
        intent: inviteMode ? 'invite' : undefined,
      });

      if (!result.success) {
        if (result.error?.code === 'account_exists') {
          setExistingAccountEmail(trimmedEmail);
          setEmailError(t('auth.error.account_exists'));
          emailRef.current?.focus();
          return;
        }
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }

      if (result.needsConfirmation) {
        const verifyParams = new URLSearchParams({
          email: trimmedEmail,
          sent: result.emailSent === false ? '0' : '1',
        });
        if (result.existingUnconfirmed) verifyParams.set('pending', '1');
        if (result.retryAfterSeconds) verifyParams.set('cooldown', String(result.retryAfterSeconds));
        navigate(`/verify-email?${verifyParams.toString()}`, { replace: true });
        return;
      }

      if (inviteMode && params.next && params.next.startsWith('/invite')) {
        navigate(safeRedirect(params.next, '/invite'), { replace: true });
        return;
      }

      navigate('/dashboard', { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.signup.title')}
      subtitle={t('auth.signup.subtitle')}
      formError={formError}
    >
      {selectedPlan && (
        <div className="rounded-lg border border-border-default bg-surface-cream p-3 text-xs text-text-body flex flex-wrap items-center gap-2">
          <span>{t('auth.signup.planNoticePrefix')}</span>
          <Badge variant="brand">{selectedPlan.displayName[locale]}</Badge>
          <span className="text-text-muted">{t('auth.signup.planNoticeSuffix')}</span>
        </div>
      )}

      {existingAccountEmail && (
        <Card variant="cream" className="space-y-3 text-start border-warning/40">
          <div className="flex items-start gap-2.5 text-text-heading font-bold text-sm">
            <AlertCircle className="size-4.5 shrink-0 text-warning-text mt-0.5" aria-hidden="true" />
            <span>{t('auth.signup.existingAccountTitle')}</span>
          </div>
          <p className="text-xs text-text-body leading-relaxed">
            {t('auth.signup.existingAccountBody')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate(buildLoginUrl(existingAccountEmail))}
            >
              {t('auth.signup.signIn')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(`/forgot-password?email=${encodeURIComponent(existingAccountEmail)}`)}
            >
              {t('auth.signup.resetPasswordLink')}
            </Button>
          </div>
        </Card>
      )}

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

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {!inviteMode && (
            <Input
              ref={storeRef}
              type="text"
              autoComplete="organization"
              maxLength={150}
              label={t('auth.signup.storeName')}
              placeholder={t('auth.signup.storePlaceholder')}
              value={storeName}
              onChange={e => setStoreName(e.target.value)}
              error={storeError}
              required
            />
          )}

          <Input
            type="text"
            autoComplete="name"
            maxLength={150}
            label={t('auth.signup.fullName')}
            placeholder={t('auth.signup.fullNamePlaceholder')}
            value={fullName}
            onChange={e => setFullName(e.target.value)}
          />

          <Input
            ref={emailRef}
            type="email"
            dir="ltr"
            inputMode="email"
            autoComplete="email"
            label={t('auth.signup.email')}
            value={email}
            onChange={e => {
              setEmail(e.target.value);
              if (existingAccountEmail) setExistingAccountEmail('');
            }}
            error={emailError}
            className="ltr-isolate text-start"
            required
          />

          <div className="space-y-2">
            <PasswordInput
              ref={passwordRef}
              autoComplete="new-password"
              label={t('auth.signup.password')}
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={passwordError}
              required
            />
            <PasswordStrengthHint password={password} />
          </div>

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
            {isSubmitting ? t('auth.signup.submitting') : t('auth.signup.submit')}
          </Button>
        </form>
      </div>

      <p className="text-center text-sm text-text-muted">
        {t('auth.signup.hasAccount')}{' '}
        <a
          href={buildLoginUrl(existingAccountEmail || undefined)}
          onClick={e => {
            e.preventDefault();
            navigate(buildLoginUrl(existingAccountEmail || undefined));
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
