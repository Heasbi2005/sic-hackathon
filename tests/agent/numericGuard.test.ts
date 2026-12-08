/**
 * Phase 2 — "the assistant may not invent numbers" enforcement.
 *
 * These tests pin the behaviour of the numeric grounding gate: which tokens
 * count as claims, what counts as support, and that the gate fails closed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkNumericGrounding,
  extractClaims,
  groundedNumbers,
} from '../../src/agent/gate/numericGuard';
import type { ReadEnvelope, ProposalEnvelope } from '../../src/agent/core/types';

function read(tool: string, result: unknown): ReadEnvelope {
  return { ok: true, mode: 'read', tool, result };
}

const PLAN_READ = read('intelligence.get_plan', {
  planHash: 'f0e1d2c3b4a59687',
  summary: { actionsProposed: 3, totalNetBenefitCents: 125050, criticalIssues: 1 },
  actions: [
    {
      action_id: 'act-9f2a11cd44',
      product_name: 'عصير برتقال 1 لتر',
      quantity: 617,
      proposed_price: 7.78,
      priority_class: 'critical',
      inventory_value_at_risk: 3856.25,
      evidence: [{ label: 'Days of cover', value: '30.5', source: 'products.quantity' }],
    },
  ],
});

describe('claim extraction', () => {
  test('finds standalone quantities, money and percentages', () => {
    const claims = extractClaims('اطلب 617 وحدة بسعر 7.78 جنيه أي خصم 22.22%');
    assert.deepEqual(claims.map((c) => c.raw), ['617', '7.78', '22.22%']);
    assert.deepEqual(claims.map((c) => c.value), [617, 7.78, 22.22]);
  });

  test('ignores identifiers, hashes, ISO dates and bare years', () => {
    const claims = extractClaims(
      'الخطة act-9f2a11cd44 هاش f0e1d2c3b4a59687 بتاريخ 2026-12-05 والسنة 2026 والصنف SKU-1042',
    );
    assert.deepEqual(claims, [], 'no numeric claim may be extracted from metadata');
  });

  test('ignores list ordinals so enumeration is not a claim', () => {
    assert.deepEqual(extractClaims('1. أولاً\n2) ثانياً\n3- ثالثاً'), []);
  });

  test('handles grouped numbers and thousands separators', () => {
    const claims = extractClaims('القيمة 12,500.50 جنيه');
    assert.equal(claims.length, 1);
    assert.equal(claims[0].value, 12500.5);
  });
});

describe('grounded number collection', () => {
  test('collects numbers and numeric strings from nested tool results', () => {
    const grounded = groundedNumbers([PLAN_READ]);
    assert.ok(grounded.has(617));
    assert.ok(grounded.has(7.78));
    assert.ok(grounded.has(30.5), 'numeric strings are data too');
    assert.ok(grounded.has(125050));
  });

  test('does not launder numbers out of prose inside a result', () => {
    const prose = read('reports.stock_summary', {
      note: 'Recommended order of 999 units because of the 42 day gap',
    });
    const grounded = groundedNumbers([prose]);
    assert.equal(grounded.has(999), false);
    assert.equal(grounded.has(42), false);
  });

  test('includes the proposal preview but never the LLM-authored text', () => {
    const proposal: ProposalEnvelope = {
      ok: true,
      mode: 'write',
      proposal_id: 'prop-1',
      status: 'pending_approval',
      risk_tier: 2,
      payload_hash: 'abc',
      nonce: 'n',
      expires_at: '2026-12-09T00:00:00.000Z',
      preview: { kind: 'stock', expected_balance: 700 },
    };
    const grounded = groundedNumbers([], [proposal]);
    assert.ok(grounded.has(700));
  });
});

describe('grounding enforcement', () => {
  test('accepts an answer that only quotes tool numbers', () => {
    const result = checkNumericGrounding(
      'الصنف عصير برتقال يحتاج إعادة طلب 617 وحدة بسعر 7.78، وقيمة المخزون المعرضة للخطر 3856.25 جنيه.',
      [PLAN_READ],
    );
    assert.equal(result.ok, true, JSON.stringify(result.ungrounded));
    assert.ok(result.checked >= 3);
  });

  test('allows display rounding of a tool value', () => {
    const result = checkNumericGrounding('المخزون المعرض للخطر 3856 جنيه تقريباً', [PLAN_READ]);
    assert.equal(result.ok, true);
  });

  test('rejects an invented quantity', () => {
    const result = checkNumericGrounding('اطلب 750 وحدة', [PLAN_READ]);
    assert.equal(result.ok, false);
    assert.deepEqual(result.ungrounded.map((c) => c.value), [750]);
  });

  test('rejects an invented price and reports every offending token', () => {
    const result = checkNumericGrounding('اطلب 617 وحدة بسعر 9.20 جنيه وتكلفة 9200', [PLAN_READ]);
    assert.equal(result.ok, false);
    assert.deepEqual(result.ungrounded.map((c) => c.value).sort(), [9.2, 9200]);
  });

  test('a run with no reads cannot support any number', () => {
    const result = checkNumericGrounding('المخزون يكفي 45 يوم', []);
    assert.equal(result.ok, false);
    assert.deepEqual(result.ungrounded.map((c) => c.value), [45]);
  });

  test('extra values can be seeded by the orchestrator', () => {
    const result = checkNumericGrounding('وجدت 3 أصناف', [], [], [3]);
    assert.equal(result.ok, true);
  });

  test('never throws on pathological input', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    assert.doesNotThrow(() => groundedNumbers([read('x', circular)]));
    assert.doesNotThrow(() => checkNumericGrounding(''.padEnd(5000, '1 '), [PLAN_READ]));
  });
});
