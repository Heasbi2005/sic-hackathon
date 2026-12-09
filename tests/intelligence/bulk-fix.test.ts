/**
 * tests/intelligence/bulk-fix.test.ts
 *
 * The danger in a bulk editor is applying one product's number to another. These
 * tests pin the rules that make it safe: only missing fields are asked for, one
 * field's value is never written to the other field, nothing is pre-filled, and a
 * deliberate per-product value is never overwritten by a copy.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBulkRows,
  validateBulkFix,
  copyValueToEmptyRows,
  bulkKey,
  bulkProgress,
} from '../../src/intelligence/bulkFix';

const groups = [
  { productId: 'A', productName: 'كيك', codes: ['missing_price'], fields: [{ field: 'priceCents' as const }] },
  { productId: 'B', productName: 'شيبسي', codes: ['missing_cost'], fields: [{ field: 'costCents' as const }] },
  {
    productId: 'C',
    productName: 'مياه',
    codes: ['missing_price', 'missing_cost'],
    fields: [{ field: 'priceCents' as const }, { field: 'costCents' as const }],
  },
];

describe('bulk rows', () => {
  test('one row per product, with only the fields it is missing', () => {
    const rows = buildBulkRows(groups);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0].fields, ['priceCents']);
    assert.deepEqual(rows[1].fields, ['costCents']);
    assert.deepEqual(rows[2].fields, ['priceCents', 'costCents']);
  });

  test('nothing is pre-filled, so no product inherits another price', () => {
    const rows = buildBulkRows(groups);
    const validation = validateBulkFix(rows, {});
    assert.equal(validation.readyCount, 0);
    assert.equal(validation.canSave, false);
    assert.equal(validation.emptyCount, rows.length);
    for (const row of validation.rows) assert.deepEqual(row.payload, {});
  });

  test('a product with no fixable field is not a row', () => {
    assert.deepEqual(buildBulkRows([{ productId: 'Z', productName: 'z', codes: ['no_reservations'], fields: [] }]), []);
  });

  test('a duplicated product appears once', () => {
    const rows = buildBulkRows([...groups, groups[0]]);
    assert.equal(rows.filter(row => row.productId === 'A').length, 1);
  });
});

describe('validation', () => {
  test('each row sends its own field, never both', () => {
    const rows = buildBulkRows(groups);
    const values = {
      [bulkKey('A', 'priceCents')]: '9.50',
      [bulkKey('B', 'costCents')]: '4.25',
    };
    const validation = validateBulkFix(rows, values);

    const a = validation.rows.find(row => row.productId === 'A')!;
    assert.deepEqual(a.payload, { salePrice: 9.5 }, 'a price must never land in costPrice');
    const b = validation.rows.find(row => row.productId === 'B')!;
    assert.deepEqual(b.payload, { costPrice: 4.25 }, 'a cost must never land in salePrice');
  });

  test('a product missing both gets both, from its own two inputs', () => {
    const rows = buildBulkRows(groups);
    const validation = validateBulkFix(rows, {
      [bulkKey('C', 'priceCents')]: '12',
      [bulkKey('C', 'costCents')]: '9.75',
    });
    const c = validation.rows.find(row => row.productId === 'C')!;
    assert.deepEqual(c.payload, { salePrice: 12, costPrice: 9.75 });
  });

  test('empty rows do not block saving the filled ones', () => {
    const rows = buildBulkRows(groups);
    const validation = validateBulkFix(rows, { [bulkKey('A', 'priceCents')]: '9.50' });
    assert.equal(validation.readyCount, 1);
    assert.equal(validation.emptyCount, 2);
    assert.equal(validation.invalidCount, 0);
    assert.equal(validation.canSave, true, 'a partly-filled batch should still save what is done');
    assert.equal(validation.saveable.length, 1);
  });

  test('a wrong value blocks the whole save, because the user expects it to land', () => {
    const rows = buildBulkRows(groups);
    const validation = validateBulkFix(rows, {
      [bulkKey('A', 'priceCents')]: '9.50',
      [bulkKey('B', 'costCents')]: '0',
    });
    assert.equal(validation.invalidCount, 1);
    assert.equal(validation.canSave, false);
    assert.match(String(validation.rows.find(row => row.productId === 'B')!.errors.costCents), /أكبر من صفر/);
  });

  test('a value typed into a field the product did not need is ignored', () => {
    const rows = buildBulkRows(groups);
    // A only missed price; a stray cost value must not be saved to it.
    const validation = validateBulkFix(rows, {
      [bulkKey('A', 'priceCents')]: '9.50',
      [bulkKey('A', 'costCents')]: '5',
    });
    const a = validation.rows.find(row => row.productId === 'A')!;
    assert.deepEqual(a.payload, { salePrice: 9.5 });
  });

  test('progress counts what is ready', () => {
    const rows = buildBulkRows(groups);
    const validation = validateBulkFix(rows, { [bulkKey('A', 'priceCents')]: '9.50' });
    assert.deepEqual(bulkProgress(validation), { done: 1, total: 3 });
  });
});

describe('copying a value into empty rows', () => {
  test('fills only empty cells, and only for rows that need that field', () => {
    const rows = buildBulkRows(groups);
    const values = { [bulkKey('C', 'costCents')]: '9.75' };
    const next = copyValueToEmptyRows(rows, values, 'costCents', 'C');

    assert.equal(next[bulkKey('B', 'costCents')], '9.75', 'B needs a cost and was empty');
    assert.equal(next[bulkKey('C', 'costCents')], '9.75');
    // A does not need a cost at all — nothing should be written for it.
    assert.equal(next[bulkKey('A', 'costCents')], undefined);
  });

  test('a deliberate per-product value is never overwritten', () => {
    const rows = buildBulkRows(groups);
    const values = {
      [bulkKey('C', 'costCents')]: '9.75',
      [bulkKey('B', 'costCents')]: '3.10',
    };
    const next = copyValueToEmptyRows(rows, values, 'costCents', 'C');
    assert.equal(next[bulkKey('B', 'costCents')], '3.10', 'a typed cost was silently replaced');
  });

  test('copying from an empty source does nothing', () => {
    const rows = buildBulkRows(groups);
    const values = { [bulkKey('B', 'costCents')]: '3.10' };
    const next = copyValueToEmptyRows(rows, values, 'costCents', 'C');
    assert.deepEqual(next, values);
  });

  test('copying does not mutate the input', () => {
    const rows = buildBulkRows(groups);
    const values = { [bulkKey('C', 'costCents')]: '9.75' };
    const before = JSON.stringify(values);
    copyValueToEmptyRows(rows, values, 'costCents', 'C');
    assert.equal(JSON.stringify(values), before);
  });
});
