/**
 * tests/intelligence/audit-bundle.test.ts
 *
 * The design notes are being taken off the plan screen. They must still reach the
 * audit trail, because an auditor reviewing a price recommendation needs to know
 * the engine could not see reserved stock when it made it. These tests pin that
 * nothing is lost in the move, and that the export is reproducible.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuditBundle, auditBundleFilename } from '../../src/intelligence/auditBundle';

const plan = {
  id: 'plan-1',
  tenantId: 't1',
  analysisDate: '2026-12-08',
  status: 'proposed',
  planHash: 'abcdef1234567890',
  snapshotHash: 'snap-hash',
  rulesetVersion: 'rules-2026-12-09.3',
  algorithmVersion: 'engine-1.4.0',
  configurationVersion: 'cfg-7',
  summary: { productsAnalyzed: 13, actionsProposed: 15, criticalIssues: 2, dataQualityWarnings: 7 },
  actions: [
    { id: 'act-1', productId: 'PRD-1', productName: 'كيك', potentialRecovery: 25985 },
  ],
  dataQuality: [
    { code: 'missing_price', severity: 'warning', productId: 'PRD-1', message: 'no price' },
    { code: 'no_reservations', severity: 'info', message: 'no reservations' },
    { code: 'no_warehouse_dimension', severity: 'warning', message: 'no warehouses' },
  ],
} as any;

describe('audit bundle', () => {
  test('carries everything needed to reproduce the plan', () => {
    const bundle = buildAuditBundle(plan, '2026-12-08T10:00:00.000Z');
    assert.equal(bundle.format, 'hesabi.intelligence.audit-plan');
    assert.equal(bundle.formatVersion, 1);
    assert.equal(bundle.reproducibility.planHash, plan.planHash);
    assert.equal(bundle.reproducibility.snapshotHash, plan.snapshotHash);
    assert.equal(bundle.reproducibility.rulesetVersion, plan.rulesetVersion);
    assert.equal(bundle.reproducibility.algorithmVersion, plan.algorithmVersion);
    assert.equal(bundle.reproducibility.configurationVersion, plan.configurationVersion);
  });

  test('the design notes removed from the screen are preserved in the export', () => {
    const bundle = buildAuditBundle(plan, '2026-12-08T10:00:00.000Z');
    assert.equal(bundle.warnings.design.length, 2);
    assert.deepEqual(bundle.warnings.design.map(entry => entry.code).sort(), [
      'no_reservations',
      'no_warehouse_dimension',
    ]);
    // And each says what it could not see, not just a code.
    for (const entry of bundle.warnings.design) {
      assert.ok(entry.consequence.length > 0, `${entry.code} lost its explanation`);
    }
  });

  test('data problems and design limitations stay separate', () => {
    const bundle = buildAuditBundle(plan, '2026-12-08T10:00:00.000Z');
    assert.equal(bundle.warnings.data.length, 1);
    assert.equal(bundle.warnings.data[0].code, 'missing_price');
    assert.deepEqual(bundle.warnings.data[0].productIds, ['PRD-1']);
    assert.deepEqual(bundle.warnings.counts, { data: 1, design: 2, info: 0, total: 3 });
  });

  test('the raw warnings survive verbatim, so translation can never lose a fact', () => {
    const bundle = buildAuditBundle(plan, '2026-12-08T10:00:00.000Z');
    assert.deepEqual(bundle.rawWarnings, plan.dataQuality);
    const rawMessage = (bundle.rawWarnings as any[]).find(w => w.code === 'missing_price').message;
    assert.equal(rawMessage, 'no price');
  });

  test('actions and summary are exported unchanged', () => {
    const bundle = buildAuditBundle(plan, '2026-12-08T10:00:00.000Z');
    assert.deepEqual(bundle.actions, plan.actions);
    assert.deepEqual(bundle.summary, plan.summary);
  });

  test('the same plan exports the same bundle twice', () => {
    const at = '2026-12-08T10:00:00.000Z';
    assert.deepEqual(buildAuditBundle(plan, at), buildAuditBundle(plan, at));
  });

  test('a plan with no warnings still exports', () => {
    const bare = { ...plan, dataQuality: [] };
    const bundle = buildAuditBundle(bare as any, '2026-12-08T10:00:00.000Z');
    assert.deepEqual(bundle.warnings.counts, { data: 0, design: 0, info: 0, total: 0 });
    assert.deepEqual(bundle.rawWarnings, []);
  });

  test('the filename identifies plan, date and hash prefix', () => {
    assert.equal(auditBundleFilename(plan), 'inventory-plan-audit-2026-12-08-abcdef12.json');
    // No hash must not produce "undefined" in a filename.
    const noHash = auditBundleFilename({ analysisDate: '2026-12-08', planHash: '' });
    assert.ok(!/undefined/.test(noHash));
    assert.match(noHash, /nohash/);
  });
});
