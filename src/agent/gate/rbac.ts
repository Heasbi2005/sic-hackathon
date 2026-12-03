/**
 * src/agent/gate/rbac.ts — app-role ⇄ tenant-role mapping + capability checks.
 *
 * Plan §2.2: the app issues only `admin` and `viewer`; `owner`/`staff` exist
 * in the SQL enum for future multi-tenant evolution. The mapping is a total
 * function — every app role resolves to exactly one tenant role — and the
 * capability table below is mirrored EXACTLY by the SQL layer
 * (`agent_preview` write gate, `agent_record_approval` role gate,
 * `agent_reverse_proposal` authorization).
 */

import type { TenantRole } from '../core/types.ts';

/** The real application roles (src/types/inventory.ts). */
export type AppUserRole = 'admin' | 'viewer';

/** App role → tenant role (plan §2.2). Total and injective on the issued set. */
export const APP_ROLE_TO_TENANT_ROLE: Readonly<Record<AppUserRole, TenantRole>> = {
  admin: 'admin',
  viewer: 'viewer',
};

/** Resolves an app user to their tenant role. Unknown roles fail closed. */
export function tenantRoleFor(appRole: string): TenantRole {
  if (appRole === 'admin') return 'admin';
  if (appRole === 'viewer') return 'viewer';
  throw new Error(`rbac: unknown app role ${JSON.stringify(appRole)} — failing closed`);
}

/** Capability matrix (mirrors the SQL gates one-for-one). */
export const CAPABILITIES = {
  /** Tier-0 read tools. */
  read: ['owner', 'admin', 'staff', 'viewer'] as readonly TenantRole[],
  /** Write tools (proposal creation). Viewers are denied → 45014. */
  write: ['owner', 'admin', 'staff'] as readonly TenantRole[],
  /** HITL approval decisions (Four-Eyes still applies). Viewers denied → 45014. */
  approve: ['owner', 'admin'] as readonly TenantRole[],
  /** Reversal: owners/admins always; staff/requesters only tier ≤ 1 with undo token. */
  reverse: ['owner', 'admin'] as readonly TenantRole[],
} as const;

/** True when the tenant role may invoke write tools. */
export function canWrite(role: TenantRole): boolean {
  return CAPABILITIES.write.includes(role);
}

/** True when the tenant role may record HITL approval decisions. */
export function canApprove(role: TenantRole): boolean {
  return CAPABILITIES.approve.includes(role);
}

/** True when the tenant role may reverse proposals unconditionally. */
export function canReverseUnconditionally(role: TenantRole): boolean {
  return CAPABILITIES.reverse.includes(role);
}

/**
 * True when the requester may reverse their OWN tier ≤ 1 proposal using the
 * one-time undo token (SQL: `v_actor is distinct from v_orig.requester_id or
 * v_orig.risk_tier > 1` → 45011 otherwise).
 */
export function canSelfReverse(role: TenantRole, riskTier: number): boolean {
  return riskTier <= 1 && CAPABILITIES.write.includes(role);
}

/**
 * Four-Eyes rule: the approver must differ from the requester. Enforced in
 * SQL (45011) — this helper exists for UI hints and tests.
 */
export function fourEyesOk(approverId: string, requesterId: string): boolean {
  return approverId !== requesterId && approverId.length > 0 && requesterId.length > 0;
}