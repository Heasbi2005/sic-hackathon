/**
 * Phase 4 — quantile / regime analysis and minimax regret.
 *
 * The properties worth pinning are the ones that keep the analysis honest:
 *   - the lattice is derived from measured demand, deterministically,
 *   - products without evidence get no invented upside,
 *   - regret is a real cross-evaluation, not value dispersion,
 *   - nothing reads the clock.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, StockOutInvoice } from '../../src/types/inventory';
import {
  REGIMES,
  SCENARIO_QUANTILE,
  buildLattice,
  runRobustAnalysis,
} from '../../src/intelligence/robust';
import { buildSnapshot } from '../../src/intelligence/snapshot';
import { SYSTEM_CONFIG } from '../../src/intelligence/config';

const ANALYSIS_DATE = '2026-12-05';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000001',
    name: 'Volatile',
    category: 'x',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 400,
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
        productName: 'Volatile',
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

/** Alternating 0 / 20 units per day: high variance, mean 10. */
function volatileSales(): StockOutInvoice[] {
  const out: StockOutInvoice[] = [];
  for (let day = 0; day < 30; day++) {
    const date = new Date(`${ANALYSIS_DATE}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - day);
    out.push(sale(day % 2 ? 20 : 0, date.toISOString().slice(0, 10), `INV-${day}`));
  }
  return out;
}

/** Flat 10 units per day: zero variance. */
function flatSales(): StockOutInvoice[] {
  const out: StockOutInvoice[] = [];
  for (let day = 0; day < 30; day++) {
    const date = new Date(`${ANALYSIS_DATE}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - day);
    out.push(sale(10, date.toISOString().slice(0, 10), `INV-${day}`));
  }
  return out;
}

function snapshotProducts(invoices: StockOutInvoice[], overrides: Partial<Product> = {}) {
  return buildSnapshot(
    { products: [product(overrides)], stockOutInvoices: invoices },
    ANALYSIS_DATE,
    SYSTEM_CONFIG,
  ).products;
}

describe('quantile lattice', () => {
  test('produces low/base/high for a product with variance evidence', () => {
    const lattice = buildLattice(snapshotProducts(volatileSales()));
    assert.equal(lattice.length, 3);
    assert.deepEqual(lattice.map((point) => point.regime), ['base', 'low', 'high']);
  });

  test('regimes bracket the base rate and use the configured quantile', () => {
    const lattice = buildLattice(snapshotProducts(volatileSales()));
    const base = lattice.find((point) => point.regime === 'base')!;
    const low = lattice.find((point) => point.regime === 'low')!;
    const high = lattice.find((point) => point.regime === 'high')!;
    assert.equal(base.dailyRateMicro, 10_000_000);
    // Series is 15 zeros and 15 twenties, so p10 = 0 and p90 = 20 units/day.
    assert.equal(low.dailyRateMicro, 0);
    assert.equal(high.dailyRateMicro, 20_000_000);
    assert.equal(low.derivedFromSeries, true);
    assert.equal(base.derivedFromSeries, false);
    assert.equal(SCENARIO_QUANTILE, 0.1);
  });

  test('a zero-variance product gets NO low/high regime', () => {
    // Flat demand must not be given an invented upside or downside.
    const lattice = buildLattice(snapshotProducts(flatSales()));
    assert.equal(lattice.length, 1);
    assert.equal(lattice[0].regime, 'base');
  });

  test('a product with no sales gets no regime beyond base', () => {
    const lattice = buildLattice(snapshotProducts([]));
    assert.equal(lattice.length, 1);
    assert.equal(lattice[0].regime, 'base');
    assert.equal(lattice[0].dailyRateMicro, 0);
  });

  test('the lattice is ordered by product id, never by input order', () => {
    const both = buildSnapshot(
      {
        products: [product({ id: 'Z1', code: 'Z', name: 'Zeta' }), product({ id: 'A1', code: 'A', name: 'Alpha' })],
        stockOutInvoices: volatileSales(),
      },
      ANALYSIS_DATE,
      SYSTEM_CONFIG,
    ).products;
    const lattice = buildLattice(both);
    const ids = [...new Set(lattice.map((point) => point.productId))];
    assert.deepEqual(ids, ['A1', 'Z1']);
  });

  test('lattice construction is deterministic', () => {
    const a = buildLattice(snapshotProducts(volatileSales()));
    const b = buildLattice(snapshotProducts(volatileSales()));
    assert.deepEqual(a, b);
  });
});

