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

// ---------------------------------------------------------------------------
// Customers / Companies (read tools)
// ---------------------------------------------------------------------------

export const customersListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const customersGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const customersSearchInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Customers / Companies (write tools)
// ---------------------------------------------------------------------------

export const customersCreateInput = z
  .object({
    name: text(120),
    phone: text(40).optional(),
    city: text(80).optional(),
    contactPerson: text(120).optional(),
    categories: z.array(text(80)).max(10).optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const customersUpdateInput = z
  .object({
    record_id: recordId,
    name: text(120).optional(),
    phone: text(40).optional(),
    city: text(80).optional(),
    contactPerson: text(120).optional(),
    categories: z.array(text(80)).max(10).optional(),
    notes: text(1000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, { message: 'at least one field to update is required' });

export const customersArchiveInput = z
  .object({
    record_id: recordId,
  })
  .strict();

// ---------------------------------------------------------------------------
// Suppliers (read tools)
// ---------------------------------------------------------------------------

export const suppliersListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const suppliersGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const suppliersSearchInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Suppliers (write tools)
// ---------------------------------------------------------------------------

export const suppliersCreateInput = z
  .object({
    name: text(120),
    phone: text(40).optional(),
    city: text(80).optional(),
    contactPerson: text(120).optional(),
    categories: z.array(text(80)).max(10).optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const suppliersUpdateInput = z
  .object({
    record_id: recordId,
    name: text(120).optional(),
    phone: text(40).optional(),
    city: text(80).optional(),
    contactPerson: text(120).optional(),
    categories: z.array(text(80)).max(10).optional(),
    notes: text(1000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, { message: 'at least one field to update is required' });

export const suppliersArchiveInput = z
  .object({
    record_id: recordId,
  })
  .strict();

// ---------------------------------------------------------------------------
// Companies (read tools)
// ---------------------------------------------------------------------------

export const companiesListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const companiesGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const companiesSearchInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Companies (write tools)
// ---------------------------------------------------------------------------

export const companiesCreateInput = z
  .object({
    name: text(120),
    type: z.string().max(40).optional(),
    country: text(80).optional(),
    contactPerson: text(120).optional(),
    phone: text(40).optional(),
    category: text(80).optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const companiesUpdateInput = z
  .object({
    record_id: recordId,
    name: text(120).optional(),
    type: z.string().max(40).optional(),
    country: text(80).optional(),
    contactPerson: text(120).optional(),
    phone: text(40).optional(),
    category: text(80).optional(),
    notes: text(1000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, { message: 'at least one field to update is required' });

export const companiesArchiveInput = z
  .object({
    record_id: recordId,
  })
  .strict();

// ---------------------------------------------------------------------------
// Purchase Invoices
// ---------------------------------------------------------------------------

export const purchaseInvoicesListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const purchaseInvoicesGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const purchaseInvoicesCreateInput = z
  .object({
    supplier_name: text(120),
    supplier_id: recordId.optional(),
    invoice_number: text(100).optional(),
    date: text(40).optional(),
    items: z
      .array(
        z
          .object({
            product_id: recordId.optional(),
            product_name: text(120).optional(),
            quantity_mode: z.enum(['cartons', 'pieces']).optional(),
            cartons: int(0, 10000).optional(),
            loose_pieces: int(0, 10000).optional(),
            pieces_per_carton: int(1, 1000).optional(),
            pieces: int(1, 100000),
            original_unit_price: decimalString.optional(),
            unit_price: decimalString.optional(),
            discount_type: z.enum(['percentage', 'fixed']).optional(),
            discount_value: decimalString.optional(),
            batch_number: text(100).optional(),
            notes: text(500).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
    invoice_discount_type: z.enum(['percentage', 'fixed']).optional(),
    invoice_discount_value: decimalString.optional(),
    payment_status: z.enum(['paid', 'credit', 'partial']).optional(),
    payment_method: z.enum(['cash', 'wallet', 'bank_transfer', 'cheque', 'credit']).optional(),
    paid_amount: decimalString.optional(),
    notes: text(1000).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Sales Invoices
// ---------------------------------------------------------------------------

export const salesInvoicesListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const salesInvoicesGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const salesInvoicesCreateInput = z
  .object({
    customer_name: text(120),
    customer_id: recordId.optional(),
    customer_phone: text(40).optional(),
    invoice_number: text(100).optional(),
    date: text(40).optional(),
    items: z
      .array(
        z
          .object({
            product_id: recordId,
            quantity_mode: z.enum(['cartons', 'pieces']).optional(),
            cartons: int(0, 10000).optional(),
            loose_pieces: int(0, 10000).optional(),
            pieces_per_carton: int(1, 1000).optional(),
            pieces: int(1, 100000),
            original_unit_price: decimalString.optional(),
            unit_price: decimalString.optional(),
            discount_type: z.enum(['percentage', 'fixed']).optional(),
            discount_value: decimalString.optional(),
            batch_number: text(100).optional(),
            notes: text(500).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
    invoice_discount_type: z.enum(['percentage', 'fixed']).optional(),
    invoice_discount_value: decimalString.optional(),
    additional_charges: decimalString.optional(),
    payment_status: z.enum(['paid', 'credit', 'partial']).optional(),
    payment_method: z.enum(['cash', 'wallet', 'bank_transfer', 'cheque', 'credit']).optional(),
    paid_amount: decimalString.optional(),
    notes: text(1000).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Payment Vouchers
// ---------------------------------------------------------------------------

export const paymentVouchersListInput = z
  .object({
    query: text(120).optional(),
    limit: int(1, 100).optional(),
  })
  .strict();

export const paymentVouchersGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const paymentVouchersCreateInput = z
  .object({
    direction: z.enum(['IN', 'OUT']),
    party_type: z.enum(['supplier', 'customer', 'delegate', 'other']),
    party_name: text(120),
    party_id: recordId.optional(),
    linked_invoice_id: recordId.optional(),
    linked_invoice_type: z.enum(['purchase', 'stock_out']).optional(),
    amount: decimalString.refine((v) => !/^(-|0(\.0*)?$)/.test(v), {
      message: 'amount must be positive',
    }),
    payment_method: z.enum(['cash', 'wallet', 'bank_transfer', 'cheque', 'credit']).optional(),
    date: text(40).optional(),
    notes: text(1000).optional(),
    overpayment_handling: z.enum(['credit', 'fifo', 'reject']).optional(),
  })
  .strict();

export const paymentVouchersVoidInput = z
  .object({
    record_id: recordId,
    reason: text(500),
  })
  .strict();

// ---------------------------------------------------------------------------
// Returns
// ---------------------------------------------------------------------------

export const customerReturnsCreateInput = z
  .object({
    product_id: recordId,
    product_name: text(120).optional(),
    product_code: text(50).optional(),
    quantity: int(1, 100000),
    unit: text(40).optional(),
    reason: text(500),
    disposition: z.enum(['resaleable', 'damaged', 'quarantine']).optional(),
    party: text(120).optional(),
    original_reference: text(120).optional(),
    original_invoice_id: recordId.optional(),
    unit_cost: decimalString.optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const supplierReturnsCreateInput = z
  .object({
    product_id: recordId,
    product_name: text(120).optional(),
    product_code: text(50).optional(),
    quantity: int(1, 100000),
    unit: text(40).optional(),
    reason: text(500),
    disposition: z.enum(['resaleable', 'damaged', 'quarantine']).optional(),
    party: text(120).optional(),
    original_reference: text(120).optional(),
    original_invoice_id: recordId.optional(),
    unit_cost: decimalString.optional(),
    notes: text(1000).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Inventory Audits
// ---------------------------------------------------------------------------

export const inventoryAuditsListInput = z
  .object({
    limit: int(1, 100).optional(),
  })
  .strict();

export const inventoryAuditsGetInput = z
  .object({
    record_id: recordId,
  })
  .strict();

export const inventoryAuditsCreateInput = z
  .object({
    period_type: z.enum(['daily', 'weekly', 'monthly', 'custom']),
    start_date: text(40),
    end_date: text(40),
    title: text(200).optional(),
    items: z
      .array(
        z
          .object({
            product_id: recordId,
            counted_quantity: int(0, 1000000),
            notes: text(500).optional(),
          })
          .strict(),
      )
      .min(1),
    notes: text(1000).optional(),
  })
  .strict();

export const inventoryAuditsConfirmInput = z
  .object({
    record_id: recordId,
  })
  .strict();

// ---------------------------------------------------------------------------
// Stock In / Stock Out
// ---------------------------------------------------------------------------

export const stockInCreateInput = z
  .object({
    product_id: recordId,
    quantity: int(1, 1000000),
    supplier_name: text(120).optional(),
    reference: text(200).optional(),
    unit_cost: decimalString.optional(),
    batch_number: text(100).optional(),
    expiry_date: text(40).optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const stockOutCreateInput = z
  .object({
    product_id: recordId,
    quantity: int(1, 1000000),
    customer_name: text(120).optional(),
    reference: text(200).optional(),
    unit_price: decimalString.optional(),
    batch_number: text(100).optional(),
    notes: text(1000).optional(),
  })
  .strict();

/** Union of every tool input schema, keyed by tool name (for dispatch). */
// ===========================================================================
// Deterministic intelligence (Phase 2).
//
// These tools never compute a decision. Each one runs the deterministic
// planning engine over the tenant's real data and returns the stored result.
// The assistant may quote what they return and nothing else.
// ===========================================================================

/** Quantile/regime risk analysis of the current plan (read-only). */
export const intelligenceRobustInput = z
  .object({
    /** Optional: limit the reported per-product regrets (default 10, max 50). */
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

/** Own-price elasticity evidence per product (read-only analysis). */
export const intelligenceElasticityInput = z
  .object({
    /** Minimum weekly price/quantity buckets before a fit is attempted. */
    minimum_buckets: z.number().int().min(2).max(520).optional(),
    /** Minimum r² before a fitted slope counts as evidence rather than noise. */
    minimum_r2: z.number().min(0).max(1).optional(),
  })
  .strict();

/** Walk-forward evaluation of the planner over past data (read-only). */
export const intelligenceBacktestInput = z
  .object({
    /** Number of historical origins to evaluate (default 6, max 24). */
    origin_count: z.number().int().min(1).max(24).optional(),
    /** Spacing between origins in days (default 30). */
    step_days: z.number().int().min(1).max(365).optional(),
    /** Outcome window after each origin in days (default 30). */
    horizon_days: z.number().int().min(1).max(365).optional(),
  })
  .strict();

/** `latest` reads the most recent stored plan; `generate` recomputes (read-only: never persisted). */
// ---------------------------------------------------------------------------
// Invoice & Document Intelligence intake.
//
// These tools can READ a tenant's intake documents and PREPARE a canonical draft.
// There is deliberately NO tool that receives/posts an invoice: posting moves
// stock and supplier balances, so it stays a human action with the owner/admin
// role, through POST /api/intake/documents/:id/receipt.
// ---------------------------------------------------------------------------

export const intakeListDocumentsInput = z
  .object({
    status: z
      .enum(['uploaded', 'queued', 'processing', 'needs_review', 'reviewed', 'drafted', 'posted', 'rejected', 'failed'])
      .optional(),
    /** Only documents that still have at least one blocking issue. */
    blocked_only: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

export const intakeGetDocumentInput = z
  .object({
    document_id: z.string().uuid('must be a document uuid'),
  })
  .strict();

export const intakeListBlockersInput = z
  .object({
    /** Limit to one document; omit to scan the whole tenant. */
    document_id: z.string().uuid('must be a document uuid').optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

export const intakePrepareDraftInput = z
  .object({
    document_id: z.string().uuid('must be a document uuid'),
    /** Resolve an ambiguous/unmatched line to a catalogue product. */
    line_product: z
      .object({
        line_index: z.number().int().min(1).max(1000),
        product_record_id: z.string().min(1).max(120),
      })
      .strict()
      .optional(),
  })
  .strict();

export const intelligenceGetPlanInput = z
  .object({
    source: z.enum(['latest', 'generate']).optional(),
    /** Cap the number of actions returned (default 25, max 100). */
    limit: z.number().int().min(1).max(100).optional(),
    /** Only return actions at or above this priority class. */
    priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
  })
  .strict();

export const intelligenceGetActionInput = z
  .object({
    /** Action id from `intelligence.get_plan` (e.g. `act-...`). */
    action_id: z.string().min(1).max(120).optional(),
    /** Alternatively identify the product and read all of its actions. */
    product_record_id: z.string().min(1).max(120).optional(),
    source: z.enum(['latest', 'generate']).optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.action_id) !== Boolean(value.product_record_id),
    { message: 'provide exactly one of action_id or product_record_id' },
  );

export const intelligenceListDataGapsInput = z.object({}).strict();

export const intelligenceSimulateScenarioInput = z
  .object({
    /** Note: read-only. Plans are never persisted by this tool. */
    price_change_pct: z
      .array(z.object({ product_record_id: z.string().min(1).max(120), pct: z.number() }).strict())
      .max(100)
      .optional(),
    additional_order_units: z
      .array(z.object({ product_record_id: z.string().min(1).max(120), units: z.number() }).strict())
      .max(100)
      .optional(),
    stop_replenishment_for: z.array(z.string().min(1).max(120)).max(100).optional(),
  })
  .strict();

export const businessDailyBriefInput = z
  .object({
    max_decisions: z.number().int().min(1).max(10).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Products full CRUD (inventory.*)
// ---------------------------------------------------------------------------

export const inventoryListProductsInput = z
  .object({
    query: text(120).optional(),
    category: text(80).optional(),
    limit: int(1, 200).optional(),
  })
  .strict();

export const inventoryGetProductInput = z
  .object({
    record_id: recordId.optional(),
    code: text(80).optional(),
    barcode: text(80).optional(),
  })
  .strict()
  .refine(
    (v) => v.record_id !== undefined || v.code !== undefined || v.barcode !== undefined,
    { message: 'record_id, code, or barcode is required' },
  );

export const inventoryCreateProductInput = z
  .object({
    name: text(160),
    code: text(80).optional(),
    barcode: text(80).optional(),
    category: text(80).optional(),
    unit: text(40).optional(),
    pieces_per_carton: int(1, 10000).optional(),
    quantity: int(0, 1000000).optional(),
    sale_price: decimalString.optional(),
    cost_price: decimalString.optional(),
    wholesale_price: decimalString.optional(),
    min_stock_limit: int(0, 1000000).optional(),
    expiry_date: text(20).optional(),
    batch_number: text(100).optional(),
    location: text(120).optional(),
    notes: text(1000).optional(),
  })
  .strict();

export const inventoryUpdateProductInput = z
  .object({
    record_id: recordId,
    name: text(160).optional(),
    code: text(80).optional(),
    barcode: text(80).optional(),
    category: text(80).optional(),
    unit: text(40).optional(),
    pieces_per_carton: int(1, 10000).optional(),
    sale_price: decimalString.optional(),
    cost_price: decimalString.optional(),
    wholesale_price: decimalString.optional(),
    min_stock_limit: int(0, 1000000).optional(),
    location: text(120).optional(),
    notes: text(1000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, {
    message: 'at least one field to update is required',
  });

export const inventoryDeleteProductInput = z
  .object({
    record_id: recordId,
    reason: text(500).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Expenses & Categories (expenses.*)
// ---------------------------------------------------------------------------

export const expensesListInput = z
  .object({
    from_date: text(20).optional(),
    to_date: text(20).optional(),
    category_id: recordId.optional(),
    limit: int(1, 200).optional(),
  })
  .strict();

export const expensesListCategoriesInput = z.object({}).strict();

export const expensesCreateCategoryInput = z
  .object({
    name: text(100),
  })
  .strict();

export const expensesCreateInput = z
  .object({
    amount: decimalString.refine((v) => !/^-/.test(v) && Number(v) > 0, {
      message: 'amount must be greater than zero',
    }),
    category_id: recordId.optional(),
    category_name: text(100).optional(),
    date: text(20).optional(),
    note: text(1000).optional(),
  })
  .strict();

export const expensesDeleteInput = z
  .object({
    record_id: recordId,
    reason: text(500).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Accounting summary & Store Settings
// ---------------------------------------------------------------------------

export const accountingSummaryInput = z.object({}).strict();

export const settingsGetInput = z.object({}).strict();

export const settingsUpdateInput = z
  .object({
    store_name: text(120).optional(),
    currency: text(20).optional(),
    expiry_alert_days: int(60, 3650).optional(),
    product_categories: z.array(text(80)).max(100).optional(),
    product_units: z.array(text(40)).max(100).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'at least one setting field to update is required',
  });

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
  // ---- Customers / Companies ----
  'customers.list': customersListInput,
  'customers.get': customersGetInput,
  'customers.search': customersSearchInput,
  'customers.create': customersCreateInput,
  'customers.update': customersUpdateInput,
  'customers.archive': customersArchiveInput,
  // ---- Suppliers ----
  'suppliers.list': suppliersListInput,
  'suppliers.get': suppliersGetInput,
  'suppliers.search': suppliersSearchInput,
  'suppliers.create': suppliersCreateInput,
  'suppliers.update': suppliersUpdateInput,
  'suppliers.archive': suppliersArchiveInput,
  // ---- Companies ----
  'companies.list': companiesListInput,
  'companies.get': companiesGetInput,
  'companies.search': companiesSearchInput,
  'companies.create': companiesCreateInput,
  'companies.update': companiesUpdateInput,
  'companies.archive': companiesArchiveInput,
  // ---- Purchase Invoices ----
  'purchase_invoices.list': purchaseInvoicesListInput,
  'purchase_invoices.get': purchaseInvoicesGetInput,
  'purchase_invoices.create': purchaseInvoicesCreateInput,
  // ---- Sales Invoices ----
  'sales_invoices.list': salesInvoicesListInput,
  'sales_invoices.get': salesInvoicesGetInput,
  'sales_invoices.create': salesInvoicesCreateInput,
  // ---- Payment Vouchers ----
  'payment_vouchers.list': paymentVouchersListInput,
  'payment_vouchers.get': paymentVouchersGetInput,
  'payment_vouchers.create': paymentVouchersCreateInput,
  'payment_vouchers.void': paymentVouchersVoidInput,
  // ---- Returns ----
  'customer_returns.create': customerReturnsCreateInput,
  'supplier_returns.create': supplierReturnsCreateInput,
  // ---- Inventory Audits ----
  'inventory_audits.list': inventoryAuditsListInput,
  'inventory_audits.get': inventoryAuditsGetInput,
  'inventory_audits.create': inventoryAuditsCreateInput,
  'inventory_audits.confirm': inventoryAuditsConfirmInput,
  // ---- Stock In / Stock Out ----
  'stock_in.create': stockInCreateInput,
  'stock_out.create': stockOutCreateInput,
  // ---- Deterministic intelligence (read-only, plan is computed by the engine) ----
  'intake.list_documents': intakeListDocumentsInput,
  'intake.get_document': intakeGetDocumentInput,
  'intake.list_blockers': intakeListBlockersInput,
  'intake.prepare_draft': intakePrepareDraftInput,
  'intelligence.get_plan': intelligenceGetPlanInput,
  'intelligence.get_action': intelligenceGetActionInput,
  'intelligence.list_data_gaps': intelligenceListDataGapsInput,
  'intelligence.simulate_scenario': intelligenceSimulateScenarioInput,
  'intelligence.backtest': intelligenceBacktestInput,
  'intelligence.assess_risk': intelligenceRobustInput,
  'intelligence.price_elasticity': intelligenceElasticityInput,
  'business.daily_brief': businessDailyBriefInput,
  // ---- Products full CRUD ----
  'inventory.list_products': inventoryListProductsInput,
  'inventory.get_product': inventoryGetProductInput,
  'inventory.create_product': inventoryCreateProductInput,
  'inventory.update_product': inventoryUpdateProductInput,
  'inventory.delete_product': inventoryDeleteProductInput,
  // ---- Expenses ----
  'expenses.list': expensesListInput,
  'expenses.list_categories': expensesListCategoriesInput,
  'expenses.create_category': expensesCreateCategoryInput,
  'expenses.create': expensesCreateInput,
  'expenses.delete': expensesDeleteInput,
  // ---- Accounting & Settings ----
  'reports.accounting_summary': accountingSummaryInput,
  'settings.get': settingsGetInput,
  'settings.update': settingsUpdateInput,
} as const satisfies Record<string, z.ZodTypeAny>;

export type ToolInputName = keyof typeof TOOL_INPUT_SCHEMAS;