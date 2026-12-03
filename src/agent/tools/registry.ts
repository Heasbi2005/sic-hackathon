/**
 * src/agent/tools/registry.ts — the single source of truth for tool metadata.
 *
 * Mirrors `private.agent_tool_meta` (0002_agent_rpc.sql) EXACTLY. The SQL
 * layer re-validates mode/tier/roles on every call; this registry exists so
 * the prompt, the UI badges and the client-side gate all agree with the
 * server before a round-trip.
 */

import type { RiskTier } from '../core/types.ts';
import {
  searchProductsInput,
  getStockInput,
  stockSummaryInput,
  lowStockInput,
  expiringBatchesInput,
  stockAdjustmentInput,
  stockWriteOffInput,
  recordPaymentInput,
  bulkPriceChangeInput,
} from '../contracts/tools.ts';

export interface ToolMeta {
  readonly name: string;
  readonly domain: 'inventory' | 'sales' | 'reports';
  readonly description: string;
  readonly mode: 'read' | 'write';
  readonly baseTier: RiskTier;
  /** Tenant roles allowed to invoke (viewer = read-only everywhere). */
  readonly allowedRoles: readonly ('owner' | 'admin' | 'staff' | 'viewer')[];
  /** Zod input schema (`.strict()` enforced). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly inputSchema: any;
}

const READ_ROLES = ['owner', 'admin', 'staff', 'viewer'] as const;
const WRITE_ROLES = ['owner', 'admin', 'staff'] as const;

/** ≡ private.agent_tool_meta + the role gate in agent_preview. */
export const TOOL_REGISTRY: readonly ToolMeta[] = [
  {
    name: 'inventory.search_products',
    domain: 'inventory',
    description:
      'Search products by name (Arabic-normalised), code, or barcode. Returns matching items with stock, prices and unit.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: searchProductsInput,
  },
  {
    name: 'inventory.get_stock',
    domain: 'inventory',
    description:
      'Get current stock balance(s) for one or more items (up to 50) in a warehouse (default: main warehouse).',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: getStockInput,
  },
  {
    name: 'reports.stock_summary',
    domain: 'reports',
    description:
      'Stock summary: total items, total value at cost and at sale price, low-stock count.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: stockSummaryInput,
  },
  {
    name: 'reports.low_stock',
    domain: 'reports',
    description: 'List items at or below their minimum stock limit, ascending by shortfall.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: lowStockInput,
  },
  {
    name: 'reports.expiring_batches',
    domain: 'reports',
    description: 'List batches expiring within N days (default 30), ascending by expiry date.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: expiringBatchesInput,
  },
  {
    name: 'inventory.stock_adjustment',
    domain: 'inventory',
    description:
      'Adjust stock up or down by a delta (decimal string, non-zero). Creates a proposal; tier 1 auto-approves with an undo token, higher tiers need HITL approval.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: stockAdjustmentInput,
  },
  {
    name: 'inventory.stock_write_off',
    domain: 'inventory',
    description:
      'Write off stock (negative delta, reason required). Same proposal lifecycle as stock_adjustment.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: stockWriteOffInput,
  },
  {
    name: 'sales.record_payment',
    domain: 'sales',
    description:
      'Record an IN (received) or OUT (paid) payment for a party. Tier 2: requires a second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: recordPaymentInput,
  },
  {
    name: 'inventory.bulk_price_change',
    domain: 'inventory',
    description:
      'Change sale and/or cost prices for up to 200 items in one proposal. Tier 3: requires a second approver AND a change ticket.',
    mode: 'write',
    baseTier: 3,
    allowedRoles: WRITE_ROLES,
    inputSchema: bulkPriceChangeInput,
  },
] as const;

const BY_NAME = new Map(TOOL_REGISTRY.map((t) => [t.name, t]));

/** Lookup by dotted tool name (undefined when unknown). */
export function getToolMeta(name: string): ToolMeta | undefined {
  return BY_NAME.get(name);
}

/** All read tools (tier 0). */
export function readTools(): ToolMeta[] {
  return TOOL_REGISTRY.filter((t) => t.mode === 'read') as ToolMeta[];
}

/** All write tools. */
export function writeTools(): ToolMeta[] {
  return TOOL_REGISTRY.filter((t) => t.mode === 'write') as ToolMeta[];
}