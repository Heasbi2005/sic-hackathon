import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button, Card, Input, PasswordInput, Select } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useToast } from '../../context/ToastContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, PasswordStrengthHint, useAuthErrorMessage } from './AuthLayout';
import { readInviteNext } from '../../utils/inviteIntent';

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

export const OnboardingPage: React.FC = () => {
  const { currentUser, googleEnabled, completeOnboarding } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const { navigate } = useRouter();
  const errorText = useAuthErrorMessage();

  const [storeName, setStoreName] = useState('');
  const [fullName, setFullName] = useState(() => {
    const emailPrefix = (currentUser?.email || '').split('@')[0];
    if (currentUser?.fullName && currentUser.fullName !== currentUser.email && currentUser.fullName !== emailPrefix) {
      return currentUser.fullName;
    }
    return '';
  });
  const [currency, setCurrency] = useState('EGP');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [storeError, setStoreError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const storeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const next = readInviteNext();
    if (next) navigate(next, { replace: true });
  }, [navigate]);

  const currencyOptions = [
    { value: 'EGP', label: locale === 'ar' ? 'جنيه مصري (EGP)' : 'Egyptian Pound (EGP)' },
    { value: 'SAR', label: locale === 'ar' ? 'ريال سعودي (SAR)' : 'Saudi Riyal (SAR)' },
    { value: 'AED', label: locale === 'ar' ? 'درهم إماراتي (AED)' : 'UAE Dirham (AED)' },
    { value: 'USD', label: locale === 'ar' ? 'دولار أمريكي (USD)' : 'US Dollar (USD)' },
  ];

  const showGoogleOption = googleEnabled && currentUser?.authProvider !== 'google';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setStoreError('');
    setPasswordError('');
    setConfirmError('');
    setFormError('');

    const trimmedStore = storeName.trim();
    if (!trimmedStore || trimmedStore.length > 150) {
      setStoreError(t('auth.validation.storeRequired'));
      storeRef.current?.focus();
      return;
    }
    if (password.length < 8 || password.length > 72) {
      setPasswordError(t('auth.validation.passwordLength'));
      passwordRef.current?.focus();
      return;
    }
    if (confirmPassword !== password) {
      setConfirmError(t('auth.validation.passwordMismatch'));
      confirmRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await completeOnboarding({
        storeName: trimmedStore,
        currency,
        fullName: fullName.trim() || undefined,
        password,
      });
      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      showToast(t('auth.onboarding.success'), 'success');
      navigate('/dashboard', { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.onboarding.title')}
      subtitle={showGoogleOption ? t('auth.onboarding.subtitleAfterOtp') : t('auth.onboarding.subtitle')}
      formError={formError}
    >
      <div className="space-y-4">
        {currentUser?.email && (
          <Card variant="cream" className="flex items-center gap-2.5 text-start">
            <CheckCircle2 className="size-4.5 shrink-0 text-success-text" aria-hidden="true" />
            <div className="min-w-0 text-xs">
              <p className="font-semibold text-text-heading">{t('auth.onboarding.verifiedEmailLabel')}</p>
              <p className="ltr-isolate truncate text-text-muted">{currentUser.email}</p>
            </div>
          </Card>
        )}

        {showGoogleOption && (
          <>
            <a
              href="/api/auth/google?next=%2Fdashboard"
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
          {currentUser?.email && (
            <Input
              type="email"
              dir="ltr"
              label={t('auth.signup.email')}
              value={currentUser.email}
              readOnly
              disabled
              className="ltr-isolate text-start bg-surface-muted"
            />
          )}

          <Input
            ref={storeRef}
            type="text"
            autoComplete="organization"
            maxLength={150}
            label={t('auth.onboarding.storeName')}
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

          <Select
            label={t('auth.onboarding.currency')}
            value={currency}
            onChange={e => setCurrency(e.target.value)}
          >
            {currencyOptions.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>

          <div className="space-y-2">
            <PasswordInput
              ref={passwordRef}
              autoComplete="new-password"
              label={t('auth.onboarding.password')}
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={passwordError}
              required
            />
            <p className="text-xs text-text-muted leading-relaxed">
              {t('auth.onboarding.passwordHint')}
            </p>
            <PasswordStrengthHint password={password} />
          </div>

          <PasswordInput
            ref={confirmRef}
            autoComplete="new-password"
            label={t('auth.onboarding.confirmPassword')}
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            error={confirmError}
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
            {isSubmitting ? t('auth.onboarding.submitting') : t('auth.onboarding.submit')}
          </Button>
        </form>
      </div>
    </AuthLayout>
  );
};

export default OnboardingPage;
