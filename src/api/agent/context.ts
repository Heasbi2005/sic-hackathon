/**
 * src/api/agent/context.ts — server-derived AgentContext (Supabase shape).
 *
 * HARD RULES (plan §2.3): identity is NEVER taken from the request body,
 * headers (x-tenant-id / x-actor-id are not read anywhere), or user_metadata.
 * The session handed to buildAgentContext comes from the fork's verified
 * auth path (server/supabase/api.ts → resolveUser + resolveTenant: HttpOnly
 * cookie → Supabase getUser → tenant_members role). The fork's agent tables
 * reference the APP's tenants/tenant_members with real auth uids, so no
 * seed-derived ids are involved (origin's uuidFromSeed is gone).
 */

import type { AgentContext, AgentPorts, TenantRole } from '../../agent/core/types.ts';
import { AgentRpcError } from '../../agent/core/errors.ts';
import { supabasePorts } from '../../agent/adapters/supabase.ts';
import { agentBackend } from './db.ts';
import { createAppDataBridge } from './appBridge.ts';

/** The verified slice of the session the agent surface is allowed to see. */
export interface AgentSession {
  /** Supabase auth uid (tenant_members.user_id). */
  readonly userId: string;
  /** App tenant id (public.tenants.id — resolved server-side). */
  readonly tenantId: string;
  /** Verified tenant role from tenant_members. */
  readonly role: TenantRole;
  /** True when the role may manage (owner/admin) — kill-switch console. */
  readonly isAdmin: boolean;
}

const VALID_ROLES: readonly string[] = ['owner', 'admin', 'staff', 'viewer'];

/** Mutable view of AgentContext (ports is bound right after construction). */
type MutableAgentContext = { -readonly [K in keyof AgentContext]: AgentContext[K] };

/**
 * Builds the request-scoped AgentContext. `ports` are bound to the
 * process-wide service-role Supabase client; every RPC still passes
 * tenant/actor explicitly so the SQL guard re-verifies membership.
 */
export async function buildAgentContext(session: AgentSession): Promise<AgentContext> {
  if (!VALID_ROLES.includes(session.role)) {
    // Fail closed: an unrecognised role can never reach the SQL layer.
    throw new AgentRpcError('45014', `tool_denied: unknown tenant role ${JSON.stringify(session.role)}`);
  }
  const client = await agentBackend();
  const ctx: MutableAgentContext = {
    tenantId: session.tenantId,
    userId: session.userId,
    appUserId: session.userId,
    role: session.role,
    ports: undefined as unknown as AgentPorts,
    appBridge: undefined,
  };
  ctx.appBridge = createAppDataBridge(client, session.tenantId);
  ctx.ports = supabasePorts(client, ctx);
  return ctx;
}
