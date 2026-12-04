import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, PasswordInput, Select } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useToast } from '../../context/ToastContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, PasswordStrengthHint, useAuthErrorMessage } from './AuthLayout';
import { readInviteNext } from '../../utils/inviteIntent';

export const OnboardingPage: React.FC = () => {
  const { completeOnboarding } = useAuth();
  const { locale, t } = useLocale();
  const { showToast } = useToast();
  const { navigate } = useRouter();
  const errorText = useAuthErrorMessage();

  const [storeName, setStoreName] = useState('');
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
      subtitle={t('auth.onboarding.subtitle')}
      formError={formError}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
    </AuthLayout>
  );
};

export default OnboardingPage;
