/**
 * src/agent/contracts/envelopes.ts — response envelope schemas.
 *
 * Zod schemas for the exact JSON shapes the SQL RPCs return, so the HTTP
 * layer can validate before serialising and the UI can trust the contract.
 * These are OUTPUT contracts (parse, never transform).
 */

import { z } from 'zod';

/** Read-tool envelope (`agent_preview` with mode='read'). */
export const readEnvelopeSchema = z.object({
  ok: z.literal(true),
  mode: z.literal('read'),
  tool: z.string(),
  result: z.unknown(),
});

/** Proposal envelope (`agent_preview` with mode='write'). */
export const proposalEnvelopeSchema = z.object({
  ok: z.literal(true),
  mode: z.literal('write'),
  proposal_id: z.string().uuid(),
  status: z.enum(['approved', 'pending_approval']),
  risk_tier: z.number().int().min(0).max(3),
  payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
  nonce: z.string().regex(/^[0-9a-f]{48}$/),
  expires_at: z.string(),
  preview: z.record(z.unknown()),
});

/** Discriminated union of the two preview envelopes. */
export const previewResponseSchema = z.discriminatedUnion('mode', [
  readEnvelopeSchema,
  proposalEnvelopeSchema,
]);

/** Execute-success envelope. */
export const executeOkSchema = z.object({
  ok: z.literal(true),
  status: z.literal('executed'),
  proposal_id: z.string().uuid(),
  tool: z.string(),
  risk_tier: z.number().int().min(0).max(3),
  executed_at: z.string(),
  audit_seq: z.number().int(),
  saga_id: z.string().uuid(),
  result: z.record(z.unknown()),
  undo_token: z.string().nullable().optional(),
});

/** Execute-failure envelope (infrastructure failures only; business conflicts raise). */
export const executeFailedSchema = z.object({
  ok: z.literal(false),
  status: z.literal('failed'),
  proposal_id: z.string().uuid(),
  tool: z.string(),
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

/** Union of execute envelopes. */
export const executeEnvelopeSchema = z.union([executeOkSchema, executeFailedSchema]);

/** Approval envelope (`agent_record_approval`). */
export const approvalEnvelopeSchema = z.object({
  ok: z.literal(true),
  proposal_id: z.string().uuid(),
  status: z.enum(['approved', 'rejected']),
  approval_id: z.string().uuid(),
  expires_at: z.string(),
});

/** Reverse envelope (`agent_reverse_proposal`). */
export const reverseEnvelopeSchema = z.object({
  ok: z.literal(true),
  status: z.literal('reversed'),
  result: z.record(z.unknown()),
});

/** Report envelope (`agent_report`). */
export const reportEnvelopeSchema = z.object({
  generated_at: z.string(),
  window: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
  proposals: z.record(z.number()),
  approvals: z.object({ approved: z.number(), rejected: z.number() }),
  tools: z.array(z.record(z.unknown())),
  costs: z.record(z.unknown()),
  ledger: z.object({
    entries: z.number(),
    items: z.number(),
    total_delta: z.union([z.string(), z.number()]),
  }),
  audit: z.object({
    chain_head: z.object({ last_seq: z.number(), last_hash: z.string() }).nullable(),
    entries: z.number(),
  }),
  kill_switches: z.array(z.record(z.unknown())),
  queue: z.object({ pending: z.number(), claimed: z.number(), dead: z.number() }),
});