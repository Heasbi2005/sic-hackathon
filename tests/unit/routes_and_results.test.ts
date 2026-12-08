/**
 * tests/unit/routes_and_results.test.ts
 *
 * Pins the two things a user actually touches after asking the assistant
 * something: where a link goes, and what the result panel shows.
 *
 * Both were wrong:
 *  - links were built with retired URLs (`/products/:id`, `/accounts`,
 *    `/invoices`, `/companies/:id`, `/inventory-audit`). The shell redirects
 *    those legacy paths from an effect, which unmounts the current page — so
 *    "open record" did not open the record, it threw the user out of the page
 *    they were on;
 *  - customer / supplier / invoice rows were rendered as product links, and
 *    whole object answers (e.g. `intake.get_document`, `intelligence.get_plan`)
 *    were dropped from the panel because only arrays counted as displayable.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPROVALS_ROUTE,
  ASSISTANT_ROUTE,
  INVOICE_INTAKE_ROUTE,
  PRODUCT_NEW_ROUTE,
  STOCKTAKE_ROUTE,
  TREASURY_ROUTE,
  companyRoute,
  customerRoute,
  productEditRoute,
  productRoute,
  recordRouteForTool,
} from '../../src/config/routes';
import {
  NAV_GROUPS,
  getBreadcrumbsForPath,
  isNavItemActiveForPath,
  isRouteAllowedForRole,
  navItemHref,
  navItemHrefForRoute,
  resolveLegacyRedirect,
} from '../../src/config/navigation';
import { extractReadRows, hasDisplayableReadData } from '../../src/components/agent/ResultTable';
import { messages } from '../../src/i18n/dictionary';

/** Every route string that a click could navigate to. */
const RETIRED_PREFIXES = ['/products', '/accounts', '/invoices', '/companies', '/company', '/inventory-audit', '/agent'];

function assertCanonical(href: string, label: string) {
  for (const retired of RETIRED_PREFIXES) {
    const isBare = href === retired;
    const isChild = href.startsWith(`${retired}/`) || href.startsWith(`${retired}?`);
    assert.ok(!isBare && !isChild, `${label}: "${href}" uses the retired route "${retired}"`);
  }
}

describe('route table', () => {
  test('product, customer and company links are canonical, not retired', () => {
    const links: Array<[string, string]> = [
      ['product detail', productRoute('PRD-01')],
      ['product edit', productEditRoute('PRD-01')],
      ['product new', PRODUCT_NEW_ROUTE],
      ['customer', customerRoute('CUS-1')],
      ['customers list', customerRoute()],
      ['company', companyRoute('CMP-1')],
      ['companies list', companyRoute()],
      ['treasury', TREASURY_ROUTE],
      ['stocktake', STOCKTAKE_ROUTE],
      ['intake', INVOICE_INTAKE_ROUTE],
      ['assistant', ASSISTANT_ROUTE],
      ['approvals', APPROVALS_ROUTE],
    ];
    for (const [label, href] of links) assertCanonical(href, label);

    assert.equal(productRoute('PRD 01/x'), '/inventory/items/PRD%2001%2Fx');
    assert.equal(productEditRoute('PRD-01'), '/inventory/items/PRD-01/edit');
    assert.equal(customerRoute('CUS-1'), '/customers?customerId=CUS-1');
    assert.equal(companyRoute('CMP-1'), '/suppliers?tab=companies&companyId=CMP-1');
  });

  test('every tool link lands on a route the router serves and the role guard allows', () => {
    const tools = [
      'inventory.search_products',
      'inventory.get_stock',
      'inventory.stock_adjustment',
      'inventory.bulk_price_change',
      'reports.stock_summary',
      'customers.list',
      'customers.get',
      'suppliers.get',
      'companies.create',
      'purchase_invoices.create',
      'sales_invoices.get',
      'customer_returns.create',
      'supplier_returns.create',
      'payment_vouchers.void',
      'inventory_audits.confirm',
      'stock_in.create',
      'stock_out.create',
      'intake.prepare_draft',
      'intelligence.get_plan',
      'intelligence.backtest',
    ];
    for (const tool of tools) {
      const href = recordRouteForTool(tool, 'X-1');
      assert.ok(href, `${tool} produced no link`);
      assertCanonical(href!, tool);
      // The chat passes the current role; whatever a viewer is linked to must be
      // a page a viewer is actually allowed to open. (Without a role a write
      // tool legitimately points at its write screen, e.g. /purchases/new.)
      const forViewer = recordRouteForTool(tool, 'X-1', 'viewer');
      assertCanonical(forViewer!, `${tool} (viewer)`);
      assert.equal(
        isRouteAllowedForRole(forViewer!.split('?')[0], 'viewer'),
        true,
        `${tool} links a viewer to a page they cannot open: ${forViewer}`,
      );
      const forAdmin = recordRouteForTool(tool, 'X-1', 'admin');
      assert.equal(
        isRouteAllowedForRole(forAdmin!.split('?')[0], 'admin'),
        true,
        `${tool} links an admin to a page they cannot open: ${forAdmin}`,
      );
    }

    // Unknown tools get no link rather than a wrong one.
    assert.equal(recordRouteForTool('nope.unknown' as string, 'X'), null);
    // Links without an id still resolve to the list screen.
    assert.equal(recordRouteForTool('purchase_invoices.create', null), '/purchases/invoices');
    assert.equal(recordRouteForTool('customers.list', null), '/customers');
  });
});

