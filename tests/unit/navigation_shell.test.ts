import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_PRIMARY_TAB_PATHS,
  NAV_GROUPS,
  isNavItemVisible,
  isNavPathActive,
} from '../../src/config/navigation';
import { messages } from '../../src/i18n/dictionary';
import { getGreeting, getGreetingName } from '../../src/components/layout/Header';

test('navigation registry has valid bilingual keys and unique routes', () => {
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();

  for (const group of NAV_GROUPS) {
    assert.ok(group.titleKey in messages.ar, `Missing ar key: ${group.titleKey}`);
    assert.ok(group.titleKey in messages.en, `Missing en key: ${group.titleKey}`);

    for (const item of group.items) {
      assert.ok(!seenIds.has(item.id), `Duplicate nav id: ${item.id}`);
      assert.ok(!seenPaths.has(item.path), `Duplicate nav path: ${item.path}`);
      seenIds.add(item.id);
      seenPaths.add(item.path);

      assert.ok(item.labelKey in messages.ar, `Missing ar key: ${item.labelKey}`);
      assert.ok(item.labelKey in messages.en, `Missing en key: ${item.labelKey}`);
    }
  }

  for (const primaryPath of MOBILE_PRIMARY_TAB_PATHS) {
    assert.ok(seenPaths.has(primaryPath), `Mobile primary path missing from NAV_GROUPS: ${primaryPath}`);
  }
});

test('navigation visibility enforces admin and viewer role rules', () => {
  const allItems = NAV_GROUPS.flatMap(g => g.items);
  // Team moved out of the main menu (reachable from Settings); keep the adminOnly rule covered.
  const teamItem = { ...allItems.find(i => i.path === '/settings')!, path: '/team', adminOnly: true };
  const quickSellItem = allItems.find(i => i.path === '/quick-sell')!;
  const dashboardItem = allItems.find(i => i.path === '/dashboard')!;

  assert.equal(isNavItemVisible(teamItem, 'admin'), true);
  assert.equal(isNavItemVisible(teamItem, 'staff'), false);
  assert.equal(isNavItemVisible(teamItem, 'viewer'), false);

  assert.equal(isNavItemVisible(quickSellItem, 'admin'), true);
  assert.equal(isNavItemVisible(quickSellItem, 'staff'), true);
  assert.equal(isNavItemVisible(quickSellItem, 'viewer'), false);

  assert.equal(isNavItemVisible(dashboardItem, 'viewer'), true);
});

test('isNavPathActive matches dashboard root and nested subpaths without false positives', () => {
  assert.equal(isNavPathActive('/', '/dashboard'), true);
  assert.equal(isNavPathActive('/dashboard', '/dashboard'), true);
  assert.equal(isNavPathActive('/inventory', '/inventory'), true);
  assert.equal(isNavPathActive('/inventory/123', '/inventory'), true);
  assert.equal(isNavPathActive('/inventory-old', '/inventory'), false);
  // Pages removed from the menu highlight their parent entry
  assert.equal(isNavPathActive('/inventory-audit', '/inventory'), true);
  assert.equal(isNavPathActive('/smart-returns', '/invoices'), true);
  assert.equal(isNavPathActive('/suppliers', '/parties'), true);
  assert.equal(isNavPathActive('/suppliers', '/inventory'), false);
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
