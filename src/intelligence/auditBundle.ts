/**
 * src/intelligence/auditBundle.ts — the exportable record of a plan.
 *
 * ## Why the design notes move here
 *
 * A plan carries two very different kinds of "warning":
 *
 *   1. something wrong with THIS tenant's data (a product with no cost);
 *   2. a capability the product does not have at all (no reservations, no
 *      warehouse dimension, no price elasticity).
 *
 * (1) belongs on the screen — it is a chore with a fix. (2) does not: it is true
 * of every tenant, every day, and it will still be true next month. Leaving it on
 * the plan screen means every owner reads five permanent caveats every time they
 * open a plan, and learns to ignore the warning area — which is where the one
 * warning that matters would appear.
 *
 * They must not be deleted, though. An auditor reviewing a decision needs to know
 * the engine could not see reserved stock when it recommended a price cut. So the
 * export — the artifact that goes to an accountant, an auditor or the agent that
 * reads the plan programmatically — carries both, clearly separated, plus the
 * versions needed to reproduce the numbers.
 *
 * Pure: builds an object, no file I/O, so the shape is testable.
 */

import { summarizeWarnings, type WarningSummary } from './warningGuide';
import type { InventoryPlan } from './types';

export interface AuditBundle {
  /** Format marker, so a reader knows what it is holding. */
  format: 'hesabi.intelligence.audit-plan';
  formatVersion: 1;
  exportedAt: string;
  /** What is needed to reproduce this plan exactly. */
  reproducibility: {
    planHash: string;
    snapshotHash: string;
    analysisDate: string;
    rulesetVersion: string;
    algorithmVersion: string;
    configurationVersion: string;
  };
  tenantId: string;
  planId: string;
  status: string;
  summary: InventoryPlan['summary'];
  /** Every action, unchanged — this is the record of what was recommended. */
  actions: InventoryPlan['actions'];
  /**
   * Warnings split by who can act on them. `data` is what the owner must fix;
   * `design` is what the engine could not see when it decided.
   */
  warnings: {
    data: Array<{ code: string; title: string; consequence: string; productIds: string[]; raw: string }>;
    design: Array<{ code: string; title: string; consequence: string; raw: string }>;
    info: Array<{ code: string; title: string; consequence: string; raw: string }>;
    counts: { data: number; design: number; info: number; total: number };
  };
  /** The raw warnings exactly as stored, so nothing is lost in translation. */
  rawWarnings: unknown;
}

const asExplanation = (entry: WarningSummary['data'][number]) => ({
  code: entry.code,
  title: entry.title,
  consequence: entry.consequence,
  productIds: entry.productIds,
  raw: entry.raw,
});

/**
 * @param plan a plan as returned by the API
 * @param exportedAt ISO timestamp; injected so the bundle is deterministic in tests
 */
export function buildAuditBundle(plan: InventoryPlan, exportedAt: string): AuditBundle {
  const warnings = summarizeWarnings((plan as { dataQuality?: unknown }).dataQuality as never);

  return {
    format: 'hesabi.intelligence.audit-plan',
    formatVersion: 1,
    exportedAt,
    reproducibility: {
      planHash: plan.planHash,
      snapshotHash: plan.snapshotHash,
      analysisDate: plan.analysisDate,
      rulesetVersion: plan.rulesetVersion,
      algorithmVersion: plan.algorithmVersion,
      configurationVersion: plan.configurationVersion,
    },
    tenantId: plan.tenantId,
    planId: plan.id,
    status: plan.status,
    summary: plan.summary,
    actions: plan.actions,
    warnings: {
      data: warnings.data.map(asExplanation),
      design: warnings.design.map(({ productIds: _ignored, ...rest }) => ({
        code: rest.code,
        title: rest.title,
        consequence: rest.consequence,
        raw: rest.raw,
      })),
      info: warnings.info.map(({ productIds: _ignored, ...rest }) => ({
        code: rest.code,
        title: rest.title,
        consequence: rest.consequence,
        raw: rest.raw,
      })),
      counts: {
        data: warnings.data.length,
        design: warnings.design.length,
        info: warnings.info.length,
        total: warnings.totalCount,
      },
    },
    rawWarnings: plan.dataQuality,
  };
}

/** Filename that identifies the plan, its date and its hash prefix. */
export function auditBundleFilename(plan: Pick<InventoryPlan, 'analysisDate' | 'planHash'>): string {
  const hash = (plan.planHash || '').slice(0, 8) || 'nohash';
  return `inventory-plan-audit-${plan.analysisDate}-${hash}.json`;
}
