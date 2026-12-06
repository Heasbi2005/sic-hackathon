import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button, Card, Input } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const ForgotPasswordPage: React.FC = () => {
  const { requestPasswordReset } = useAuth();
  const { t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const [email, setEmail] = useState(() => (params.email || '').trim().toLowerCase());
  const [emailError, setEmailError] = useState('');
  const [formError, setFormError] = useState('');
  const [sent, setSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (params.email) {
      setEmail(params.email.trim().toLowerCase());
    }
  }, [params.email]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setEmailError('');
    setFormError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setEmailError(t('auth.validation.emailRequired'));
      emailRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await requestPasswordReset(trimmedEmail);
      if (!result.success) {
        setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
        return;
      }
      setSent(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={t('auth.forgot.title')}
      subtitle={t('auth.forgot.subtitle')}
      formError={formError}
    >
      {sent ? (
        <Card variant="cream" className="space-y-3 text-start">
          <div className="flex items-center gap-2 text-success-text font-bold text-sm">
            <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
            <span>{t('auth.forgot.sentTitle')}</span>
          </div>
          <p className="text-sm text-text-body leading-relaxed">{t('auth.forgot.sentBody')}</p>
        </Card>
      ) : (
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

          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            disabled={isSubmitting}
            className="w-full"
          >
            {isSubmitting ? t('auth.forgot.submitting') : t('auth.forgot.submit')}
          </Button>
        </form>
      )}

      <p className="text-center text-sm text-text-muted">
        <a
          href="/login"
          onClick={e => {
            e.preventDefault();
            navigate('/login');
          }}
          className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
        >
          {t('auth.forgot.backToLogin')}
        </a>
      </p>
    </AuthLayout>
  );
};

export default ForgotPasswordPage;
