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
  // Customers / Companies
  customersListInput,
  customersGetInput,
  customersSearchInput,
  customersCreateInput,
  customersUpdateInput,
  customersArchiveInput,
  // Suppliers
  suppliersListInput,
  suppliersGetInput,
  suppliersSearchInput,
  suppliersCreateInput,
  suppliersUpdateInput,
  suppliersArchiveInput,
  // Companies
  companiesListInput,
  companiesGetInput,
  companiesSearchInput,
  companiesCreateInput,
  companiesUpdateInput,
  companiesArchiveInput,
  // Purchase Invoices
  purchaseInvoicesListInput,
  purchaseInvoicesGetInput,
  purchaseInvoicesCreateInput,
  // Sales Invoices
  salesInvoicesListInput,
  salesInvoicesGetInput,
  salesInvoicesCreateInput,
  // Payment Vouchers
  paymentVouchersListInput,
  paymentVouchersGetInput,
  paymentVouchersCreateInput,
  paymentVouchersVoidInput,
  // Returns
  customerReturnsCreateInput,
  supplierReturnsCreateInput,
  // Inventory Audits
  inventoryAuditsListInput,
  inventoryAuditsGetInput,
  inventoryAuditsCreateInput,
  inventoryAuditsConfirmInput,
  // Stock In / Stock Out
  stockInCreateInput,
  stockOutCreateInput,
} from '../contracts/tools.ts';

