import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useLocale } from '../../context/LocaleContext';
import { apiFetch } from '../../services/api';

type Role = 'owner' | 'admin' | 'staff' | 'viewer';

interface Member {
  userId: string;
  email: string;
  role: Role;
}

interface Invitation {
  id: string;
  email: string;
  role: Role;
  token: string | null;
  status: 'pending' | 'expired' | 'accepted';
}

const ROLES: Role[] = ['owner', 'admin', 'staff', 'viewer'];

export const TeamPanel: React.FC = () => {
  const { currentUser } = useAuth();
  const { t } = useLocale();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('staff');
  const [error, setError] = useState('');
  const [invitePath, setInvitePath] = useState('');
  const [loading, setLoading] = useState(true);

  const roleLabel = (value: Role) => {
    if (value === 'owner') return t('team.roleOwner');
    if (value === 'admin') return t('team.roleAdmin');
    if (value === 'staff') return t('team.roleStaff');
    return t('team.roleViewer');
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/team');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || data.code || t('dash.error'));
        return;
      }
      setMembers(data.members || []);
      setInvitations(data.invitations || []);
    } catch {
      setError(t('dash.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setInvitePath('');
    const res = await apiFetch('/api/team/invitations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'plan_limit_reached') setError(data.error || t('team.limit'));
      else if (data.code === 'already_member') setError(t('team.alreadyMember'));
      else setError(data.error || data.code || t('dash.error'));
      return;
    }
    setInvitePath(data.invitePath || '');
    setEmail('');
    await load();
  };

  const copyLink = async (path: string) => {
    const url = new URL(path, window.location.origin).toString();
    await navigator.clipboard.writeText(url);
  };

  const mutate = async (path: string, method: string, body?: unknown) => {
    setError('');
    const res = await apiFetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'last_owner') setError(t('team.lastOwner'));
      else if (data.code === 'self') setError(t('team.selfRole'));
      else setError(data.error || data.code || t('dash.error'));
      return;
    }
    if (data.invitePath) setInvitePath(data.invitePath);
    await load();
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('team.invite')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-text-muted">{t('team.noMailer')}</p>
          <form onSubmit={invite} className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <Input label={t('team.email')} type="email" value={email} onChange={event => setEmail(event.target.value)} required />
            <Select label={t('team.role')} value={role} onChange={event => setRole(event.target.value as Role)}>
              {ROLES.filter(item => item !== 'owner' || currentUser?.tenantRole === 'owner').map(item => (
                <option key={item} value={item}>{roleLabel(item)}</option>
              ))}
            </Select>
            <Button type="submit">{t('team.invite')}</Button>
          </form>
          {invitePath && (
            <Button variant="outline" onClick={() => void copyLink(invitePath)}>{t('team.copyLink')}</Button>
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('team.members')}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {loading && <p className="text-sm text-text-muted">{t('app.loading')}</p>}
          {members.map(member => (
            <div key={member.userId} className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default py-2">
              <span className="text-sm text-text-heading ltr-isolate">{member.email}</span>
              <div className="flex items-center gap-2">
                <Select
                  aria-label={t('team.changeRole')}
                  value={member.role}
                  disabled={member.userId === currentUser?.id}
                  onChange={event => void mutate(`/api/team/members/${member.userId}`, 'POST', { role: event.target.value })}
                >
                  {ROLES.map(item => <option key={item} value={item}>{roleLabel(item)}</option>)}
                </Select>
                <Button variant="danger" size="sm" onClick={() => void mutate(`/api/team/members/${member.userId}`, 'DELETE')}>
                  {t('team.remove')}
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('team.invitations')}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {invitations.map(invitation => (
            <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default py-2">
              <div>
                <p className="text-sm text-text-heading ltr-isolate">{invitation.email}</p>
                <p className="text-xs text-text-muted">{roleLabel(invitation.role)} · {t(`team.${invitation.status}`)}</p>
              </div>
              {invitation.status === 'pending' && (
                <div className="flex gap-2">
                  {invitation.token && (
                    <Button variant="outline" size="sm" onClick={() => void copyLink(`/invite?token=${invitation.token}`)}>
                      {t('team.copyLink')}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => void mutate(`/api/team/invitations/${invitation.id}/resend`, 'POST')}>
                    {t('team.resend')}
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void mutate(`/api/team/invitations/${invitation.id}`, 'DELETE')}>
                    {t('team.revoke')}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};
