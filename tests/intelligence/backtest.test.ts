/**
 * Phase 3 — walk-forward backtest harness.
 *
 * The point of these tests is not that the numbers are flattering; it is that
 * the harness is honest: no look-ahead, no clock, no fabricated expiry, explicit
 * nulls when a metric is undefined, and a stable lattice.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, ProductBatch, StockOutInvoice } from '../../src/types/inventory';
import {
  LookAheadError,
  assertNoLookAhead,
  originLattice,
  runBacktest,
  truncateTo,
} from '../../src/intelligence/backtest';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000001',
    name: 'Milk',
    category: 'dairy',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 200,
    minStockLimit: 20,
    costPrice: 5,
    salePrice: 8,
    status: 'available',
    batches: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Product;
}

function batch(overrides: Partial<ProductBatch> = {}): ProductBatch {
  return {
    id: 'B1',
    productId: 'P1',
    batchNumber: 'B-1',
    expiryDate: '2027-01-15',
    receivedQuantity: 100,
    remainingQuantity: 100,
    unitCost: 5,
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  } as ProductBatch;
}

function sale(quantity: number, date: string, id: string): StockOutInvoice {
  return {
    id,
    invoiceNumber: id,
    customerName: 'c',
    date,
    status: 'confirmed',
    createdAt: `${date}T10:00:00.000Z`,
    items: [
      {
        id: `${id}-1`,
        productId: 'P1',
        productName: 'Milk',
        unit: 'piece',
        quantityMode: 'pieces',
        cartons: 0,
        pieces: quantity,
        quantity,
        piecesPerCarton: 12,
        originalUnitPrice: 8,
        discountType: 'fixed',
        discountValue: 0,
        discountPercentage: 0,
        discountAmount: 0,
        netUnitPrice: 8,
        lineSubtotal: quantity * 8,
        lineDiscount: 0,
        lineNetTotal: quantity * 8,
        returnedQuantity: 0,
        unitCostAtSale: 5,
      },
    ],
  } as StockOutInvoice;
}

/** Dense history: 5 units every day from 2026-06-01 to 2026-12-05. */
function history(): StockOutInvoice[] {
  const out: StockOutInvoice[] = [];
  let index = 0;
  for (let day = 0; ; day++) {
    const date = new Date('2026-06-01T12:00:00.000Z');
    date.setUTCDate(date.getUTCDate() + day);
    const key = date.toISOString().slice(0, 10);
    if (key > '2026-12-05') break;
    out.push(sale(5, key, `INV-${index++}`));
  }
  return out;
}

describe('look-ahead protection', () => {
  test('truncateTo removes future rows instead of erroring', () => {
    // A full history is the normal input to a walk-forward run, so truncation
    // must filter. The strict guarantee lives in assertNoLookAhead.
    const truncated = truncateTo({ products: [product()], stockOutInvoices: history() }, '2026-09-01');
    assert.ok(truncated.stockOutInvoices.length > 0);
    for (const invoice of truncated.stockOutInvoices) {
      assert.ok((invoice.date || '').slice(0, 10) <= '2026-09-01');
    }
  });

  test('assertNoLookAhead throws when future data is present', () => {
    assert.throws(
      () => assertNoLookAhead({ products: [product()], stockOutInvoices: history() }, '2026-09-01'),
      LookAheadError,
    );
  });

  test('the thrown error names the origin and the offending date', () => {
    try {
      assertNoLookAhead({ products: [product()], stockOutInvoices: [sale(5, '2026-10-01', 'X')] }, '2026-09-01');
      assert.fail('expected LookAheadError');
    } catch (error) {
      const err = error as LookAheadError;
      assert.equal(err.name, 'LookAheadError');
      assert.match(err.message, /2026-09-01/);
      assert.match(err.message, /2026-10-01/);
    }
  });

  test('data exactly on the origin is kept', () => {
    const onOrigin = sale(5, '2026-09-01', 'A');
    const truncated = truncateTo({ products: [product()], stockOutInvoices: [onOrigin] }, '2026-09-01');
    assert.equal(truncated.stockOutInvoices.length, 1);
    assert.doesNotThrow(() =>
      assertNoLookAhead({ products: [product()], stockOutInvoices: [onOrigin] }, '2026-09-01'),
    );
  });

  test('movements and purchases are subject to the same rule', () => {
    assert.throws(
      () =>
        assertNoLookAhead(
          {
            products: [product()],
            stockOutInvoices: [],
            movements: [
              {
                id: 'M',
                type: 'stock_in',
                productId: 'P1',
                productCode: 'SKU-1',
                productName: 'Milk',
                quantity: 1,
                previousStock: 0,
                newStock: 1,
                reference: '',
                party: '',
                performedBy: 't',
                timestamp: '2026-10-02T10:00:00.000Z',
              } as never,
            ],
          },
          '2026-09-01',
        ),
      LookAheadError,
    );
  });
});

