import React, { useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Button, Card } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { useRouter } from '../../router/Router';
import { safeRedirect } from '../../utils/safeRedirect';
import { readInviteNext } from '../../utils/inviteIntent';
import { AuthLayout, useAuthErrorMessage } from './AuthLayout';

type ConfirmState = 'idle' | 'verifying' | 'expired';

export const AuthConfirmPage: React.FC = () => {
  const { status, verifyTokenHash } = useAuth();
  const { t } = useLocale();
  const { navigate, params } = useRouter();
  const errorText = useAuthErrorMessage();

  const tokenHash = (params.token_hash || '').trim();
  const rawType = (params.type || 'signup').trim();
  const type: 'signup' | 'recovery' | 'email' =
    rawType === 'recovery' ? 'recovery' : rawType === 'email' ? 'email' : 'signup';

  const [state, setState] = useState<ConfirmState>(() => (tokenHash ? 'idle' : 'expired'));
  const [formError, setFormError] = useState('');

  const handleConfirm = async () => {
    if (state === 'verifying' || !tokenHash) return;
    setFormError('');
    setState('verifying');

    const result = await verifyTokenHash(tokenHash, type);
    if (!result.success) {
      setFormError(errorText(result.error?.code, result.error?.retryAfterSeconds));
      setState('expired');
      return;
    }

    const fallback = type === 'recovery' ? '/reset-password' : '/dashboard';
    const inviteNext = type !== 'recovery' ? readInviteNext() : null;
    navigate(inviteNext || safeRedirect(result.next, fallback), { replace: true });
  };

  const alreadyConfirmed = status === 'authenticated' && type !== 'recovery';
  const confirmedNext = readInviteNext() || '/dashboard';

  return (
    <AuthLayout
      title={t('auth.confirm.title')}
      subtitle={
        type === 'recovery'
          ? t('auth.confirm.subtitleRecovery')
          : t('auth.confirm.subtitleSignup')
      }
      formError={formError}
    >
      {alreadyConfirmed ? (
        <Card variant="cream" className="space-y-4 text-start">
          <div className="flex items-start gap-2.5 text-success-text font-bold text-sm">
            <CheckCircle2 className="size-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('auth.confirm.alreadyConfirmedTitle')}</span>
          </div>
          <Button
            variant="primary"
            size="lg"
            onClick={() => navigate(confirmedNext, { replace: true })}
            className="w-full"
          >
            {t('auth.confirm.goToDashboard')}
          </Button>
        </Card>
      ) : state === 'expired' ? (
        <Card variant="cream" className="space-y-4 text-start">
          <div className="flex items-start gap-2.5 text-danger-text font-bold text-sm">
            <AlertCircle className="size-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('auth.confirm.invalidTitle')}</span>
          </div>
          <p className="text-sm text-text-body leading-relaxed">{t('auth.confirm.invalidBody')}</p>
          <Button
            variant="primary"
            size="lg"
            onClick={() => navigate(type === 'recovery' ? '/forgot-password' : '/verify-email')}
            className="w-full"
          >
            {type === 'recovery'
              ? t('auth.confirm.requestResetLink')
              : t('auth.confirm.requestSignupLink')}
          </Button>
          <p className="text-center text-sm text-text-muted pt-1">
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
        </Card>
      ) : (
        <Button
          variant="primary"
          size="lg"
          isLoading={state === 'verifying'}
          disabled={state === 'verifying'}
          onClick={handleConfirm}
          className="w-full"
        >
          {state === 'verifying' ? t('auth.confirm.verifying') : t('auth.confirm.continue')}
        </Button>
      )}
    </AuthLayout>
  );
};

export default AuthConfirmPage;
