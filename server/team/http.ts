import type { AuthedCtx, Ctx } from '../supabase/auth';
import {
  authErrorResponse,
  canManage,
  cookie,
  json,
  parseCookies,
  readBody,
  resolveUser,
  userClient,
} from '../supabase/auth';
import { isValidEmail } from '../supabase/auth';
import {
  countInvoicesInMonth,
  decideLimit,
  isPlanEnforcementEnabled,
  monthKey,
  planLimitMessage,
  withTenantLock,
} from '../entitlements/entitlements';
import { loadStore } from '../supabase/store';
import {
  assignableRoles,
  canChangeRole,
  canRemoveMember,
  isTenantRole,
  isUuid,
  pickWorkspace,
  type TenantRole,
} from './policy';

const TENANT_MAX_AGE = 60 * 60 * 24 * 30;
const INVITES_PER_HOUR = 10;

function localeOf(user: { user_metadata?: Record<string, unknown> }): 'ar' | 'en' {
  return user.user_metadata?.locale === 'en' ? 'en' : 'ar';
}

function setTenantCookie(ctx: Ctx, tenantId: string) {
  ctx.setCookies.push(cookie('sb_tenant', tenantId, TENANT_MAX_AGE, ctx.secure));
}

async function loadWorkspaces(ctx: AuthedCtx) {
  const { data, error } = await ctx.db
    .from('tenant_members')
    .select('role, tenants ( id, name )')
    .eq('user_id', ctx.user.id);
  if (error) throw error;
  return (data || [])
    .map((row: any) => ({
      id: String(row.tenants?.id || ''),
      name: String(row.tenants?.name || ''),
      role: row.role as TenantRole,
    }))
    .filter(row => row.id);
}

async function loadPlan(ctx: AuthedCtx): Promise<{ plan: string; timezone: string }> {
  const { data, error } = await ctx.db
    .from('tenants')
    .select('plan, timezone')
    .eq('id', ctx.tenant.id)
    .maybeSingle();
  if (error) throw error;
  return {
    plan: String(data?.plan || 'starter'),
    timezone: String(data?.timezone || 'Africa/Cairo'),
  };
}

async function seatUsage(ctx: AuthedCtx) {
  const { data: members, error: memberError } = await ctx.db.rpc('list_tenant_members', { p_tenant_id: ctx.tenant.id });
  if (memberError) throw memberError;
  let pending: any[] = [];
  if (canManage(ctx.role)) {
    const { data: invites, error: inviteError } = await ctx.db
      .from('tenant_invitations')
      .select('id, accepted_at, expires_at')
      .eq('tenant_id', ctx.tenant.id);
    if (inviteError) throw inviteError;
    const now = Date.now();
    pending = (invites || []).filter((row: any) => !row.accepted_at && new Date(row.expires_at).getTime() > now);
  }
  return {
    members: (members || []).length,
    pendingInvitations: pending.length,
    seatsUsed: (members || []).length + pending.length,
    memberRows: members || [],
  };
}

export async function acceptInvitation(ctx: Ctx): Promise<Response> {
  const resolved = await resolveUser(ctx);
  if (!resolved) return authErrorResponse('unauthenticated', 401);
  if (!resolved.user.email_confirmed_at) return authErrorResponse('email_not_confirmed', 403);
  const body = await readBody(ctx.request);
  if (body instanceof Response) return body;
  if (!isUuid(body.token)) return json({ success: false, code: 'invitation_invalid' }, 400);
  const db = userClient(ctx.env, resolved.accessToken);
  const { data, error } = await db.rpc('accept_invitation', { p_token: body.token });
  if (error || !data) {
    const message = String(error?.message || '');
    const code = /another email/i.test(message) ? 'invitation_email_mismatch' : 'invitation_invalid';
    return json({ success: false, code }, code === 'invitation_email_mismatch' ? 403 : 404);
  }
  setTenantCookie(ctx, String(data));
  return json({ success: true, tenantId: data });
}

