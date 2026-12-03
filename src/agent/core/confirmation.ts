/**
 * src/agent/core/confirmation.ts — the human-in-the-loop confirmation flow.
 *
 * Write tools NEVER execute on the LLM's say-so. The flow (blueprint §11,
 * plan §5.8):
 *
 *   1. `agent_preview`  → ProposalEnvelope {proposal_id, nonce, payload_hash,
 *      risk_tier, expires_at, preview{before, after, summary}}
 *   2. UI shows the ApprovalCard (before/after diffs, tier badge, expiry).
 *   3. Tier ≤ 1: status is already `approved` (auto-approved, undo-able).
 *      Tier ≥ 2: a second human must call `agent_record_approval`
 *      (Four-Eyes: approver ≠ requester; tier 3 additionally requires a
 *      change_ticket).
 *   4. The user presses «تأكيد» → the CLIENT sends the proposal id plus the
 *      nonce and payload_hash it received at preview time. The server
 *      re-validates binding (45004 on any mismatch) and executes.
 *
 * This module is the client-side half: it builds the confirmation request and
 * refuses to send anything when the local binding data is incomplete — the
 * server remains the authority, this only fails fast with a clear error.
 */

import type { ProposalEnvelope, RiskTier } from './types.ts';

/** What the client must send back to execute a proposal. */
export interface ConfirmationRequest {
  readonly proposalId: string;
  /** sha256 hex of the canonical params, exactly as issued at preview time. */
  readonly requestHash: string;
  /** One-time nonce issued at preview time (rotated on every preview). */
  readonly confirmNonce: string;
  /** ≥ 8 chars; generated once per user intent and reused on retry. */
  readonly idempotencyKey: string;
}

/** Raised when a confirmation cannot be built from the preview envelope. */
export class ConfirmationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfirmationError';
  }
}

/**
 * Builds a ConfirmationRequest from a ProposalEnvelope + a fresh idempotency
 * key. Fails fast (without touching the network) when the envelope is missing
 * binding material — e.g. a stale SSE replay or a tampered card.
 */
export function buildConfirmation(
  envelope: ProposalEnvelope,
  idempotencyKey: string,
): ConfirmationRequest {
  if (!envelope || typeof envelope !== 'object') {
    throw new ConfirmationError('preview envelope missing');
  }
  if (!/^[0-9a-f-]{36}$/i.test(envelope.proposal_id)) {
    throw new ConfirmationError('proposal_id is not a uuid');
  }
  if (!/^[0-9a-f]{64}$/.test(envelope.payload_hash)) {
    throw new ConfirmationError('payload_hash is not sha256 hex');
  }
  // Fork: proposal nonces are uuids (0001 agent_proposals.nonce); the origin
  // 48-hex form is still accepted for contract parity.
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(envelope.nonce) &&
    !/^[0-9a-f]{48}$/.test(envelope.nonce)
  ) {
    throw new ConfirmationError('nonce is not a uuid or 48-hex token');
  }
  const key = idempotencyKey.trim();
  if (key.length < 8) {
    throw new ConfirmationError('idempotencyKey must be at least 8 characters');
  }
  return {
    proposalId: envelope.proposal_id,
    requestHash: envelope.payload_hash,
    confirmNonce: envelope.nonce,
    idempotencyKey: key,
  };
}

/** True when the proposal's approval window has elapsed client-side. */
export function isExpired(expiresAt: string, now: Date = new Date()): boolean {
  const t = Date.parse(expiresAt);
  return Number.isNaN(t) ? true : t <= now.getTime();
}

/** Human-facing tier label (Arabic-first, used by the ApprovalCard). */
export function tierLabel(tier: RiskTier): string {
  switch (tier) {
    case 0:
      return 'قراءة';
    case 1:
      return 'منخفضة الخطورة';
    case 2:
      return 'متوسطة (مالية)';
    case 3:
      return 'عالية (تحتاج تذكرة تغيير)';
    default:
      return `مستوى ${tier}`;
  }
}

/**
 * True when the proposal still needs a second approver (Four-Eyes) before it
 * can execute. Tier ≤ 1 previews come back already `approved`.
 */
export function needsApproval(envelope: ProposalEnvelope): boolean {
  return envelope.status === 'pending_approval';
}