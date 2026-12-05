/**
 * src/api/agent/reconcile.ts — POST /api/agent/reconcile
 *
 * Fixes drift between normalized mirror tables and `app_records` after a
 * failed syncWriteBack. Admin-only: re-syncs quantity/price from mirrors
 * back into app records using the app's inventory repository.
 */

import type { AgentContext } from '../../agent/core/types.ts';
import type { AgentSession } from './context.ts';
import { buildAgentContext } from './context.ts';
import { agentBackendConfigured } from './db.ts';
import { agentJson, respondAgentError, respondBackendMissing, respondRoleDenied } from './errors.ts';

export async function handleReconcile(
  req: Request,
  session: AgentSession,
): Promise<Response> {
  if (req.method !== 'POST') {
    return agentJson(405, {
      success: false,
      error: {
        code: 'method_not_allowed',
        sqlstate: 'XX000',
        message: 'allowed methods: POST',
        retryable: false,
      },
    });
  }

  if (!agentBackendConfigured()) return respondBackendMissing();

  const ctx: AgentContext = await buildAgentContext(session);
  if (!ctx.appBridge) {
    return agentJson(400, {
      success: false,
      error: {
        code: 'bridge_not_available',
        sqlstate: 'XX000',
        message: 'app data bridge is not configured for this tenant',
        retryable: false,
      },
    });
  }

  try {
    const report = await ctx.appBridge.reconcile();
    return agentJson(200, {
      success: true,
      reconciled: report.reconciled,
      items: report.items,
      message: report.reconciled > 0
        ? `تمت مطابقة ${report.reconciled} صنفاً بين المرايا والسجلات التجارية.`
        : 'لا توجد فروق تتطلب المطابقة.',
    });
  } catch (e) {
    return respondAgentError(e);
  }
}
