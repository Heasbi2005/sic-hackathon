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
  // Deterministic intelligence
  intelligenceGetPlanInput,
  intelligenceGetActionInput,
  intelligenceListDataGapsInput,
  intelligenceSimulateScenarioInput,
  intelligenceBacktestInput,
  intelligenceRobustInput,
  intelligenceElasticityInput,
  businessDailyBriefInput,
  // Products full CRUD
  inventoryListProductsInput,
  inventoryGetProductInput,
  inventoryCreateProductInput,
  inventoryUpdateProductInput,
  inventoryDeleteProductInput,
  // Expenses
  expensesListInput,
  expensesListCategoriesInput,
  expensesCreateCategoryInput,
  expensesCreateInput,
  expensesDeleteInput,
  // Accounting & Settings
  accountingSummaryInput,
  settingsGetInput,
  settingsUpdateInput,
  // Invoice & Document Intelligence intake
  intakeListDocumentsInput,
  intakeGetDocumentInput,
  intakeListBlockersInput,
  intakePrepareDraftInput,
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
    description: 'Create a new customer record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: customersCreateInput,
  },
  {
    name: 'customers.update',
    domain: 'customers',
    description: 'Update an existing customer record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: customersUpdateInput,
  },
  {
    name: 'customers.archive',
    domain: 'customers',
    description: 'Archive a customer record. Requires second approver (Four-Eyes).',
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
    description: 'Create a new supplier record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: suppliersCreateInput,
  },
  {
    name: 'suppliers.update',
    domain: 'suppliers',
    description: 'Update an existing supplier record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: suppliersUpdateInput,
  },
  {
    name: 'suppliers.archive',
    domain: 'suppliers',
    description: 'Archive a supplier record. Requires second approver (Four-Eyes).',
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
    description: 'Create a new company record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: companiesCreateInput,
  },
  {
    name: 'companies.update',
    domain: 'companies',
    description: 'Update an existing company record. Low-risk operation; executes immediately.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: companiesUpdateInput,
  },
  {
    name: 'companies.archive',
    domain: 'companies',
    description: 'Archive a company record. Requires second approver (Four-Eyes).',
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
  // ========================================================================
  // DETERMINISTIC INTELLIGENCE (added in engine-1.1.0)
  //
  // Every one of these is `read`: the deterministic planner runs server-side
  // over the tenant's real records and the tool returns what it computed. The
  // assistant is never allowed to author a quantity, price or money amount —
  // those may only be quoted from these results (see
  // src/agent/gate/numericGuard.ts).
  // ========================================================================
  // ========================================================================
  // INVOICE & DOCUMENT INTELLIGENCE (intake)
  //
  // Read everywhere, plus one WIDE-write tool that only builds a draft. No tool
  // posts: receiving an invoice moves stock and the supplier balance, so it stays
  // an explicit owner/admin action on POST /api/intake/documents/:id/receipt.
  // ========================================================================
  {
    name: 'intake.list_documents',
    domain: 'purchasing',
    description:
      'List supplier documents that were uploaded for intake (photos, Excel, text) with their status, the supplier/invoice number that were read, and how many blocking issues remain. Use whenever the user asks what invoices are waiting to be reviewed or received.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intakeListDocumentsInput,
  },
  {
    name: 'intake.get_document',
    domain: 'purchasing',
    description:
      'Read ONE intake document in full: the extracted header and lines, the catalogue match per line, every blocking issue and warning with its code, the printed totals versus the recomputed totals, and the canonical draft if it exists. Use this instead of guessing what a document says.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intakeGetDocumentInput,
  },
  {
    name: 'intake.list_blockers',
    domain: 'purchasing',
    description:
      'List only what STOPS the intake documents from being received (ambiguous product match, missing supplier, duplicate invoice number, missing quantity or price, unreadable source). Use before telling the user a document is ready.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intakeListBlockersInput,
  },
  {
    name: 'intake.prepare_draft',
    domain: 'purchasing',
    description:
      'Recompute and store the canonical draft for one intake document, optionally resolving one line to a specific catalogue product. This writes a DRAFT only: it never moves stock, never creates a purchase invoice and never touches a supplier balance. It returns the deterministic blocker if the document is not ready. Receiving is a separate human action.',
    mode: 'write',
    baseTier: 2,
    allowedRoles: WRITE_ROLES,
    inputSchema: intakePrepareDraftInput,
  },
  {
    name: 'intelligence.get_plan',
    domain: 'reports',
    description:
      'Run the deterministic inventory planning engine and return the current action plan: per-product actions with quantity, price, priority, evidence, the exact formula used, and the plan hash. Use this for ANY question about what to reorder, discount, write off or review, or about expiry/overstock/slow-moving exposure. Never estimate these numbers yourself — quote this result.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceGetPlanInput,
  },
  {
    name: 'intelligence.get_action',
    domain: 'reports',
    description:
      'Explain ONE planned action in full: the calculation trace (formula + every input), the evidence, the assumptions, the data-quality status and the source state. Use after intelligence.get_plan when the user asks "why" or "how did you get that number".',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceGetActionInput,
  },
  {
    name: 'intelligence.list_data_gaps',
    domain: 'reports',
    description:
      'List what the engine CANNOT determine from the current records (missing cost, missing expiry date, no warehouse dimension, no open purchase orders, no price elasticity, no supplier return policy) with severity. Use before claiming a figure is unknown, and never invent a value that appears here.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceListDataGapsInput,
  },
  {
    name: 'intelligence.simulate_scenario',
    domain: 'reports',
    description:
      'Run a hypothetical what-if through the same deterministic engine and return the deltas (never persists anything). Supports a price change percentage per product, extra incoming units per product, and withholding replenishment for chosen products. The result states its own assumptions.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceSimulateScenarioInput,
  },
  {
    name: 'intelligence.backtest',
    domain: 'reports',
    description:
      'Walk-forward evaluation of the planning engine over the store\'s own history: replays the planner at past origins with no look-ahead and scores it (expiry recall/precision, at-risk overstatement, replenishment hit rate and over-order, plan stability). Use ONLY when the user asks whether the plan/recommendations are accurate, reliable or trustworthy, or asks to see how well the system has been predicting. Report the metric values and any caveat notes verbatim; never characterise the engine as accurate or inaccurate beyond what the numbers and notes state.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceBacktestInput,
  },
  {
    name: 'intelligence.assess_risk',
    domain: 'reports',
    description:
      'Assess how sensitive the plan is to demand uncertainty. Re-plans under a LOW, BASE and HIGH demand regime derived from each product\'s own observed demand distribution (p10 / expected / p90), and reports per-product minimax regret. Use when the user asks how risky, uncertain or robust the plan is, what happens if demand is lower/higher than expected, or which decisions they should worry about. Report the regimes, the regret values and the stated assumptions verbatim; do not characterise the risk beyond what is returned.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceRobustInput,
  },
  {
    name: 'intelligence.price_elasticity',
    domain: 'reports',
    description:
      "Report each product's fitted own-price elasticity and, for products where the fit was rejected, the exact reason. Fitted from the product's own realised weekly prices (log-log regression on revenue-weighted weekly buckets). Use when the user asks whether a discount will work, how demand responds to price, or whether the app has enough price history to model a markdown. If a product has no accepted fit, say plainly that its price response is unknown and that any markdown is an assumption — never invent an elasticity or an uplift.",
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: intelligenceElasticityInput,
  },
  {
    name: 'business.daily_brief',
    domain: 'reports',
    description:
      'Return the deterministic Daily Brief for the store: top prioritized open decisions, data freshness timestamps and stale sources, waiting/ready/stale/blocker counts, and factual highlights with source links. Use when the user asks "what needs my attention today?", "what should I do first?", or "give me a daily brief". Never invent counts or money figures — quote this result.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: businessDailyBriefInput,
  },
  // ========================================================================
  // PRODUCTS FULL CRUD
  // ========================================================================
  {
    name: 'inventory.list_products',
    domain: 'inventory',
    description:
      'List products in the store catalog with optional search query, category filter, and limit. Returns id, name, code (SKU), barcode, category, quantity, salePrice, costPrice, and minStockLimit.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: inventoryListProductsInput,
  },
  {
    name: 'inventory.get_product',
    domain: 'inventory',
    description:
      'Fetch complete details of one product by record_id, code (SKU), or barcode, including all prices, cost, unit, pieces per carton, batches, expiry dates, location, and notes.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: inventoryGetProductInput,
  },
  {
    name: 'inventory.create_product',
    domain: 'inventory',
    description:
      'Create a new product in the store catalog. Provide name (required) and optional code/SKU (auto-generated if omitted), barcode, category, unit, pieces_per_carton, opening quantity, sale_price, cost_price, wholesale_price, min_stock_limit, expiry_date, batch_number, location, and notes.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: inventoryCreateProductInput,
  },
  {
    name: 'inventory.update_product',
    domain: 'inventory',
    description:
      'Edit any field on an existing product (name, code, barcode, category, unit, pieces_per_carton, sale_price, cost_price, wholesale_price, min_stock_limit, location, or notes). Requires record_id plus at least one field to update.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: inventoryUpdateProductInput,
  },
  {
    name: 'inventory.delete_product',
    domain: 'inventory',
    description:
      'Delete/remove a product from the catalog by record_id. High-impact destructive action requiring admin/owner approval.',
    mode: 'write',
    baseTier: 2,
    allowedRoles: MANAGE_ROLES,
    inputSchema: inventoryDeleteProductInput,
  },
  // ========================================================================
  // EXPENSES & CATEGORIES
  // ========================================================================
  {
    name: 'expenses.list',
    domain: 'finance',
    description:
      'List operating expenses with optional date range (from_date, to_date), category_id, and limit.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: expensesListInput,
  },
  {
    name: 'expenses.list_categories',
    domain: 'finance',
    description: 'List all configured operating expense categories.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: expensesListCategoriesInput,
  },
  {
    name: 'expenses.create_category',
    domain: 'finance',
    description: 'Create a new expense category by name (e.g. Rent, Electricity, Delivery).',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: expensesCreateCategoryInput,
  },
  {
    name: 'expenses.create',
    domain: 'finance',
    description:
      'Record a store operating expense with amount (decimal string > 0), category_name or category_id, optional date (YYYY-MM-DD), and note.',
    mode: 'write',
    baseTier: 1,
    allowedRoles: WRITE_ROLES,
    inputSchema: expensesCreateInput,
  },
  {
    name: 'expenses.delete',
    domain: 'finance',
    description:
      'Delete/remove an operating expense record by record_id. Requires admin/owner approval.',
    mode: 'write',
    baseTier: 2,
    allowedRoles: MANAGE_ROLES,
    inputSchema: expensesDeleteInput,
  },
  // ========================================================================
  // ACCOUNTING SUMMARY & STORE SETTINGS
  // ========================================================================
  {
    name: 'reports.accounting_summary',
    domain: 'finance',
    description:
      'Return the store accounting and treasury summary: cash balance, customer receivables, supplier payables, inventory valuation, and expenses totals.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: accountingSummaryInput,
  },
  {
    name: 'settings.get',
    domain: 'audit',
    description:
      'Read current store settings: store name, currency, expiry alert window (days), product categories, product units, and opening balance.',
    mode: 'read',
    baseTier: 0,
    allowedRoles: READ_ROLES,
    inputSchema: settingsGetInput,
  },
  {
    name: 'settings.update',
    domain: 'audit',
    description:
      'Update store settings (store_name, currency, expiry_alert_days, product_categories, or product_units). Requires admin/owner approval.',
    mode: 'write',
    baseTier: 2,
    allowedRoles: MANAGE_ROLES,
    inputSchema: settingsUpdateInput,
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