describe('walk-forward run', () => {
  const origins = ['2026-09-01', '2026-10-01', '2026-11-01'];

  test('runs every origin and records a plan hash', () => {
    const report = runBacktest({ products: [product()], stockOutInvoices: history() }, { origins });
    assert.equal(report.origins, 3);
    assert.equal(report.results.length, 3);
    for (const row of report.results) {
      assert.ok(row.planHash.length > 0);
      assert.equal(row.origin.length, 10);
      assert.ok(row.horizonEnd > row.origin);
    }
  });

  test('is reproducible: same input and origins give an identical report', () => {
    const data = { products: [product()], stockOutInvoices: history() };
    const a = runBacktest(data, { origins });
    const b = runBacktest(data, { origins: [...origins].reverse() });
    assert.deepEqual(
      a.results.map((row) => row.planHash),
      b.results.map((row) => row.planHash),
      'origin order must not change the per-origin result',
    );
    assert.deepEqual(a.metrics, b.metrics);
  });

  test('origin order is normalised oldest-first', () => {
    const report = runBacktest({ products: [product()], stockOutInvoices: history() }, { origins });
    const dates = report.results.map((row) => row.origin);
    assert.deepEqual(dates, [...dates].sort());
  });

  test('the horizon is exclusive on the left and inclusive on the right', () => {
    const report = runBacktest(
      { products: [product()], stockOutInvoices: history() },
      { origins: ['2026-11-01'], horizonDays: 10 },
    );
    assert.equal(report.results[0].horizonEnd, '2026-11-11');
  });

  test('a fixed lattice is stable and never reads the clock', () => {
    const lattice = originLattice('2026-12-05', 3, 30);
    // 2026-12-05 minus 60/30/0 days.
    assert.deepEqual(lattice, ['2026-10-06', '2026-11-05', '2026-12-05']);
    assert.deepEqual(originLattice('2026-12-05', 3, 30), lattice);
  });
});

describe('metrics honesty', () => {
  test('with no expiries, expiry metrics are null rather than a perfect score', () => {
    // A product with no batch expiry dates must not be reported as 100% recall.
    const data = { products: [product({ batches: [] })], stockOutInvoices: history() };
    const report = runBacktest(data, { origins: ['2026-09-01', '2026-10-01'] });
    assert.equal(report.metrics.expiryRecall, null);
    assert.equal(report.metrics.expiryPrecision, null);
    assert.equal(report.metrics.atRiskOverstatement, null);
    assert.ok(report.notes.some((note) => note.includes('No units expired')));
  });

  test('recorded expiries inside the horizon are counted exactly', () => {
    // Batch expires 2026-09-15, i.e. inside the 30-day horizon of 2026-09-01.
    const data = {
      products: [product({ quantity: 150, batches: [batch({ expiryDate: '2026-09-15', remainingQuantity: 150 })] })],
      stockOutInvoices: history(),
    };
    const report = runBacktest(data, { origins: ['2026-09-01'], horizonDays: 30 });
    assert.equal(report.results[0].realisedExpiredMilli, 150_000);
  });

  test('an expiry outside the horizon is not counted', () => {
    const data = {
      products: [product({ quantity: 150, batches: [batch({ expiryDate: '2027-06-01', remainingQuantity: 150 })] })],
      stockOutInvoices: history(),
    };
    const report = runBacktest(data, { origins: ['2026-09-01'], horizonDays: 30 });
    assert.equal(report.results[0].realisedExpiredMilli, 0);
  });

  test('thin origin sets are flagged rather than presented as conclusive', () => {
    const report = runBacktest({ products: [product()], stockOutInvoices: history() }, { origins: ['2026-11-01'] });
    assert.ok(report.notes.some((note) => note.includes('indicative')));
  });

  test('plan stability is null with a single origin and defined with two', () => {
    const single = runBacktest(
      { products: [product({ quantity: 5, minStockLimit: 10 })], stockOutInvoices: history() },
      { origins: ['2026-11-01'] },
    );
    assert.equal(single.metrics.planStability, null);

    const pair = runBacktest(
      { products: [product({ quantity: 5, minStockLimit: 10 })], stockOutInvoices: history() },
      { origins: ['2026-10-01', '2026-11-01'] },
    );
    assert.ok(pair.metrics.planStability !== null);
    assert.ok(pair.metrics.planStability! >= 0 && pair.metrics.planStability! <= 1);
  });

  test('replenishment over-order compares ordered units to units sold', () => {
    const data = {
      products: [product({ quantity: 5, minStockLimit: 10 })],
      stockOutInvoices: history(),
    };
    const report = runBacktest(data, { origins: ['2026-10-01', '2026-11-01'] });
    const ordered = report.results.reduce((sum, row) => sum + row.orderedMilli, 0);
    const sold = report.results.reduce((sum, row) => sum + row.realisedSoldMilli, 0);
    if (ordered > 0 && sold > 0) {
      assert.ok(report.metrics.replenishmentOverOrder !== null);
      assert.ok(report.metrics.replenishmentOverOrder! > 0);
    }
  });

  test('an invalid origin is rejected', () => {
    assert.throws(
      () => runBacktest({ products: [product()], stockOutInvoices: [] }, { origins: ['not-a-date'] }),
      /invalid origin date/,
    );
  });

  test('no origins is an error, not an empty success', () => {
    assert.throws(() => runBacktest({ products: [product()], stockOutInvoices: [] }, { origins: [] }));
  });
});

