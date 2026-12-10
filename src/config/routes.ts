/**
 * src/config/routes.ts — the single canonical list of in-app destinations.
 *
 * Why this file exists: the assistant, the result tables and a handful of pages
 * each built their own URLs. Several of them pointed at **retired** routes
 * (`/products/...`, `/companies/...`, `/accounts`, `/invoices`,
 * `/inventory-audit`). The shell redirects legacy URLs, so those links looked
 * harmless — they were not: the redirect fires from an effect in
 * `AuthenticatedShell`, which **unmounts the page that is still rendering**. So
 * "open item" in an agent answer, or the edit button on a product, did not open
 * the record; it bounced the whole shell and dropped the user wherever the
 * redirect happened to land.
 *
 * Everything that links to another screen must build its URL here, so there is
 * exactly one place where a route can be renamed and exactly one place a test
 * has to look.
 */

/** Canonical product (inventory item) detail route. */
export function productRoute(id: string): string {
  return `/inventory/items/${encodeURIComponent(id)}`;
}

/** Canonical product edit route. */
export function productEditRoute(id: string): string {
  return `/inventory/items/${encodeURIComponent(id)}/edit`;
}

/** Canonical product creation route. */
export const PRODUCT_NEW_ROUTE = '/inventory/items/new';

/** Canonical supplier/company route (the parties screen, companies tab). */
export function companyRoute(id?: string | null): string {
  const base = '/suppliers?tab=companies';
  return id ? `${base}&companyId=${encodeURIComponent(id)}` : base;
}

/** Canonical customer route. */
export function customerRoute(id?: string | null): string {
  const base = '/customers';
  return id ? `${base}?customerId=${encodeURIComponent(id)}` : base;
}

export const PURCHASE_INVOICES_ROUTE = '/purchases/invoices';
export const SALES_INVOICES_ROUTE = '/sales/invoices';
export const TREASURY_ROUTE = '/finance/treasury';
export const STOCKTAKE_ROUTE = '/inventory/stocktake';
export const INVOICE_INTAKE_ROUTE = '/purchases/intake';
export const INTELLIGENCE_ROUTE = '/intelligence';
export const PLANNING_ROUTE = '/intelligence';
export const DECISIONS_ROUTE = '/intelligence?tab=plan';
export const SCENARIOS_ROUTE = '/intelligence?tab=scenarios';
export const FUTURE_PLANNING_ROUTE = '/intelligence?tab=planning';
export const APPROVALS_ROUTE = '/intelligence?tab=approvals';
export const ASSISTANT_ROUTE = '/intelligence?tab=assistant';

/**
 * Deep link for a record that an agent tool just wrote or read.
 *
 * `tool` is the registry name (`customers.create`, `inventory_audits.confirm`,
 * `purchase_invoices.get`, …). Unknown tools return null: a wrong link is worse
 * than no link, because it silently sends the user to an unrelated screen.
 */
export function recordRouteForTool(
  tool: string,
  id: string | null | undefined,
  role?: string | null,
): string | null {
  if (!tool) return null;
  const recordId = id ? String(id) : '';
  const namespace = tool.split('.')[0];

  switch (namespace) {
    case 'inventory':
      if (
        tool === 'inventory.search_products' ||
        tool === 'inventory.get_stock' ||
        tool === 'inventory.list_products' ||
        tool === 'inventory.get_product' ||
        tool === 'inventory.create_product' ||
        tool === 'inventory.update_product' ||
        tool === 'inventory.bulk_price_change'
      ) {
        return recordId ? productRoute(recordId) : '/inventory/items';
      }
      if (tool === 'inventory.delete_product') {
        return '/inventory/items';
      }
      return '/inventory/movements';
    case 'reports':
      return tool === 'reports.accounting_summary' ? TREASURY_ROUTE : '/finance/reports';
    case 'expenses':
      return '/finance/expenses';
    case 'settings':
      return '/settings';
    case 'business':
      return INTELLIGENCE_ROUTE;
    case 'customers':
      return recordId ? customerRoute(recordId) : '/customers';
    case 'suppliers':
    case 'companies':
      return companyRoute(recordId || null);
    case 'purchase_invoices':
      return PURCHASE_INVOICES_ROUTE;
    case 'sales_invoices':
    case 'customer_returns':
      return SALES_INVOICES_ROUTE;
    case 'supplier_returns':
      return PURCHASE_INVOICES_ROUTE;
    case 'payment_vouchers':
      return TREASURY_ROUTE;
    case 'inventory_audits':
      return STOCKTAKE_ROUTE;
    // Receiving/selling screens are write-only pages: a viewer who can read the
    // agent answer must not be sent to a route the role guard bounces.
    case 'stock_in':
      return role === 'viewer' ? PURCHASE_INVOICES_ROUTE : '/purchases/new';
    case 'stock_out':
      return role === 'viewer' ? SALES_INVOICES_ROUTE : '/sales/new';
    case 'intake':
      return INVOICE_INTAKE_ROUTE;
    case 'intelligence':
      return recordId ? `${INTELLIGENCE_ROUTE}?action=${encodeURIComponent(recordId)}` : PLANNING_ROUTE;
    default:
      return null;
  }
}
