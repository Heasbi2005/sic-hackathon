import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_NAV_ITEMS,
  MOBILE_PRIMARY_TAB_PATHS,
  NAV_GROUPS,
  isNavItemVisible,
  isNavPathActive,
  isRouteAllowedForRole,
  resolveLegacyRedirect,
} from '../../src/config/navigation';
import { messages } from '../../src/i18n/dictionary';
import { getGreeting, getGreetingName } from '../../src/components/layout/Header';

test('navigation registry has valid bilingual keys, unique routes, and excludes planned items from visible nav', () => {
  const seenRoutes = new Set<string>();
  const seenIds = new Set<string>();

  for (const group of NAV_GROUPS) {
    assert.ok(group.titleKey in messages.ar, `Missing ar key: ${group.titleKey}`);
    assert.ok(group.titleKey in messages.en, `Missing en key: ${group.titleKey}`);

    for (const item of group.items) {
      assert.ok(!seenIds.has(item.id), `Duplicate nav id: ${item.id}`);
      assert.ok(!seenRoutes.has(item.route), `Duplicate nav route: ${item.route}`);
      seenIds.add(item.id);
      seenRoutes.add(item.route);

      assert.ok(item.labelKey in messages.ar, `Missing ar key: ${item.labelKey}`);
      assert.ok(item.labelKey in messages.en, `Missing en key: ${item.labelKey}`);

      if (item.planned) {
        assert.equal(isNavItemVisible(item, 'admin'), false);
      }
    }
  }

  for (const primaryPath of MOBILE_PRIMARY_TAB_PATHS) {
    assert.ok(
      ALL_NAV_ITEMS.some(item => item.route === primaryPath),
      `Mobile primary path missing from visible NAV_GROUPS: ${primaryPath}`
    );
  }
});

test('navigation visibility and route guards enforce admin, staff, and viewer role rules', () => {
  const salesNew = ALL_NAV_ITEMS.find(i => i.route === '/sales/new')!;
  const purchasesNew = ALL_NAV_ITEMS.find(i => i.route === '/purchases/new')!;
  const dashboardItem = ALL_NAV_ITEMS.find(i => i.route === '/dashboard')!;

  assert.equal(isNavItemVisible(salesNew, 'admin'), true);
  assert.equal(isNavItemVisible(salesNew, 'staff'), true);
  assert.equal(isNavItemVisible(salesNew, 'viewer'), false);

  assert.equal(isNavItemVisible(purchasesNew, 'admin'), true);
  assert.equal(isNavItemVisible(purchasesNew, 'staff'), true);
  assert.equal(isNavItemVisible(purchasesNew, 'viewer'), false);

  assert.equal(isNavItemVisible(dashboardItem, 'viewer'), true);

  assert.equal(isRouteAllowedForRole('/sales/new', 'viewer'), false);
  assert.equal(isRouteAllowedForRole('/sales/new', 'staff'), true);
  assert.equal(isRouteAllowedForRole('/inventory/items/new', 'viewer'), false);
  assert.equal(isRouteAllowedForRole('/owner/production-maintenance', 'staff'), false);
  assert.equal(isRouteAllowedForRole('/owner/production-maintenance', 'admin'), true);
});

test('isNavPathActive and resolveLegacyRedirect map old and new routes cleanly', () => {
  assert.equal(isNavPathActive('/', '/dashboard'), true);
  assert.equal(isNavPathActive('/dashboard', '/dashboard'), true);
  assert.equal(isNavPathActive('/inventory/items', '/inventory/items'), true);
  assert.equal(isNavPathActive('/inventory/items/123', '/inventory/items'), true);
  assert.equal(isNavPathActive('/inventory/movements', '/inventory/items'), false);

  assert.equal(resolveLegacyRedirect('/quick-sell'), '/sales/new');
  assert.equal(resolveLegacyRedirect('/stock-in'), '/purchases/new');
  assert.equal(resolveLegacyRedirect('/invoices', '?type=stock_out&status=outstanding'), '/sales/invoices?status=outstanding');
  assert.equal(resolveLegacyRedirect('/invoices', '?type=purchase'), '/purchases/invoices');
  assert.equal(resolveLegacyRedirect('/invoices', '?status=outstanding'), '/sales/invoices?status=outstanding');
  assert.equal(resolveLegacyRedirect('/smart-returns'), '/sales/returns');
  assert.equal(resolveLegacyRedirect('/inventory', '?status=low'), '/inventory/items?status=low');
  assert.equal(resolveLegacyRedirect('/movements'), '/inventory/movements');
  assert.equal(resolveLegacyRedirect('/inventory-audit'), '/inventory/stocktake');
  assert.equal(resolveLegacyRedirect('/parties', '?tab=accounts'), '/finance/treasury');
  assert.equal(resolveLegacyRedirect('/agent/approvals'), '/intelligence?tab=approvals');
});

test('getGreeting and getGreetingName localize cleanly for Arabic and English', () => {
  const morning = new Date('2026-12-04T09:00:00');
  const evening = new Date('2026-12-04T19:00:00');

  assert.equal(getGreeting('ar', morning), 'صباح الخير');
  assert.equal(getGreeting('ar', evening), 'مساء الخير');
  assert.equal(getGreeting('en', morning), 'Good morning');
  assert.equal(getGreeting('en', evening), 'Good evening');

  assert.equal(getGreetingName('ahmed@store.com'), 'Ahmed');
  assert.equal(getGreetingName('', 'User'), 'User');
});
