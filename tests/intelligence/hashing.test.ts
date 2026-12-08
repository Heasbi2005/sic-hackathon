/**
 * Phase 0 leftovers — the hash split.
 *
 * The defect being fixed: a single 64-bit FNV value was used both to match plans
 * within a run and as the identity an approval references, and it hashed
 * *presentation* (evidence labels, traces) as well as decisions. These tests pin
 * the three properties that matter:
 *
 *   1. `decisionHash` ignores presentation changes,
 *   2. `decisionHash` changes when any decision input changes,
 *   3. `artifactHash` covers presentation, so tampering is detectable.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import type { Product, StockOutInvoice } from '../../src/types/inventory';
import { generatePlan, sealPlan, decisionContent } from '../../src/intelligence/plan';
import { computePlan } from '../../src/intelligence/service';
import { sha256Hex, stableHashFast, stableHashStrong } from '../../src/intelligence/hashing';

const ANALYSIS_DATE = '2026-12-05';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'P1',
    code: 'SKU-1',
    barcode: '6221000000001',
    name: 'Milk',
    category: 'dairy',
    unit: 'piece',
    piecesPerCarton: 12,
    quantity: 5,
    minStockLimit: 10,
    costPrice: 5,
    salePrice: 8,
    status: 'available',
    batches: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Product;
}

function sale(quantity: number, id = 'S1'): StockOutInvoice {
  return {
    id,
    invoiceNumber: id,
    customerName: 'c',
    date: '2026-12-01',
    status: 'confirmed',
    createdAt: '2026-12-01T10:00:00.000Z',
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

const options = { tenantId: 'T', createdBy: 'u', planId: 'p', analysisDate: ANALYSIS_DATE };
const data = { products: [product()], stockOutInvoices: [sale(600)] };

describe('hash primitives', () => {
  test('sha256Hex produces the known digest for a known input', async () => {
    // Sanity anchor so a swapped algorithm cannot pass silently.
    assert.equal(
      await sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  test('strong and fast hashes operate on the same canonical bytes', async () => {
    const value = { b: 2, a: 1 };
    // Both must be key-order independent.
    assert.equal(await stableHashStrong(value), await stableHashStrong({ a: 1, b: 2 }));
    assert.equal(stableHashFast(value), stableHashFast({ a: 1, b: 2 }));
    // And differ in length, which is the point: 64 hex chars vs 16.
    assert.equal((await stableHashStrong(value)).length, 64);
    assert.equal(stableHashFast(value).length, 16);
  });
});

describe('decisionHash', () => {
  test('sealPlan attaches both identities', async () => {
    const sealed = await sealPlan(computePlan(data, options));
    assert.equal(typeof sealed.decisionHash, 'string');
    assert.equal(typeof sealed.artifactHash, 'string');
    assert.equal(sealed.decisionHash!.length, 64);
    assert.equal(sealed.artifactHash!.length, 64);
    assert.notEqual(sealed.decisionHash, sealed.artifactHash);
  });

  test('is stable for the same decisions', async () => {
    const a = await sealPlan(computePlan(data, options));
    const b = await sealPlan(computePlan(data, { ...options, planId: 'other' }));
    assert.equal(a.decisionHash, b.decisionHash);
  });

  test('IGNORES presentation changes (reworded evidence, trace, assumptions)', async () => {
    const base = await sealPlan(computePlan(data, options));
    const reworded = await sealPlan(computePlan(data, options));
    // Mutate only presentation, exactly what a copy edit would do.
    reworded.actions = reworded.actions.map((action) => ({
      ...action,
      evidence: action.evidence.map((item) => ({ ...item, label: `${item.label} (edited)` })),
      assumptions: [...action.assumptions, 'An extra explanatory sentence.'],
      calculationTrace: { ...action.calculationTrace, formula: 'reworded formula' },
    }));
    const resealed = await sealPlan(reworded);

    assert.equal(resealed.decisionHash, base.decisionHash, 'a copy edit must not change the decision identity');
    assert.notEqual(resealed.artifactHash, base.artifactHash, 'but the artifact DID change');
  });

  test('CHANGES when a decision input changes', async () => {
    const base = await sealPlan(computePlan(data, options));
    // Different stock -> different order quantity -> different decision.
    const changed = await sealPlan(
      computePlan({ products: [product({ quantity: 40 })], stockOutInvoices: [sale(600)] }, options),
    );
    assert.notEqual(base.decisionHash, changed.decisionHash);
  });

  test('CHANGES when only the priority class changes', async () => {
    const base = await sealPlan(computePlan(data, options));
    const mutated = structuredClone(base);
    mutated.actions = mutated.actions.map((action, index) =>
      index === 0 ? { ...action, priority: { ...action.priority, class: 'low' as const } } : action,
    );
    const resealed = await sealPlan(mutated);
    assert.notEqual(resealed.decisionHash, base.decisionHash);
  });

  test('is independent of action order in the array', async () => {
    const base = await sealPlan(computePlan(data, options));
    const shuffled = structuredClone(base);
    shuffled.actions = [...shuffled.actions].reverse();
    const resealed = await sealPlan(shuffled);
    assert.equal(resealed.decisionHash, base.decisionHash);
  });

  test('decision content exposes no presentation fields', () => {
    const content = decisionContent(computePlan(data, options));
    const serialised = JSON.stringify(content);
    assert.equal(serialised.includes('evidence'), false);
    assert.equal(serialised.includes('calculationTrace'), false);
    assert.equal(serialised.includes('assumptions'), false);
    assert.ok(serialised.includes('quantity'));
  });
});

describe('artifactHash', () => {
  test('detects tampering with a stored quantity', async () => {
    const sealed = await sealPlan(computePlan(data, options));
    const tampered = structuredClone(sealed);
    const target = tampered.actions.find((action) => action.proposedQuantityMilli !== null);
    assert.ok(target);
    target!.proposedQuantityMilli = (target!.proposedQuantityMilli || 0) + 1000;
    const resealed = await sealPlan(tampered);

    assert.notEqual(resealed.artifactHash, sealed.artifactHash, 'the artifact hash must change');
    assert.notEqual(resealed.decisionHash, sealed.decisionHash, 'and so must the decision hash');
  });

  test('is reproducible for an untouched plan', async () => {
    const sealed = await sealPlan(computePlan(data, options));
    const again = await sealPlan(structuredClone(sealed));
    assert.equal(again.artifactHash, sealed.artifactHash);
    assert.equal(again.decisionHash, sealed.decisionHash);
  });

  test('two independent runs on identical inputs agree', async () => {
    // The artifact hash must be a VERIFICATION hash. Before the volatile fields
    // were excluded it included createdAt/snapshotAt/stage durations, so two runs
    // on the same data disagreed and the hash could never confirm anything.
    const first = await sealPlan(generatePlan({ data, ...options }));
    await new Promise(resolve => setTimeout(resolve, 12));
    const second = await sealPlan(generatePlan({ data, ...options }));
    assert.equal(second.artifactHash, first.artifactHash);
    assert.equal(second.decisionHash, first.decisionHash);
    assert.equal(second.planHash, first.planHash);
    // The volatile fields really are different, so this is not a vacuous test.
    assert.notEqual(second.createdAt, first.createdAt);
  });

  test('planHash stays the fast in-run value', () => {
    const plan = computePlan(data, options);
    assert.equal(plan.planHash.length, 16, 'fnv-1a 64 hex');
    assert.equal(plan.decisionHash, undefined, 'generatePlan is synchronous and does not seal');
  });

  test('generatePlan remains synchronous and pure', () => {
    // The deterministic core must not require an await anywhere.
    const result = generatePlan({
      data,
      analysisDate: ANALYSIS_DATE,
      tenantId: 'T',
      createdBy: 'u',
      planId: 'p',
    });
    assert.equal(typeof result.planHash, 'string');
    assert.notEqual(result.planHash, '');
  });
});
