import React, { useRef, useState } from 'react';
import { Badge, Button, Checkbox, Input, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { getPlanByKey } from '../../config/plans';
import { AuthLayout, PasswordStrengthHint, useAuthErrorMessage } from './AuthLayout';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const SignupPage: React.FC = () => {
  const { signup } = useAuth();
  const { locale, t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const selectedPlan = getPlanByKey(params.plan);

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
  const [isSubmitting, setIsSubmitting] = useState(false);

  const storeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setStoreError('');
    setEmailError('');
    setPasswordError('');
    setTermsError('');
    setFormError('');

    const trimmedStore = storeName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedStore || trimmedStore.length > 150) {
      setStoreError(t('auth.validation.storeRequired'));
      storeRef.current?.focus();
      return;
    }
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
        storeName: trimmedStore,
        fullName: fullName.trim() || undefined,
        email: trimmedEmail,
        password,
        acceptTerms,
        locale,
      });

      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }

      if (result.needsConfirmation) {
        navigate(`/verify-email?email=${encodeURIComponent(trimmedEmail)}`, { replace: true });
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

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
          onChange={e => setEmail(e.target.value)}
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
