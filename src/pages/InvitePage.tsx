import React, { useState } from 'react';
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState } from '../components/ui';
import { useLocale } from '../context/LocaleContext';
import { useRouter } from '../router/Router';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { clearInviteNext, rememberInviteNext } from '../utils/inviteIntent';

export const InvitePage: React.FC = () => {
  const { params, navigate } = useRouter();
  const { status, refresh } = useAuth();
  const { t } = useLocale();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const token = params.token || '';
  const next = `/invite?token=${encodeURIComponent(token)}`;

  React.useEffect(() => {
    if (token) rememberInviteNext(next);
  }, [next, token]);

  const accept = async () => {
    setBusy(true);
    setMessage('');
    try {
      const res = await apiFetch('/api/invitations/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.error?.code === 'email_not_confirmed' || data.code === 'email_not_confirmed') setMessage(t('invite.confirm'));
        else if (data.code === 'invitation_email_mismatch') setMessage(t('invite.mismatch'));
        else setMessage(t('invite.invalid'));
        return;
      }
      clearInviteNext();
      await refresh();
      window.location.assign('/dashboard');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-lg items-center px-4">
      <Card className="w-full">
        <CardHeader><CardTitle>{t('invite.title')}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {!token && <EmptyState title={t('invite.invalid')} />}
          {token && status === 'anonymous' && (
            <div className="flex flex-col gap-2">
              <Button onClick={() => navigate(`/login?next=${encodeURIComponent(next)}`)}>{t('invite.signIn')}</Button>
              <Button variant="outline" onClick={() => navigate(`/signup?intent=invite&next=${encodeURIComponent(next)}`)}>
                {t('invite.signUp')}
              </Button>
            </div>
          )}
          {token && status !== 'anonymous' && status !== 'loading' && (
            <Button onClick={() => void accept()} isLoading={busy}>{t('invite.accept')}</Button>
          )}
          {message && <p className="text-sm text-danger">{message}</p>}
        </CardContent>
      </Card>
    </div>
  );
};