export interface ToolMeta {
  readonly name: string;
  readonly domain:
    | 'inventory'
    | 'sales'
    | 'reports'
    | 'customers'
    | 'suppliers'
    | 'companies'
    | 'purchasing'
    | 'finance'
    | 'audit';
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
const MANAGE_ROLES = ['owner', 'admin'] as const;

/** ≡ private.agent_tool_meta + the role gate in agent_preview. */
export const TOOL_REGISTRY: readonly ToolMeta[] = [
  // ========================================================================
  // INVENTORY (existing)
  // ========================================================================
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

  // ========================================================================
  // CUSTOMERS / COMPANIES
  // ========================================================================
  {
    name: 'customers.list',
    domain: 'customers',
    description: 'List customers (companies in the system), optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: customersListInput,
  },
  {
    name: 'customers.get',
    domain: 'customers',
    description: 'Retrieve a complete customer profile by record ID.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: customersGetInput,
  },
  {
    name: 'customers.search',
    domain: 'customers',
    description: 'Search customers by name, phone, or contact person.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: customersSearchInput,
  },
  {
    name: 'customers.create',
    domain: 'customers',
    description: 'Create a new customer record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: customersCreateInput,
  },
  {
    name: 'customers.update',
    domain: 'customers',
    description: 'Update an existing customer record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: customersUpdateInput,
  },
  {
    name: 'customers.archive',
    domain: 'customers',
    description: 'Archive a customer record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: customersArchiveInput,
  },

  // ========================================================================
  // SUPPLIERS
  // ========================================================================
  {
    name: 'suppliers.list',
    domain: 'suppliers',
    description: 'List suppliers, optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: suppliersListInput,
  },
  {
    name: 'suppliers.get',
    domain: 'suppliers',
    description: 'Retrieve a complete supplier profile by record ID.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: suppliersGetInput,
  },
  {
    name: 'suppliers.search',
    domain: 'suppliers',
    description: 'Search suppliers by name, phone, or contact person.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: suppliersSearchInput,
  },
  {
    name: 'suppliers.create',
    domain: 'suppliers',
    description: 'Create a new supplier record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: suppliersCreateInput,
  },
  {
    name: 'suppliers.update',
    domain: 'suppliers',
    description: 'Update an existing supplier record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: suppliersUpdateInput,
  },
  {
    name: 'suppliers.archive',
    domain: 'suppliers',
    description: 'Archive a supplier record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: suppliersArchiveInput,
  },

  // ========================================================================
  // COMPANIES
  // ========================================================================
  {
    name: 'companies.list',
    domain: 'companies',
    description: 'List companies (brands, manufacturers, distributors), optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: companiesListInput,
  },
  {
    name: 'companies.get',
    domain: 'companies',
    description: 'Retrieve a complete company profile by record ID.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: companiesGetInput,
  },
  {
    name: 'companies.search',
    domain: 'companies',
    description: 'Search companies by name, type, or category.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: companiesSearchInput,
  },
  {
    name: 'companies.create',
    domain: 'companies',
    description: 'Create a new company record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: companiesCreateInput,
  },
  {
    name: 'companies.update',
    domain: 'companies',
    description: 'Update an existing company record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: companiesUpdateInput,
  },
  {
    name: 'companies.archive',
    domain: 'companies',
    description: 'Archive a company record. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: companiesArchiveInput,
  },

  // ========================================================================
  // PURCHASING (Purchase Invoices)
  // ========================================================================
  {
    name: 'purchase_invoices.list',
    domain: 'purchasing',
    description: 'List purchase invoices (supplier bills), optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: purchaseInvoicesListInput,
  },
  {
    name: 'purchase_invoices.get',
    domain: 'purchasing',
    description: 'Retrieve a complete purchase invoice with items and payment status.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: purchaseInvoicesGetInput,
  },
  {
    name: 'purchase_invoices.create',
    domain: 'purchasing',
    description:
      'Create a purchase invoice (goods receipt from supplier). Creates stock movements and updates product costs. Tier 3: requires second approver AND change ticket.',
    mode: 'write',
    baseTier: 3,
    allowedRoles: WRITE_ROLES,
    inputSchema: purchaseInvoicesCreateInput,
  },

  // ========================================================================
  // SALES (Sales Invoices)
  // ========================================================================
  {
    name: 'sales_invoices.list',
    domain: 'sales',
    description: 'List sales invoices (customer bills), optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: salesInvoicesListInput,
  },
  {
    name: 'sales_invoices.get',
    domain: 'sales',
    description: 'Retrieve a complete sales invoice with items and payment status.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: salesInvoicesGetInput,
  },
  {
    name: 'sales_invoices.create',
    domain: 'sales',
    description:
      'Create a sales invoice (customer order). Deducts stock and records the sale. Tier 3: requires second approver AND change ticket.',
    mode: 'write',
    baseTier: 3,
    allowedRoles: WRITE_ROLES,
    inputSchema: salesInvoicesCreateInput,
  },

  // ========================================================================
  // FINANCE (Payment Vouchers)
  // ========================================================================
  {
    name: 'payment_vouchers.list',
    domain: 'finance',
    description: 'List payment vouchers (pay-ins and pay-outs), optionally filtered by search query.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: paymentVouchersListInput,
  },
  {
    name: 'payment_vouchers.get',
    domain: 'finance',
    description: 'Retrieve a complete payment voucher with allocations.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: paymentVouchersGetInput,
  },
  {
    name: 'payment_vouchers.create',
    domain: 'finance',
    description:
      'Record a payment voucher (PAY-IN or PAY-OUT) for a customer, supplier, or other party. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: paymentVouchersCreateInput,
  },
  {
    name: 'payment_vouchers.void',
    domain: 'finance',
    description: 'Void a payment voucher (cancel it). Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: paymentVouchersVoidInput,
  },

  // ========================================================================
  // RETURNS
  // ========================================================================
  {
    name: 'customer_returns.create',
    domain: 'sales',
    description:
      'Create a customer return (goods returned by customer). Can restock resaleable items or mark as damaged. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: customerReturnsCreateInput,
  },
  {
    name: 'supplier_returns.create',
    domain: 'purchasing',
    description:
      'Create a supplier return (goods returned to supplier). Can restock or mark as damaged. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: supplierReturnsCreateInput,
  },

  // ========================================================================
  // AUDIT (Inventory Audits / Stocktaking)
  // ========================================================================
  {
    name: 'inventory_audits.list',
    domain: 'audit',
    description: 'List inventory audits (stocktaking records).',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: inventoryAuditsListInput,
  },
  {
    name: 'inventory_audits.get',
    domain: 'audit',
    description: 'Retrieve a complete inventory audit with items and variances.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: inventoryAuditsGetInput,
  },
  {
    name: 'inventory_audits.create',
    domain: 'audit',
    description:
      'Create an inventory audit draft (stocktake). Counts are recorded and variances identified. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: inventoryAuditsCreateInput,
  },
  {
    name: 'inventory_audits.confirm',
    domain: 'audit',
    description:
      'Confirm an inventory audit, applying quantity adjustments to stock. Tier 3: requires second approver AND change ticket.',
    mode: 'write',
    baseTier: 3,
    allowedRoles: WRITE_ROLES,
    inputSchema: inventoryAuditsConfirmInput,
  },

  // ========================================================================
  // STOCK IN / STOCK OUT
  // ========================================================================
  {
    name: 'stock_in.create',
    domain: 'inventory',
    description:
      'Record stock received (goods in) for a product. Updates quantity, batches, and cost. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: stockInCreateInput,
  },
  {
    name: 'stock_out.create',
    domain: 'inventory',
    description:
      'Record stock issued (goods out) for a product. Deducts stock using FEFO batch allocation. Tier 2: requires second approver (Four-Eyes).',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: stockOutCreateInput,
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