export async function handleSaaS(ctx: AuthedCtx, body: any): Promise<Response | null> {
  const { path, method } = ctx;

  if (path === '/api/workspaces' && method === 'GET') {
    const rows = await loadWorkspaces(ctx);
    return json({
      workspaces: rows.map(row => ({ ...row, current: row.id === ctx.tenant.id })),
    });
  }

  if (path === '/api/workspaces/switch' && method === 'POST') {
    if (!isUuid(body.tenantId)) return json({ success: false, code: 'invalid_input' }, 400);
    const rows = await loadWorkspaces(ctx);
    const chosen = pickWorkspace(rows, body.tenantId);
    if (!chosen) return json({ success: false, code: 'forbidden' }, 403);
    setTenantCookie(ctx, chosen.id);
    return json({ success: true, tenantId: chosen.id });
  }

  if (path === '/api/account/locale' && method === 'POST') {
    const locale = body.locale === 'en' || body.locale === 'ar' ? body.locale : null;
    if (!locale) return json({ success: false, code: 'invalid_input' }, 400);
    const token = parseCookies(ctx.request).sb_access_token;
    if (!token || !ctx.env.SUPABASE_URL || !ctx.env.SUPABASE_PUBLISHABLE_KEY) {
      return authErrorResponse('unauthenticated', 401);
    }
    const response = await fetch(`${ctx.env.SUPABASE_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: ctx.env.SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ data: { locale } }),
    });
    if (!response.ok) return json({ success: false, code: 'server_error' }, 502);
    return json({ success: true, locale });
  }

  if (path === '/api/billing/usage' && method === 'GET') {
    const plan = await loadPlan(ctx);
    const seats = await seatUsage(ctx);
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const month = monthKey(new Date(), plan.timezone);
    const invoicesThisMonth = countInvoicesInMonth(loaded.data, month, plan.timezone);
    const userDecision = decideLimit(plan.plan, 'users', seats.seatsUsed);
    const invoiceDecision = decideLimit(plan.plan, 'invoices', invoicesThisMonth);
    return json({
      plan: plan.plan,
      enforcementEnabled: isPlanEnforcementEnabled(ctx.env),
      users: { used: seats.seatsUsed, members: seats.members, pendingInvitations: seats.pendingInvitations, limit: userDecision.limit },
      invoices: { used: invoicesThisMonth, limit: invoiceDecision.limit, month },
    });
  }

  if (path === '/api/team' && method === 'GET') {
    if (!canManage(ctx.role)) return json({ success: false, code: 'forbidden' }, 403);
    const seats = await seatUsage(ctx);
    const { data: invites, error } = await ctx.db
      .from('tenant_invitations')
      .select('id, email, role, token, expires_at, accepted_at, created_at')
      .eq('tenant_id', ctx.tenant.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    const now = Date.now();
    return json({
      members: (seats.memberRows as any[]).map(member => ({
        userId: member.user_id,
        email: member.email,
        role: member.role,
        joinedAt: member.joined_at,
      })),
      invitations: (invites || []).map((row: any) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        token: row.accepted_at ? null : row.token,
        expiresAt: row.expires_at,
        acceptedAt: row.accepted_at,
        status: row.accepted_at
          ? 'accepted'
          : new Date(row.expires_at).getTime() <= now
            ? 'expired'
            : 'pending',
      })),
      canManage: canManage(ctx.role),
    });
  }

  const inviteMatch = path.match(/^\/api\/team\/invitations\/([^/]+)(?:\/(resend))?$/);

  if (path === '/api/team/invitations' && method === 'POST') {
    if (!canManage(ctx.role)) return json({ success: false, code: 'forbidden' }, 403);
    const email = String(body.email || '').trim().toLowerCase();
    if (!isValidEmail(email) || !isTenantRole(body.role) || !assignableRoles(ctx.role).includes(body.role)) {
      return json({ success: false, code: 'invalid_input' }, 400);
    }
    return withTenantLock(ctx.tenant.id, async () => {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count, error: rateError } = await ctx.db
        .from('tenant_invitations')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenant.id)
        .eq('invited_by', ctx.user.id)
        .gte('created_at', since);
      if (rateError) throw rateError;
      if ((count || 0) >= INVITES_PER_HOUR) {
        return json({ success: false, code: 'rate_limited' }, 429);
      }
      const seats = await seatUsage(ctx);
      const members = seats.memberRows as Array<{ email?: string }>;
      if (members.some(member => String(member.email || '').toLowerCase() === email)) {
        return json({ success: false, code: 'already_member' }, 409);
      }
      if (isPlanEnforcementEnabled(ctx.env)) {
        const plan = await loadPlan(ctx);
        const decision = decideLimit(plan.plan, 'users', seats.seatsUsed);
        if (!decision.allowed) {
          return json({
            success: false,
            code: 'plan_limit_reached',
            resource: 'users',
            error: planLimitMessage(localeOf(ctx.user), 'users'),
          }, 403);
        }
      }
      const { data, error } = await ctx.db
        .from('tenant_invitations')
        .insert({ tenant_id: ctx.tenant.id, email, role: body.role })
        .select('id, token, expires_at')
        .single();
      if (error) throw error;
      return json({
        success: true,
        invitation: { id: data.id, expiresAt: data.expires_at },
        invitePath: `/invite?token=${data.token}`,
      });
    });
  }

  if (inviteMatch && inviteMatch[2] === 'resend' && method === 'POST') {
    if (!canManage(ctx.role)) return json({ success: false, code: 'forbidden' }, 403);
    if (!isUuid(inviteMatch[1])) return json({ success: false, code: 'invalid_input' }, 400);
    const { data: existing, error: readError } = await ctx.db
      .from('tenant_invitations')
      .select('id, email, role, accepted_at')
      .eq('tenant_id', ctx.tenant.id)
      .eq('id', inviteMatch[1])
      .maybeSingle();
    if (readError) throw readError;
    if (!existing || existing.accepted_at) return json({ success: false, code: 'invitation_invalid' }, 404);
    const { error: deleteError } = await ctx.db.from('tenant_invitations').delete().eq('tenant_id', ctx.tenant.id).eq('id', existing.id);
    if (deleteError) throw deleteError;
    const { data, error } = await ctx.db
      .from('tenant_invitations')
      .insert({ tenant_id: ctx.tenant.id, email: existing.email, role: existing.role })
      .select('id, token, expires_at')
      .single();
    if (error) throw error;
    return json({ success: true, invitation: { id: data.id }, invitePath: `/invite?token=${data.token}` });
  }

  if (inviteMatch && !inviteMatch[2] && method === 'DELETE') {
    if (!canManage(ctx.role)) return json({ success: false, code: 'forbidden' }, 403);
    if (!isUuid(inviteMatch[1])) return json({ success: false, code: 'invalid_input' }, 400);
    const { error } = await ctx.db.from('tenant_invitations').delete().eq('tenant_id', ctx.tenant.id).eq('id', inviteMatch[1]);
    if (error) throw error;
    return json({ success: true });
  }

  const memberMatch = path.match(/^\/api\/team\/members\/([^/]+)$/);
  if (memberMatch && method === 'POST') {
    if (!canManage(ctx.role) || !isUuid(memberMatch[1]) || !isTenantRole(body.role)) {
      return json({ success: false, code: 'forbidden' }, 403);
    }
    const seats = await seatUsage(ctx);
    const target = (seats.memberRows as any[]).find(member => member.user_id === memberMatch[1]);
    if (!target) return json({ success: false, code: 'not_found' }, 404);
    const ownerCount = (seats.memberRows as any[]).filter(member => member.role === 'owner').length;
    const decision = canChangeRole({
      actorRole: ctx.role,
      actorId: ctx.user.id,
      targetId: memberMatch[1],
      currentRole: target.role,
      nextRole: body.role,
      ownerCount,
    });
    if (!decision.ok) return json({ success: false, code: decision.reason }, 403);
    const { error } = await ctx.db
      .from('tenant_members')
      .update({ role: body.role })
      .eq('tenant_id', ctx.tenant.id)
      .eq('user_id', memberMatch[1]);
    if (error) {
      if (/at least one owner/i.test(error.message || '')) return json({ success: false, code: 'last_owner' }, 403);
      throw error;
    }
    return json({ success: true });
  }

  if (memberMatch && method === 'DELETE') {
    if (!isUuid(memberMatch[1])) return json({ success: false, code: 'invalid_input' }, 400);
    const seats = await seatUsage(ctx);
    const target = (seats.memberRows as any[]).find(member => member.user_id === memberMatch[1]);
    if (!target) return json({ success: false, code: 'not_found' }, 404);
    const ownerCount = (seats.memberRows as any[]).filter(member => member.role === 'owner').length;
    const decision = canRemoveMember({
      actorRole: ctx.role,
      actorId: ctx.user.id,
      targetId: memberMatch[1],
      targetRole: target.role,
      ownerCount,
    });
    if (!decision.ok) return json({ success: false, code: decision.reason }, 403);
    const { error } = await ctx.db
      .from('tenant_members')
      .delete()
      .eq('tenant_id', ctx.tenant.id)
      .eq('user_id', memberMatch[1]);
    if (error) {
      if (/at least one owner/i.test(error.message || '')) return json({ success: false, code: 'last_owner' }, 403);
      throw error;
    }
    return json({ success: true });
  }

  return null;
}
