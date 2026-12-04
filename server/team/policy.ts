export type TenantRole = 'owner' | 'admin' | 'staff' | 'viewer';

const ROLES: TenantRole[] = ['owner', 'admin', 'staff', 'viewer'];

export function isTenantRole(value: unknown): value is TenantRole {
  return typeof value === 'string' && (ROLES as string[]).includes(value);
}

export function assignableRoles(actor: TenantRole): TenantRole[] {
  if (actor === 'owner') return ['owner', 'admin', 'staff', 'viewer'];
  if (actor === 'admin') return ['admin', 'staff', 'viewer'];
  return [];
}

export type RoleDecision =
  | { ok: true }
  | { ok: false; reason: 'self' | 'last_owner' | 'forbidden' };

export function canChangeRole(input: {
  actorRole: TenantRole;
  actorId: string;
  targetId: string;
  currentRole: TenantRole;
  nextRole: TenantRole;
  ownerCount: number;
}): RoleDecision {
  if (input.actorId === input.targetId) return { ok: false, reason: 'self' };
  if (!assignableRoles(input.actorRole).includes(input.nextRole)) return { ok: false, reason: 'forbidden' };
  if (input.actorRole !== 'owner' && (input.currentRole === 'owner' || input.nextRole === 'owner')) {
    return { ok: false, reason: 'forbidden' };
  }
  if (input.currentRole === 'owner' && input.nextRole !== 'owner' && input.ownerCount <= 1) {
    return { ok: false, reason: 'last_owner' };
  }
  return { ok: true };
}

export function canRemoveMember(input: {
  actorRole: TenantRole;
  actorId: string;
  targetId: string;
  targetRole: TenantRole;
  ownerCount: number;
}): RoleDecision {
  if (input.targetRole === 'owner' && input.ownerCount <= 1) return { ok: false, reason: 'last_owner' };
  if (input.actorId === input.targetId) {
    return input.targetRole === 'owner' && input.ownerCount <= 1
      ? { ok: false, reason: 'last_owner' }
      : { ok: true };
  }
  if (input.actorRole !== 'owner' && input.actorRole !== 'admin') return { ok: false, reason: 'forbidden' };
  if (input.targetRole === 'owner' && input.actorRole !== 'owner') return { ok: false, reason: 'forbidden' };
  return { ok: true };
}

export function pickWorkspace<T extends { id: string }>(rows: T[], requestedId: string): T | null {
  return rows.find(row => row.id === requestedId) ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
