import React, { useRef, useState } from 'react';
import { Button, Card, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useToast } from '../../context/ToastContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, PasswordStrengthHint, useAuthErrorMessage } from './AuthLayout';

export const ResetPasswordPage: React.FC = () => {
  const { status, resetPassword } = useAuth();
  const { t } = useLocale();
  const { showToast } = useToast();
  const { navigate } = useRouter();
  const errorText = useAuthErrorMessage();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setPasswordError('');
    setConfirmError('');
    setFormError('');

    if (password.length < 8 || password.length > 72) {
      setPasswordError(t('auth.validation.passwordLength'));
      passwordRef.current?.focus();
      return;
    }
    if (confirm !== password) {
      setConfirmError(t('auth.validation.passwordMismatch'));
      confirmRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await resetPassword(password);
      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      showToast(t('auth.reset.success'), 'success');
      navigate('/dashboard', { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.reset.title')}
      subtitle={t('auth.reset.subtitle')}
      formError={formError}
    >
      {status === 'anonymous' ? (
        <Card variant="cream" className="space-y-4 text-start">
          <p className="text-sm text-text-body leading-relaxed">{t('auth.reset.noSession')}</p>
          <Button
            variant="primary"
            size="md"
            onClick={() => navigate('/forgot-password')}
            className="w-full"
          >
            {t('auth.reset.requestNew')}
          </Button>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <PasswordInput
              ref={passwordRef}
              autoComplete="new-password"
              label={t('auth.reset.newPassword')}
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={passwordError}
              required
            />
            <PasswordStrengthHint password={password} />
          </div>

          <PasswordInput
            ref={confirmRef}
            autoComplete="new-password"
            label={t('auth.reset.confirmPassword')}
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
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
            {isSubmitting ? t('auth.reset.submitting') : t('auth.reset.submit')}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
};

export default ResetPasswordPage;
