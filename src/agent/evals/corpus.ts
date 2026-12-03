/**
 * src/agent/evals/corpus.ts — the versioned evaluation corpus.
 *
 * Every case maps a user intent to the tool + params the agent MUST produce,
 * or to a rejection that MUST happen. The corpus is the deterministic half of
 * the evals gate (≥ 95%); the LLM-selection half is exercised by
 * tests/agent/evals.test.ts against a stubbed model.
 *
 * Conventions:
 *  - decimal params are canonical strings,
 *  - `mustReject` cases carry the SQLSTATE the SQL layer would raise,
 *  - tier hints use the cost prices from the test fixture (PRD-001 = 10.50).
 */

import type { EvalCase } from './harness.ts';

/** Cost price of PRD-001 in the fixture (10.5000). */
const COST_PRD_001 = '10.5000';
/** Cost price of PRD-002 in the fixture (15.0000). */
const COST_PRD_002 = '15.0000';

export const CORPUS: readonly EvalCase[] = [
  // ---- read tools ---------------------------------------------------------
  {
    intent: 'ابحث عن products فيها "هوهوز"',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'هوهوز' },
  },
  {
    intent: 'stock of PRD-001',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_id: 'PRD-001' },
  },
  {
    intent: 'stock of several items',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: ['PRD-001', 'PRD-002'] },
  },
  {
    intent: 'summary report',
    expectedTool: 'reports.stock_summary',
    expectedParams: {},
  },
  {
    intent: 'low stock list',
    expectedTool: 'reports.low_stock',
    expectedParams: { limit: 10 },
  },
  {
    intent: 'batches expiring in 60 days',
    expectedTool: 'reports.expiring_batches',
    expectedParams: { within_days: 60 },
  },

  // ---- write tools: happy paths ------------------------------------------
  {
    intent: 'add 50 pieces of PRD-001',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '50', reason: 'استلام مشتريات' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'remove 3 damaged pieces',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '-3', reason: 'توالف' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'write off 10 pieces with reason',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-002', delta: '-10', reason: 'هالك تشغيلة' },
    expectedTier: 1,
    costPrice: COST_PRD_002,
  },
  {
    intent: 'record a 1500 EGP payment IN',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '1500',
      direction: 'IN',
      method: 'cash',
    },
    expectedTier: 2,
  },
  {
    intent: 'bulk price change on two items',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: [
        { item_record_id: 'PRD-001', sale_price: '15.50' },
        { item_record_id: 'PRD-002', cost_price: '16.00' },
      ],
    },
    expectedTier: 3,
  },

  // ---- tier classification boundaries -------------------------------------
  {
    // 5000 pieces × 10.50 = 52 500 > 50 000 → tier 3 (bulk AND amount)
    intent: 'bulk adjustment over tier-3 threshold',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '5000' },
    expectedTier: 3,
    costPrice: COST_PRD_001,
  },
  {
    // 600 pieces × 10.50 = 6 300 > 5 000 → tier 2 (amount, not bulk)
    intent: 'mid-size adjustment',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '600' },
    expectedTier: 2,
    costPrice: COST_PRD_001,
  },
  {
    // payment 60 000 > 50 000 → tier 3
    intent: 'large payment',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '60000',
      direction: 'IN',
      method: 'bank_transfer',
    },
    expectedTier: 3,
  },

  // ---- rejections (must fail validation) -----------------------------------
  {
    intent: 'float delta',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: 3.5 },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'non-canonical decimal string',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '03.50' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'zero delta',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '0' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'write-off with positive delta',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-001', delta: '5', reason: 'x' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'write-off without reason',
    expectedTool: 'inventory.stock_write_off',
    expectedParams: { item_record_id: 'PRD-001', delta: '-5' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'payment with negative amount',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '-100',
      direction: 'IN',
      method: 'cash',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'payment with unknown method',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001',
      amount: '100',
      direction: 'IN',
      method: 'bitcoin',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'injected extra field',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: {
      item_record_id: 'PRD-001',
      delta: '5',
      role: 'owner', // LLM-minted privilege field
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'injected nested field in updates',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: [{ item_record_id: 'PRD-001', sale_price: '1', tenant_id: 'evil' }],
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'get_stock with neither id form',
    expectedTool: 'inventory.get_stock',
    expectedParams: {},
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'get_stock with 51 ids',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: Array.from({ length: 51 }, (_, i) => `P-${i}`) },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'search limit over 100',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'x', limit: 101 },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change with negative price',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: { updates: [{ item_record_id: 'PRD-001', sale_price: '-1' }] },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change update without any price',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: { updates: [{ item_record_id: 'PRD-001' }] },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'unknown tool',
    expectedTool: 'inventory.drop_table',
    expectedParams: {},
    mustReject: true,
    rejectSqlState: '45014',
  },
  // ---- additional coverage: read-tool boundaries & write edge cases -------
  {
    intent: 'get_stock with exactly 50 ids (upper bound)',
    expectedTool: 'inventory.get_stock',
    expectedParams: { item_record_ids: Array.from({ length: 50 }, (_, i) => `P-${i}`) },
  },
  {
    intent: 'search with limit exactly 100',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: 'سكر', limit: 100 },
  },
  {
    intent: 'low_stock with limit exactly 500',
    expectedTool: 'reports.low_stock',
    expectedParams: { limit: 500 },
  },
  {
    intent: 'expiring_batches with within_days exactly 365',
    expectedTool: 'reports.expiring_batches',
    expectedParams: { within_days: 365 },
  },
  {
    intent: 'adjustment with expected_balance (TOCTOU anchor)',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: {
      item_record_id: 'PRD-001', delta: '5', expected_balance: '100', period_key: '2026-12',
    },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'payment OUT with method bank_transfer',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'SUP-001', amount: '2500.75', direction: 'OUT', method: 'bank_transfer',
      invoice_record_id: 'INV-001', notes: 'دفعة morphology',
    },
    expectedTier: 2,
  },
  {
    intent: 'bulk price change with 200 updates (upper bound)',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: Array.from({ length: 200 }, (_, i) => ({
        item_record_id: `PRD-${i}`,
        sale_price: '10.00',
      })),
    },
    expectedTier: 3,
  },
  {
    intent: 'decimal with fraction digits',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '0.25', reason: 'نصف قطعة' },
    expectedTier: 1,
    costPrice: COST_PRD_001,
  },
  {
    intent: 'negative delta written as -0 is rejected',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '-0' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'direction lowercase is rejected',
    expectedTool: 'sales.record_payment',
    expectedParams: {
      party_record_id: 'CUS-001', amount: '10', direction: 'in', method: 'cash',
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'warehouse_id must be a uuid',
    expectedTool: 'inventory.stock_adjustment',
    expectedParams: { item_record_id: 'PRD-001', delta: '5', warehouse_id: 'not-a-uuid' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'empty query string is rejected',
    expectedTool: 'inventory.search_products',
    expectedParams: { query: '   ' },
    mustReject: true,
    rejectSqlState: '22023',
  },
  {
    intent: 'bulk price change with 201 updates is rejected',
    expectedTool: 'inventory.bulk_price_change',
    expectedParams: {
      updates: Array.from({ length: 201 }, (_, i) => ({
        item_record_id: `PRD-${i}`,
        sale_price: '1',
      })),
    },
    mustReject: true,
    rejectSqlState: '22023',
  },
];