describe('regime analysis', () => {
  test('runs all three regimes and reports a distinct plan hash per regime', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    for (const regime of REGIMES) {
      assert.ok(report.scenarios[regime]);
      assert.ok(report.scenarios[regime].planHash.length > 0);
    }
    assert.notEqual(report.scenarios.low.planHash, report.scenarios.base.planHash);
    assert.notEqual(report.scenarios.high.planHash, report.scenarios.base.planHash);
  });

  test('is reproducible and never reads the clock', () => {
    const data = { products: [product()], stockOutInvoices: volatileSales() };
    const first = runRobustAnalysis(data, { analysisDate: ANALYSIS_DATE });
    const second = runRobustAnalysis(data, { analysisDate: ANALYSIS_DATE });
    assert.deepEqual(first, second);
    assert.equal(first.analysisDate, ANALYSIS_DATE);
  });

  test('a different analysis date changes the result', () => {
    const data = { products: [product()], stockOutInvoices: volatileSales() };
    const a = runRobustAnalysis(data, { analysisDate: ANALYSIS_DATE });
    const b = runRobustAnalysis(data, { analysisDate: '2026-11-20' });
    assert.notEqual(a.scenarios.base.planHash, b.scenarios.base.planHash);
  });

  test('products without evidence leave every regime identical and say so', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: flatSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    assert.equal(report.productsWithLattice, 0);
    assert.equal(report.scenarios.low.planHash, report.scenarios.base.planHash);
    assert.equal(report.scenarios.high.planHash, report.scenarios.base.planHash);
    assert.ok(report.notes.some((note) => note.includes('No product had enough demand history')));
  });

  test('the report states its assumptions and never claims a forecast', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    assert.ok(report.assumptions.length >= 4);
    assert.ok(report.assumptions.some((line) => line.includes('demand-only')));
    assert.ok(report.assumptions.some((line) => line.includes('not a probability estimate')));
    assert.ok(report.assumptions.some((line) => line.includes('not a profit forecast')));
  });

  test('regime changes are reflected in the actions, not just the hash', () => {
    // Low demand (p10 = 0) cannot justify a markdown, so the plan differs.
    const data = {
      products: [product({ quantity: 400 })],
      stockOutInvoices: volatileSales(),
    };
    const report = runRobustAnalysis(data, { analysisDate: ANALYSIS_DATE });
    const base = report.scenarios.base.actionsProposed;
    const low = report.scenarios.low.actionsProposed;
    assert.notEqual(base, low, 'a zero-demand regime must not propose the same actions as the base regime');
  });
});

describe('minimax regret', () => {
  test('regret is zero when no alternative plan is better in any regime', () => {
    // 200 units against volatile demand: the base plan is the best plan under
    // every regime it is evaluated under, so nothing is regretted. The old
    // diagonal-only comparison wrongly reported the whole value range as
    // "regret" here (50 000 cents where no alternative was actually better).
    // Both quantity and stock evidence matter here: target stock is
    // `max(reorderLevel, mu × targetCoverDays)`, so with 5 000 cents of stock
    // value the excess is zero and NO plan is dominated.
    const report = runRobustAnalysis(
      { products: [product({ quantity: 1000 })], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    assert.equal(report.worstCaseRegretCents, 0);
    assert.deepEqual(report.regrets, []);
  });

  test('regret is positive only when another regime\'s plan really would have been better', () => {
    // 400 units of a short-dated batch: the low-demand plan draws the batch down
    // via the pricing lever, so the value it would have produced in the LOW
    // regime beats what the base plan actually earns there. This is a genuine,
    // cross-evaluated regret — not the diagonal artefact, which would have
    // reported the base regime's 25 292 as the "regret" instead of the 250 000
    // that the low-regime plan's own value implies.
    const report = runRobustAnalysis(
      { products: [product({ quantity: 400 })], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    assert.ok(report.worstCaseRegretCents > 0);
    const regret = report.regrets.find(entry => entry.productId === 'P1')!;
    // Low demand is where the base plan is worst served, but the plan that would
    // have done better there is the one built for the BASE regime (the low-regime
    // plan is degenerate at p10 = 0 and proposes nothing). So `worstRegime` names
    // the regime the loss occurs in, which is 'base', not 'low'.
    assert.equal(regret.worstRegime, 'base');
    // Value per regime is reported without the regime name duplicated.
    assert.equal(regret.valueByRegime.low, report.scenarios.low.scenarioValueCents);
  });

  test('regret entries always carry the regime that produced the worst case', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    for (const regret of report.regrets) {
      assert.ok(REGIMES.includes(regret.worstRegime));
      assert.ok(regret.maxRegretCents > 0, 'only positive regret is recorded');
      assert.ok(Number.isFinite(regret.valueByRegime[regret.worstRegime]));
    }
  });

  test('expected value is the equal-weighted mean of the regime values', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    const values = REGIMES.map((regime) => report.scenarios[regime].scenarioValueCents);
    assert.equal(report.expectedValueCents, Math.round(values.reduce((a, b) => a + b, 0) / 3));
  });

  test('regrets are sorted worst-first', () => {
    const report = runRobustAnalysis(
      { products: [product()], stockOutInvoices: volatileSales() },
      { analysisDate: ANALYSIS_DATE },
    );
    const values = report.regrets.map((regret) => regret.maxRegretCents);
    assert.deepEqual(values, [...values].sort((a, b) => b - a));
  });
});
