/**
 * tests/intelligence/warning-fix.test.ts
 *
 * The inline fix exists so the owner can correct a blocked field without leaving
 * the plan. These tests cover the two things that would make it dangerous: saving
 * a wrong number, and offering a form for something the data model cannot store.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  fixSpecForWarning,
  groupFixesByProduct,
  parseMoneyInputToCents,
  centsToMoneyInput,
  isUserFixable,
} from '../../src/intelligence/warningFix';

describe('which warnings may be fixed inline', () => {
  test('missing price and missing cost become forms', () => {
    const price = fixSpecForWarning({ code: 'missing_price', productIds: ['PRD-1'] }, { 'PRD-1': 'كيك شوكولاتة' });
    assert.ok(price);
    assert.equal(price.productName, 'كيك شوكولاتة');
    assert.deepEqual(price.fields.map(field => field.field), ['priceCents']);

    const cost = fixSpecForWarning({ code: 'missing_cost', productIds: ['PRD-1'] });
    assert.deepEqual(cost!.fields.map(field => field.field), ['costCents']);
  });

  test('a capability limitation never gets a form', () => {
    for (const code of [
      'no_price_elasticity',
      'no_supplier_return_policy',
      'no_warehouse_dimension',
      'no_reservations',
      'no_open_purchase_orders',
    ]) {
      assert.equal(
        fixSpecForWarning({ code, productIds: ['PRD-1'] }),
        null,
        `${code} is a capability we lack — offering an edit form would be a lie`,
      );
      assert.equal(isUserFixable({ code }), false);
    }
  });

  test('a warning with no product cannot be routed inline', () => {
    assert.equal(fixSpecForWarning({ code: 'missing_price', productIds: [] }), null);
  });

  test("an unknown product falls back to its id rather than showing 'undefined'", () => {
    const spec = fixSpecForWarning({ code: 'missing_price', productIds: ['PRD-xyz'] });
    assert.equal(spec!.productName, 'PRD-xyz');
    assert.ok(!/undefined/.test(spec!.productName));
  });

  test("one dialog per product, covering both gaps at once", () => {
    const groups = groupFixesByProduct(
      [
        { code: 'missing_price', productIds: ['PRD-1'] },
        { code: 'missing_cost', productIds: ['PRD-1'] },
        { code: 'missing_price', productIds: ['PRD-2'] },
        { code: 'no_reservations', productIds: ['PRD-1'] },
      ],
      { 'PRD-1': 'dscsdc' },
    );
    assert.equal(groups.length, 2, 'two products need attention, not four');
    const first = groups.find(group => group.productId === 'PRD-1')!;
    assert.deepEqual(first.fields.map(field => field.field), ['priceCents', 'costCents']);
    assert.equal(first.codes.length, 2);
    assert.equal(first.unblocks.length, 2, 'each gap explains what it unblocks');

    // No duplicates when the same product/code appears twice across plan rows.
    const duped = groupFixesByProduct([
      { code: 'missing_price', productIds: ['PRD-1'] },
      { code: 'missing_price', productIds: ['PRD-1'] },
    ]);
    assert.equal(duped.length, 1);
    assert.equal(duped[0].fields.length, 1);
  });
});

describe('money typed by a shop owner', () => {
  test('plain values become piastres', () => {
    assert.deepEqual(parseMoneyInputToCents('8'), { cents: 800 });
    assert.deepEqual(parseMoneyInputToCents('8.5'), { cents: 850 });
    assert.deepEqual(parseMoneyInputToCents('8.50'), { cents: 850 });
    assert.deepEqual(parseMoneyInputToCents('6.25'), { cents: 625 });
    assert.deepEqual(parseMoneyInputToCents(' 12.75 '), { cents: 1275 });
  });

  test('Arabic-Indic digits and local formatting are accepted', () => {
    assert.deepEqual(parseMoneyInputToCents('٨.٥٠'), { cents: 850 });
    assert.deepEqual(parseMoneyInputToCents('٦٫٢٥'), { cents: 625 }); // Arabic decimal separator
    assert.deepEqual(parseMoneyInputToCents('8,50'), { cents: 850 });
    assert.deepEqual(parseMoneyInputToCents('8.00 ج.م'), { cents: 800 });
    assert.deepEqual(parseMoneyInputToCents('10 EGP'), { cents: 1000 });
  });

  test('no float drift', () => {
    // 0.07 * 100 is 7.000000000000001 in binary floating point.
    assert.deepEqual(parseMoneyInputToCents('0.07'), { cents: 7 });
    assert.deepEqual(parseMoneyInputToCents('1.01'), { cents: 101 });
    assert.deepEqual(parseMoneyInputToCents('1234.56'), { cents: 123456 });
  });

  test('a typo is refused, never silently rounded', () => {
    for (const bad of ['', '   ', 'abc', '8.5.6', '8.555', '--5', '8x', '.50', '12,3,4']) {
      const result = parseMoneyInputToCents(bad);
      assert.ok('error' in result, `"${bad}" must be refused`);
    }
  });

  test('zero is refused because zero is the problem being fixed', () => {
    const result = parseMoneyInputToCents('0');
    assert.ok('error' in result);
    assert.match((result as { error: string }).error, /أكبر من صفر/);
    assert.ok('error' in parseMoneyInputToCents('0.00'));
  });

  test('an implausible price is refused as a likely typo', () => {
    const result = parseMoneyInputToCents('99999');
    assert.ok('error' in result);
    // But a genuinely expensive unit still works.
    assert.deepEqual(parseMoneyInputToCents('9500'), { cents: 950000 });
  });

  test('round-trips the values the engine uses', () => {
    assert.equal(centsToMoneyInput(800), '8.00');
    assert.equal(centsToMoneyInput(625), '6.25');
    assert.equal(centsToMoneyInput(7), '0.07');
    for (const cents of [7, 625, 800, 101, 123456]) {
      const text = centsToMoneyInput(cents);
      assert.deepEqual(parseMoneyInputToCents(text), { cents }, `round trip failed for ${cents}`);
    }
  });

  test('an empty price renders as an empty field, not "0.00"', () => {
    for (const value of [null, undefined, 0, -5, NaN]) {
      assert.equal(centsToMoneyInput(value as any), '');
    }
  });
});
