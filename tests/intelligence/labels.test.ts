/**
 * tests/intelligence/labels.test.ts
 *
 * The plan tab shows each recommendation with the numbers the engine used, and
 * labels them. The engine emits those labels in English (they are also the
 * contract for the agent tools and the audit trail), so any label without a
 * translation is printed as a raw English key in an otherwise Arabic screen.
 *
 * That is exactly what happened: six labels introduced by the OR upgrade
 * (safety stock, demand variability, s/S targets, replenishment policy) had no
 * entry, so the newest rules were the least readable ones.
 *
 * This test reads the engine source rather than a hand-kept list, so a new rule
 * that emits a new label fails here instead of shipping as untranslated text.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  EVIDENCE_GROUP_ORDER,
  buildCalculationSteps,
  buildWhyExplanation,
  evidenceGroup,
  formatEvidenceValue,
  translateEvidenceLabel,
} from '../../src/intelligence/explain';
import { actionCountLabel } from '../../src/pages/IntelligencePage';
import type { InventoryPlanAction } from '../../src/intelligence/types';

/** Every `label: '…'` the engine can emit as evidence. */
function emittedEvidenceLabels(): string[] {
  const sources = ['src/intelligence/rules.ts', 'src/intelligence/actions.ts'].map(file =>
    readFileSync(file, 'utf8'),
  );
  const labels = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(/label:\s*'([^']+)'/g)) labels.add(match[1]);
  }
  return [...labels].sort();
}

describe('plan evidence labels', () => {
  test('the engine emits a known, non-trivial set of evidence labels', () => {
    const labels = emittedEvidenceLabels();
    assert.ok(labels.length >= 25, `only found ${labels.length} labels — did the scanner break?`);
    assert.ok(labels.includes('Available quantity'));
    assert.ok(labels.includes('Safety stock basis'));
  });

  test('every label the engine emits has an Arabic translation', () => {
    const untranslated = emittedEvidenceLabels().filter(
      label => translateEvidenceLabel(label) === label,
    );
    assert.deepEqual(
      untranslated,
      [],
      `these evidence labels would print as English keys on an Arabic screen: ${untranslated.join(', ')}`,
    );
  });

  test('translations are Arabic, not a copy of the key', () => {
    for (const label of emittedEvidenceLabels()) {
      const translated = translateEvidenceLabel(label);
      assert.match(translated, /[\u0600-\u06FF]/, `${label} → "${translated}" is not Arabic`);
    }
  });

  test('unknown labels degrade safely instead of printing undefined', () => {
    assert.equal(translateEvidenceLabel('Some future metric'), 'Some future metric');
  });

  test('engine codes in values are explained, and numbers are left alone', () => {
    assert.equal(formatEvidenceValue('not available (zero demand)'), 'غير متاح (لا توجد مبيعات)');
    assert.equal(formatEvidenceValue('12.500'), '12.500', 'a quantity must not be rewritten');
    assert.equal(formatEvidenceValue('-420.00'), '-420.00', 'a signed amount keeps its sign');
    // The pluralisation rewrite must not corrupt a unit that merely contains "day".
    assert.equal(formatEvidenceValue('3 days'), '3 يوم');
    assert.equal(formatEvidenceValue('22 day(s)'), '22 يوم');
    assert.equal(formatEvidenceValue('30 day(s)'), '30 يوم');
    assert.ok(!formatEvidenceValue('22 day(s)').includes('(s)'));
  });

  test('every action type can explain itself in Arabic', () => {
    const actionTypes: InventoryPlanAction['actionType'][] = [
      'price_reduction',
      'supplier_return',
      'warehouse_transfer',
      'replenish',
      'stop_replenishment',
      'quarantine_disposal',
      'promotion_review',
      'margin_review',
      'hold_review',
    ];
    for (const actionType of actionTypes) {
      const action = {
        actionType,
        productName: 'شيبسي كبير',
        condition: 'overstock',
        proposedQuantityMilli: 12_000,
        proposedPriceCents: null,
        evidence: [
          { label: 'Available quantity', value: '40.000', source: 'stock' },
          { label: 'Days of cover', value: '9.0', source: 'stock / sales' },
        ],
        financial: {
          currentPriceCents: 550,
          proposedPriceCents: 500,
          proposedDiscountPct: 9,
          minimumPriceCents: 450,
          unitCostCents: 400,
          inventoryValueAtRiskCents: 22000,
        },
        calculationTrace: { result: 'ok' },
      } as unknown as InventoryPlanAction;

      const why = buildWhyExplanation(action);
      assert.match(why, /[\u0600-\u06FF]/, `${actionType} explanation is not Arabic`);
      assert.ok(why.includes('شيبسي كبير'), `${actionType} explanation does not name the product`);
    }
  });
});

describe('plan tab presentation', () => {
  test('every evidence label falls into a group that is shown', () => {
    for (const label of emittedEvidenceLabels()) {
      const group = evidenceGroup(label);
      assert.ok(
        EVIDENCE_GROUP_ORDER.includes(group),
        `${label} → group "${group}" is not in the render order, so it would never be drawn`,
      );
    }
  });

  test('grouping covers the engine, and unknown labels still render (other)', () => {
    assert.equal(evidenceGroup('Available quantity'), 'stock');
    assert.equal(evidenceGroup('Days of cover'), 'demand');
    assert.equal(evidenceGroup('Safety stock basis'), 'policy');
    assert.equal(evidenceGroup('Unit cost'), 'money');
    assert.equal(evidenceGroup('Some future metric'), 'other');
    assert.ok(EVIDENCE_GROUP_ORDER.includes('other'));
  });

  test('Arabic recommendation counts inflect correctly', () => {
    assert.equal(actionCountLabel(0), 'لا توجد توصيات');
    assert.equal(actionCountLabel(1), 'توصية واحدة');
    assert.equal(actionCountLabel(2), 'توصيتان');
    assert.equal(actionCountLabel(3), '3 توصيات');
    assert.equal(actionCountLabel(10), '10 توصيات');
    assert.equal(actionCountLabel(11), '11 توصية');
    assert.equal(actionCountLabel(120), '120 توصية');
  });
});

/**
 * A stored action can carry no `calculationTrace.result` — older records, or a
 * candidate that produced no summary sentence. Reading it directly threw inside
 * the render tree and blanked the whole plan tab, so one malformed action hid
 * every other recommendation.
 */
describe('explanations degrade instead of crashing', () => {
  const bare = {
    id: 'act-bare',
    actionType: 'hold_review' as const,
    condition: 'overstock' as const,
    priority: { class: 'medium' as const, rule: 'OVERSTOCK' },
    proposedQuantityMilli: 1000,
    proposedPriceCents: null,
    executionSupported: false,
    executionNote: '',
    evidence: [],
    assumptions: [],
    calculationTrace: {} as any,
    financial: {} as any,
    sourceState: {},
  } as any;

  test('an action with no trace result still explains itself', () => {
    const steps = buildCalculationSteps(bare);
    assert.equal(typeof steps.result, 'string');
    assert.ok(steps.result.length > 0, 'a blank result is what crashed the page');
  });

  test('a non-string trace result is not trusted', () => {
    const steps = buildCalculationSteps({ ...bare, calculationTrace: { result: 42 } as any });
    assert.equal(typeof steps.result, 'string');
  });

  test('the price-reduction path is equally safe', () => {
    const steps = buildCalculationSteps({
      ...bare,
      actionType: 'price_reduction',
      financial: {} as any,
    });
    assert.equal(typeof steps.result, 'string');
  });
});