describe('assistant navigation placement', () => {
  test('assistant + planning has its own nav group with bilingual labels', () => {
    const group = NAV_GROUPS.find(g => g.id === 'intelligence');
    assert.ok(group, 'the assistant is not in the navigation at all');
    assert.ok(messages.ar[group!.titleKey], `missing Arabic label for ${group!.titleKey}`);
    assert.ok(messages.en[group!.titleKey], `missing English label for ${group!.titleKey}`);

    const routes = group!.items.map(i => i.route);
    assert.deepEqual(routes, ['/intelligence', '/intelligence/approvals']);
    for (const item of group!.items) {
      assert.ok(messages.ar[item.labelKey], `missing Arabic label for ${item.labelKey}`);
      assert.ok(messages.en[item.labelKey], `missing English label for ${item.labelKey}`);
    }
  });

  test('the approvals entry navigates to the approvals tab and is highlighted only there', () => {
    const group = NAV_GROUPS.find(g => g.id === 'intelligence')!;
    const [plan, approvals] = group.items;

    assert.equal(navItemHref(plan), '/intelligence');
    assert.equal(navItemHref(approvals), APPROVALS_ROUTE);

    assert.equal(isNavItemActiveForPath('/intelligence', plan, ''), true);
    assert.equal(isNavItemActiveForPath('/intelligence', approvals, ''), false);
    assert.equal(isNavItemActiveForPath('/intelligence', approvals, '?tab=approvals'), true);
    assert.equal(isNavItemActiveForPath('/intelligence', plan, '?tab=approvals'), false);
    assert.equal(isNavItemActiveForPath('/intelligence', approvals, '?tab=assistant'), false);
  });

  test('approvals has a real breadcrumb instead of falling back to Dashboard', () => {
    const crumbs = getBreadcrumbsForPath('/intelligence/approvals');
    assert.deepEqual(
      crumbs.map(c => c.labelKey),
      ['nav.groupIntelligence', 'nav.smartInventory', 'nav.approvals']
    );
  });

  test('the friendly approvals URL redirects to the tab it means', () => {
    assert.equal(resolveLegacyRedirect('/intelligence/approvals'), '/intelligence?tab=approvals');
    assert.equal(resolveLegacyRedirect('/agent'), '/intelligence?tab=assistant');
    assert.equal(resolveLegacyRedirect('/agent/approvals'), '/intelligence?tab=approvals');
  });
});

describe('read-result rendering', () => {
  test('object answers that carry facts are displayed, not dropped', () => {
    const document = {
      id: '2da64168-234a-443c-b9a3-a81937fc45d0',
      status: 'needs_review',
      supplier_name: 'شركة النور للتوزيع',
      invoice_number: 'INV-7781',
      printed_net_total_cents: 148200,
    };
    assert.equal(hasDisplayableReadData('intake.get_document', document), true);
    assert.deepEqual(extractReadRows(document), []);

    const empty = { ok: true };
    assert.equal(hasDisplayableReadData('intake.get_document', empty), false);
  });

  test('document, action and gap lists are recognised as rows', () => {
    for (const key of ['documents', 'actions', 'gaps', 'blockers', 'records', 'results']) {
      const envelope = { ok: true, [key]: [{ id: 'A' }, { id: 'B' }] };
      assert.equal(extractReadRows(envelope).length, 2, `"${key}" was not treated as a row list`);
      assert.equal(hasDisplayableReadData('any.tool', envelope), true);
    }
    // A plain object with no list and no facts stays empty (no invented panel).
    assert.equal(hasDisplayableReadData('any.tool', { ok: true }), false);
    assert.equal(hasDisplayableReadData('any.tool', null), false);
  });
});

describe('ways to reach the assistant', () => {
  test('every advertised shortcut is reachable through the nav registry', () => {
    const group = NAV_GROUPS.find(g => g.id === 'intelligence')!;
    const plan = group.items[0];
    // The shortcut shown in the command palette and help dialog must resolve to
    // a real destination: "G A" sent the user nowhere until it was wired.
    assert.equal(plan.shortcut, 'G A');
    assert.equal(navItemHrefForRoute(plan.route), '/intelligence');
  });

  test('the command palette resolves aliases to the page they mean', () => {
    assert.equal(navItemHrefForRoute('/intelligence/approvals'), APPROVALS_ROUTE);
    assert.equal(navItemHrefForRoute('/intelligence'), '/intelligence');
    // Unknown routes are passed through untouched.
    assert.equal(navItemHrefForRoute('/not-a-nav-route'), '/not-a-nav-route');
  });
});
