/**
 * Every warning the engine can emit must be explainable on screen.
 *
 * The plan screen used to render 7 raw codes flat. Five of them were the engine
 * describing its own data-model limits; only two were the tenant's data. Telling
 * a shop "7 problems" when 5 are permanent design notes is misleading, and it
 * buries the two things they can actually fix.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WARNING_GUIDE, summarizeWarnings } from '../../src/intelligence/warningGuide';

/** Every `code: '…'` literal that the engine can put in a DataQualityWarning. */
function emittedWarningCodes(): string[] {
  const dir = resolve(process.cwd(), 'src/intelligence');
  const codes = new Set<string>();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts')) continue;
    const source = readFileSync(join(dir, file), 'utf8');
    for (const match of source.matchAll(/code:\s*'([a-z_]+)'/g)) codes.add(match[1]);
  }
  return [...codes].sort();
}

describe('every emitted warning code has a plain-language explanation', () => {
  test('no code can reach the screen untranslated', () => {
    const codes = emittedWarningCodes();
    assert.ok(codes.length >= 8, `expected to find the engine's warning codes, found ${codes.length}`);
    const missing = codes.filter(code => !(code in WARNING_GUIDE));
    assert.deepEqual(
      missing,
      [],
      `these codes are emitted but not explained in WARNING_GUIDE: ${missing.join(', ')}`,
    );
  });

  test('no explanation exists for a code the engine never emits', () => {
    // Stale guide entries are dead weight that mislead the next reader.
    const codes = new Set(emittedWarningCodes());
    const orphans = Object.keys(WARNING_GUIDE).filter(code => !codes.has(code));
    assert.deepEqual(orphans, [], `WARNING_GUIDE has entries for codes nothing emits: ${orphans.join(', ')}`);
  });
});

describe('warnings are separated into "your data" and "our design"', () => {
  test('the real tenant case: 2 fixable problems out of 7 warnings', () => {
    const summary = summarizeWarnings([
      { code: 'no_warehouse_dimension', severity: 'warning', message: 'x' },
      { code: 'no_reservations', severity: 'info', message: 'x' },
      { code: 'no_supplier_return_policy', severity: 'info', message: 'x' },
      { code: 'no_price_elasticity', severity: 'info', message: 'x' },
      { code: 'missing_price', severity: 'warning', productId: 'PRD-1', message: 'x' },
      { code: 'no_open_purchase_orders', severity: 'warning', message: 'x' },
      { code: 'missing_cost', severity: 'warning', productId: 'PRD-1', message: 'x' },
    ]);

    assert.equal(summary.totalCount, 7);
    assert.equal(summary.actionableCount, 2, 'only the two product-data warnings are fixable');
    assert.equal(summary.design.length, 5, 'the design notes are kept, not hidden');
    assert.equal(summary.info.length, 0);
    // The KPI must never claim 7 problems.
    assert.match(summary.headline, /2 مشكلات بيانات/);
    assert.ok(!/^\s*7 /.test(summary.headline));
  });

  test('design limitations are never dressed up as chores', () => {
    const summary = summarizeWarnings([
      { code: 'no_warehouse_dimension', severity: 'warning' },
      { code: 'no_reservations', severity: 'info' },
    ]);
    assert.equal(summary.actionableCount, 0);
    for (const entry of summary.design) {
      assert.ok(!entry.route, `${entry.code} must not point at a screen to fix a capability we lack`);
    }
    assert.match(summary.headline, /لا شيء يحتاج تصحيحاً/);
  });

  test('one chore listed once, with the products it applies to', () => {
    const summary = summarizeWarnings([
      { code: 'missing_price', severity: 'warning', productId: 'PRD-1' },
      { code: 'missing_price', severity: 'warning', productId: 'PRD-2' },
      { code: 'missing_cost', severity: 'warning', productId: 'PRD-1' },
    ]);
    assert.equal(summary.data.length, 3, 'each product keeps its own row');
    assert.equal(summary.dataGroups.length, 2, 'but the screen shows two chores');
    const priceGroup = summary.dataGroups.find(group => group.code === 'missing_price')!;
    assert.deepEqual(priceGroup.productIds, ['PRD-1', 'PRD-2']);
    assert.ok(priceGroup.fix, 'a fixable warning must carry a fix');
  });

  test('fixable warnings always say what to do, and blocked ones sort first', () => {
    const summary = summarizeWarnings([
      { code: 'batch_over_available', severity: 'warning', productId: 'A' },
      { code: 'negative_stock', severity: 'blocking', productId: 'B' },
      { code: 'no_reservations', severity: 'info', productId: 'C' },
    ]);
    assert.equal(summary.data[0].code, 'negative_stock', 'blocking comes first');
    for (const entry of summary.data) {
      assert.ok(entry.fix && entry.fix.length > 0, `${entry.code} is fixable but has no fix text`);
      assert.ok(entry.consequence.length > 0);
      assert.ok(entry.title.length > 0);
    }
    // And the design note is not counted as a problem to fix.
    assert.equal(summary.actionableCount, 2);
    assert.equal(summary.design.length, 1);
  });

  test('the raw engine message is preserved for the audit trail', () => {
    const raw = 'Product dscsdc has no selling price; price-based actions are blocked.';
    const summary = summarizeWarnings([{ code: 'missing_price', severity: 'warning', message: raw }]);
    assert.equal(summary.data[0].raw, raw);
  });

  test('an unknown code degrades without crashing or disappearing', () => {
    const summary = summarizeWarnings([{ code: 'something_new', severity: 'warning', message: 'boom' }]);
    assert.equal(summary.totalCount, 1);
    assert.equal(summary.info[0].code, 'something_new');
    assert.match(summary.info[0].raw, /boom/);
  });

  test('no warnings is not an error', () => {
    for (const value of [null, undefined, []]) {
      const summary = summarizeWarnings(value as any);
      assert.equal(summary.totalCount, 0);
      assert.equal(summary.headline, 'لا توجد تحذيرات على البيانات.');
    }
  });

  test('the summary never mutates its input', () => {
    const warnings = [
      { code: 'missing_price', severity: 'warning', productId: 'P1', message: 'm' },
      { code: 'no_reservations', severity: 'info', message: 'n' },
    ];
    const before = JSON.stringify(warnings);
    summarizeWarnings(warnings);
    assert.equal(JSON.stringify(warnings), before);
  });
});
