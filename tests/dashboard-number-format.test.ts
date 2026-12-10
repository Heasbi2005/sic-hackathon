import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDashboardNumber, formatDashboardInteger } from '../src/utils/dashboardNumberFormat';

test('formats dashboard numbers in the selected English locale with fixed precision', () => {
  assert.equal(formatDashboardNumber(1234.5, 'en', 2), '1,234.50');
});

test('formats dashboard integers with Arabic locale digits and grouping', () => {
  assert.equal(formatDashboardInteger(1234, 'ar'), '١٬٢٣٤');
});

test('normalizes non-finite dashboard values to zero', () => {
  assert.equal(formatDashboardNumber(Number.NaN, 'en', 2), '0.00');
});
