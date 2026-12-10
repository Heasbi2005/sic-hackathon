/**
 * src/agent/gate/policyGate.ts — pre-flight policy checks before any RPC call.
 *
 * The SQL layer is the sole authority; this module exists to:
 *  1. fail fast client-side with precise errors (no wasted round-trips),
 *  2. enforce the kill-switch check BEFORE the model is even invoked (the
 *     blueprint checks `agent_kill_switches` at run creation, step 1),
 *  3. mirror the tier-classification logic so the UI can show the expected
 *     tier badge before the proposal is created (the SQL `agent_classify_tier`
 *     remains authoritative — this is a preview hint only).
 *
 * Plan §5.8 (TOCTOU), §2.2 (roles), blueprint §11 step 1 (kill switch).
 */

import type { AgentContext, RiskTier } from '../core/types.ts';
import { getToolMeta } from '../tools/registry.ts';
import { canWrite, canApprove } from './rbac.ts';
import { AgentRpcError } from '../core/errors.ts';
import { absDecimal, compareDecimal } from '../core/decimal.ts';

/** Dynamic tier thresholds (mirror of `private.agent_tier*` in 0002). */
export const TIER_THRESHOLDS = {
  /** tier-1 executed/reversed proposals per rolling hour → 45009 */
  tier1HourlyCap: 30,
  /** amount > this → tier 2 → 5 000 */
  tier2Amount: '5000',
  /** amount > this → tier 3 → 50 000 */
  tier3Amount: '50000',
  /** |qty| > this → tier 3 (bulk pieces) → 5 000 */
  tier3BulkPieces: '5000',
} as const;

/**
 * Client-side tier classification hint (≡ `private.agent_classify_tier`).
 * `costPrice` must be the ERP mirror's cost price as a decimal string; when
 * unknown (null) the SQL treats it as 0.
 */
export function classifyTierHint(
  tool: string,
  params: Record<string, unknown>,
  costPrice: string | null,
): RiskTier {
  switch (tool) {
    case 'inventory.stock_adjustment':
    case 'inventory.stock_write_off': {
      const delta = String(params.delta ?? '0');
      const qty = absDecimal(delta);
      const cost = costPrice ?? '0';
      const value = mulDecimalStrings(qty, cost);
      if (compareDecimal(qty, TIER_THRESHOLDS.tier3BulkPieces) > 0) return 3;
      if (compareDecimal(value, TIER_THRESHOLDS.tier3Amount) > 0) return 3;
      if (compareDecimal(value, TIER_THRESHOLDS.tier2Amount) > 0) return 2;
      return 1;
    }
    case 'sales.record_payment': {
      const amount = absDecimal(String(params.amount ?? '0'));
      if (compareDecimal(amount, TIER_THRESHOLDS.tier3Amount) > 0) return 3;
      return 2;
    }
    case 'inventory.bulk_price_change':
      return 3;
    case 'expenses.create': {
      const amount = absDecimal(String(params.amount ?? '0'));
      if (compareDecimal(amount, TIER_THRESHOLDS.tier3Amount) > 0) return 3;
      if (compareDecimal(amount, TIER_THRESHOLDS.tier2Amount) > 0) return 2;
      return 1;
    }
    default:
      return getToolMeta(tool)?.baseTier ?? 0;
  }
}

/** Exact decimal multiplication of two canonical decimal strings. */
function mulDecimalStrings(a: string, b: string): string {
  const pa = splitScale(a);
  const pb = splitScale(b);
  const digits = mulDigits(pa.digits, pb.digits);
  const scale = pa.scale + pb.scale;
  const neg = pa.neg !== pb.neg && digits !== '0';
  const stripped = digits.replace(/^0+/, '') || '0';
  const intOut =
    scale === 0 ? stripped : (stripped.slice(0, stripped.length - scale).replace(/^0+/, '') || '0');
  const fracRaw = scale === 0 ? '' : stripped.slice(stripped.length - scale);
  const fracOut = /^0*$/.test(fracRaw) ? '' : fracRaw.replace(/0+$/, '');
  if (intOut === '0' && fracOut === '') return '0';
  return `${neg ? '-' : ''}${intOut}${fracOut ? `.${fracOut}` : ''}`;
}

function splitScale(s: string): { neg: boolean; digits: string; scale: number } {
  let neg = false;
  let t = s;
  if (t.startsWith('-')) {
    neg = true;
    t = t.slice(1);
  }
  const dot = t.indexOf('.');
  const intPart = dot === -1 ? t : t.slice(0, dot);
  const fracPart = dot === -1 ? '' : t.slice(dot + 1);
  return { neg, digits: intPart + fracPart, scale: fracPart.length };
}

function mulDigits(a: string, b: string): string {
  const res = new Array<number>(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const mul = (a.charCodeAt(i) - 48) * (b.charCodeAt(j) - 48);
      const sum = mul + res[i + j + 1];
      res[i + j + 1] = sum % 10;
      res[i + j] += Math.floor(sum / 10);
    }
  }
  const s = res.join('').replace(/^0+/, '');
  return s === '' ? '0' : s;
}

/**
 * Pre-flight check for a WRITE tool invocation.
 * Throws AgentRpcError when the client-side policy already knows the answer:
 *  - role cannot write → 45014
 *  - kill switch active → 45005 (when the caller supplies the current state)
 * The SQL layer re-checks everything inside the proposal transaction.
 */
export function assertWriteAllowed(
  ctx: AgentContext,
  killSwitchActive: boolean,
): void {
  if (!canWrite(ctx.role)) {
    throw new AgentRpcError('45014', `tool_denied: role ${ctx.role} cannot execute write tools`);
  }
  if (killSwitchActive) {
    throw new AgentRpcError(
      '45005',
      'kill_switch_active: agent writes are suspended for this tenant',
    );
  }
}

/** Pre-flight check for an APPROVAL decision. */
export function assertApproveAllowed(ctx: AgentContext): void {
  if (!canApprove(ctx.role)) {
    throw new AgentRpcError(
      '45014',
      `tool_denied: role ${ctx.role} cannot approve operations`,
    );
  }
}

/**
 * Pre-flight check for a CONFIRMATION (execute) request: the client must
 * carry binding material; missing material fails fast (the server would
 * reject it with 45004 anyway).
 */
export function assertConfirmationComplete(req: {
  proposalId: string;
  requestHash: string;
  confirmNonce: string;
  idempotencyKey: string;
}): void {
  if (!req.proposalId) throw new AgentRpcError('45012', 'proposal_not_found: id missing');
  if (!/^[0-9a-f]{64}$/.test(req.requestHash)) {
    throw new AgentRpcError('22023', 'invalid param: request_hash must be sha256 hex');
  }
  if (!req.confirmNonce) {
    throw new AgentRpcError('45004', 'binding_mismatch: confirmation nonce missing');
  }
  if (req.idempotencyKey.trim().length < 8) {
    throw new AgentRpcError('22023', 'invalid param: idempotency_key (min length 8)');
  }
}