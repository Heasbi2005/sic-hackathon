/**
 * src/agent/contracts/tools.ts — Zod input contracts for every agent tool.
 *
 * These schemas mirror the SQL-side whitelists in `private.agent_validate_params`
 * (0002_agent_rpc.sql) ONE-FOR-ONE. The SQL layer remains the authority — it
 * re-validates every call — but failing here first gives the LLM (and the
 * user) an immediate, precise error instead of a round-trip.
 *
 * Hard rules (blueprint §12, plan §5.6):
 *  - `.strict()` on the outer object AND every nested object (injection suite:
 *    LLM-minted or injected fields are rejected, never silently dropped).
 *  - quantities / prices / amounts are DECIMAL STRINGS matching the canonical
 *    grammar `^-?(0|[1-9][0-9]*)(\.[0-9]+)?$` — no floats, ever.
 *  - integer bounds identical to `private.agent_require_int`.
 */

import { z } from 'zod';
import { CANONICAL_DECIMAL_RE } from '../core/decimal.ts';

/** Canonical decimal string (≡ `private.agent_require_decimal`). */
export const decimalString = z
  .string()
  .regex(CANONICAL_DECIMAL_RE, 'must be a canonical decimal string (e.g. "12.5", "-3", "0.25")');

/** Non-empty trimmed string with a max length (≡ `private.agent_require_text`). */
function text(max: number): z.ZodType<string> {
  return z
    .string()
    .trim()
    .min(1, 'must not be empty')
    .max(max, `length 1..${max}`);
}

/** Integer with bounds (≡ `private.agent_require_int`; JSON number only). */
function int(min: number, max: number): z.ZodType<number> {
  return z
    .number({ invalid_type_error: 'must be an integer' })
    .int('must be an integer')
    .min(min, `out of range ${min}..${max}`)
    .max(max, `out of range ${min}..${max}`);
}

/** UUID string (≡ `private.agent_require_uuid`; Postgres uuid grammar). */
const uuidString = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    'must be a valid uuid',
  );

/** ERP record ids are strings in this repo (PRD-…, SUP-…, CUS-…). */
const recordId = text(120);

// ---------------------------------------------------------------------------
// Read tools (tier 0)
// ---------------------------------------------------------------------------

export const searchProductsInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const getStockInput = z
  .object({
    item_record_id: recordId.optional(),
    item_record_ids: z.array(recordId).min(1).max(50).optional(),
    warehouse_id: uuidString.optional(),
  })
  .strict()
  .refine((v) => v.item_record_id !== undefined || v.item_record_ids !== undefined, {
    message: 'item_record_id or item_record_ids required',
  });

export const stockSummaryInput = z.object({}).strict();

export const lowStockInput = z
  .object({
    limit: int(1, 500).optional(),
  })
  .strict();

export const expiringBatchesInput = z
  .object({
    within_days: int(1, 365).optional(),
    limit: int(1, 500).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Write tools
// ---------------------------------------------------------------------------

/** Shared optional keys for stock tools (≡ SQL whitelist). */
const stockToolKeys = {
  unit: text(40).optional(),
  reason: text(500).optional(),
  warehouse_id: uuidString.optional(),
  expected_balance: decimalString.optional(),
  period_key: text(40).optional(),
};

export const stockAdjustmentInput = z
  .object({
    item_record_id: recordId,
    delta: decimalString.refine((v) => v !== '0', { message: 'delta must be non-zero' }),
    ...stockToolKeys,
  })
  .strict()
  .refine((v) => v.delta !== '0' && v.delta !== '-0', { message: 'delta must be non-zero' });

export const stockWriteOffInput = z
  .object({
    item_record_id: recordId,
    /** Write-off delta MUST be negative (SQL: `>= 0` → 22023). */
    delta: decimalString.refine((v) => /^-/.test(v) && v !== '-0', {
      message: 'write-off delta must be negative',
    }),
    ...stockToolKeys,
  })
  .strict()
  .refine((v) => v.reason !== undefined && v.reason.trim().length > 0, {
    message: 'reason required for write-off',
  });

export const recordPaymentInput = z
  .object({
    party_record_id: recordId,
    amount: decimalString.refine((v) => !/^(-|0(\.0*)?$)/.test(v), {
      message: 'amount must be positive',
    }),
    direction: z.enum(['IN', 'OUT']),
    method: z.enum(['cash', 'wallet', 'bank_transfer', 'cheque', 'credit']),
    invoice_record_id: recordId.optional(),
    notes: text(500).optional(),
    period_key: text(40).optional(),
  })
  .strict();

export const bulkPriceChangeUpdate = z
  .object({
    item_record_id: recordId,
    sale_price: decimalString.optional(),
    cost_price: decimalString.optional(),
    expected_sale_price: decimalString.optional(),
    expected_cost_price: decimalString.optional(),
  })
  .strict()
  .refine((v) => v.sale_price !== undefined || v.cost_price !== undefined, {
    message: 'requires sale_price or cost_price',
  })
  .refine((v) => v.sale_price === undefined || !v.sale_price.startsWith('-'), {
    message: 'sale_price must be >= 0',
  })
  .refine((v) => v.cost_price === undefined || !v.cost_price.startsWith('-'), {
    message: 'cost_price must be >= 0',
  });

export const bulkPriceChangeInput = z
  .object({
    updates: z.array(bulkPriceChangeUpdate).min(1).max(200),
    period_key: text(40).optional(),
  })
  .strict();

/** Union of every tool input schema, keyed by tool name (for dispatch). */
export const TOOL_INPUT_SCHEMAS = {
  'inventory.search_products': searchProductsInput,
  'inventory.get_stock': getStockInput,
  'reports.stock_summary': stockSummaryInput,
  'reports.low_stock': lowStockInput,
  'reports.expiring_batches': expiringBatchesInput,
  'inventory.stock_adjustment': stockAdjustmentInput,
  'inventory.stock_write_off': stockWriteOffInput,
  'sales.record_payment': recordPaymentInput,
  'inventory.bulk_price_change': bulkPriceChangeInput,
} as const satisfies Record<string, z.ZodTypeAny>;

export type ToolInputName = keyof typeof TOOL_INPUT_SCHEMAS;