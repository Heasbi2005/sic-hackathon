/**
 * src/intelligence/dailyBrief.ts — deterministic Daily Brief synthesis.
 *
 * Pure module: no I/O, no clock reads (caller supplies `generatedAt` and
 * `analysisDate`), no LLM calls. Combines the latest deterministic plan and
 * raw operational record timestamps into a typed brief that answers:
 *   1. What needs my attention today?
 *   2. How fresh is the underlying store data?
 *   3. What decisions are waiting, ready to execute, stale, or blocked by data gaps?
 */

import type { AttentionItem } from '../../server/analytics/types';
import type {
  ActionType,
  ConditionType,
  InventoryPlan,
  InventoryPlanAction,
  PlanActionStatus,
  PriorityClass,
} from './types';
import type { PlanningData } from './service';
import { PRIMARY_METRIC_FOR_ACTION, metricForAction } from './metricDictionary';
import { buildWhyExplanation } from './explain';
import { summarizeWarnings } from './warningGuide';

const severityRank: Record<AttentionItem['severity'], number> = {
  danger: 0,
  warning: 1,
  info: 2,
};

export function selectDailyBriefItems(
  items: readonly AttentionItem[],
  limit = 3
): AttentionItem[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 3;
  return [...items]
    .sort((left, right) => severityRank[left.severity] - severityRank[right.severity])
    .slice(0, safeLimit);
}

export interface DailyBriefFreshness {
  latestSalesAt: string | null;
  latestPurchaseAt: string | null;
  latestStockMovementAt: string | null;
  staleSources: Array<'sales' | 'purchases' | 'movements'>;
}

export interface DailyBriefHighlight {
  id: string;
  category: 'risk' | 'opportunity' | 'decision' | 'data_quality';
  titleAr: string;
  titleEn: string;
  explanationAr: string;
  explanationEn: string;
  sourceRefs: Array<{ recordType: string; recordId: string }>;
  relatedPlanId?: string;
  relatedActionId?: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
}

export interface DailyBriefDecision {
  actionId: string;
  productId: string;
  productName: string;
  sku: string;
  actionType: ActionType;
  condition: ConditionType;
  priorityClass: PriorityClass;
  status: PlanActionStatus;
  amountCents: number | null;
  amountKind: string;
  amountLabelAr: string;
  inventoryValueAtRiskCents: number;
  benefitBasis: 'modeled' | 'conditional_unknown_demand';
  demandImpact: 'unknown' | 'modeled';
  executionSupported: boolean;
  why: string;
}

export interface DailyBriefCounts {
  decisionsWaiting: number;
  readyToExecute: number;
  staleDecisions: number;
  dataBlockers: number;
}

export interface DailyBrief {
  generatedAt: string;
  analysisWindow: {
    from: string;
    to: string;
    timezone: string;
  };
  freshness: DailyBriefFreshness;
  planMeta: {
    planId: string;
    analysisDate: string;
    planHash: string;
    status: string;
    source: 'stored' | 'live_preview';
  } | null;
  highlights: DailyBriefHighlight[];
  topDecisions: DailyBriefDecision[];
  counts: DailyBriefCounts;
}

const PRIORITY_WEIGHT: Record<PriorityClass, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const WAITING_STATUSES = new Set<PlanActionStatus>(['proposed', 'awaiting_approval']);
const READY_STATUSES = new Set<PlanActionStatus>(['accepted', 'approved']);

function extractLatestIso(records: unknown): string | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  let bestMs = -Infinity;
  let bestIso: string | null = null;
  for (const row of records) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const raw =
      (typeof rec.createdAt === 'string' && rec.createdAt) ||
      (typeof rec.date === 'string' && rec.date) ||
      (typeof rec.invoiceDate === 'string' && rec.invoiceDate) ||
      (typeof rec.timestamp === 'string' && rec.timestamp) ||
      null;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) continue;
    if (ms > bestMs) {
      bestMs = ms;
      bestIso = new Date(ms).toISOString();
    }
  }
  return bestIso;
}

function computeFreshness(
  data: PlanningData | undefined,
  referenceIso: string,
  staleThresholdDays = 7
): DailyBriefFreshness {
  const latestSalesAt = extractLatestIso(data?.stockOutInvoices);
  const latestPurchaseAt = extractLatestIso(data?.purchaseInvoices);
  const latestStockMovementAt = extractLatestIso(data?.movements);
  const refMs = Date.parse(referenceIso);
  const thresholdMs = staleThresholdDays * 86_400_000;
  const staleSources: DailyBriefFreshness['staleSources'] = [];

  const check = (iso: string | null, key: 'sales' | 'purchases' | 'movements') => {
    if (!iso) {
      staleSources.push(key);
      return;
    }
    if (Number.isFinite(refMs)) {
      const age = refMs - Date.parse(iso);
      if (age > thresholdMs) staleSources.push(key);
    }
  };

  check(latestSalesAt, 'sales');
  check(latestPurchaseAt, 'purchases');
  check(latestStockMovementAt, 'movements');

  return {
    latestSalesAt,
    latestPurchaseAt,
    latestStockMovementAt,
    staleSources,
  };
}

function toBriefDecision(action: InventoryPlanAction): DailyBriefDecision {
  const primary = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);
  return {
    actionId: action.id,
    productId: action.productId,
    productName: action.productName,
    sku: action.sku,
    actionType: action.actionType,
    condition: action.condition,
    priorityClass: action.priority.class,
    status: action.status,
    amountCents: primary.cents,
    amountKind: primary.kind,
    amountLabelAr: primary.labelAr,
    inventoryValueAtRiskCents: action.financial.inventoryValueAtRiskCents,
    benefitBasis: action.financial.benefitBasis,
    demandImpact: action.financial.demandImpact,
    executionSupported: action.executionSupported,
    why: buildWhyExplanation(action),
  };
}

function shiftDate(ymd: string, deltaDays: number): string {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

export interface BuildDailyBriefInput {
  plan: InventoryPlan | null;
  planSource?: 'stored' | 'live_preview';
  data?: PlanningData;
  analysisDate: string;
  timezone: string;
  generatedAt: string;
  windowDays?: number;
  maxDecisions?: number;
}

export function buildDailyBrief(input: BuildDailyBriefInput): DailyBrief {
  const windowDays = input.windowDays ?? 30;
  const maxDecisions = Math.max(1, Math.min(10, input.maxDecisions ?? 5));
  const freshness = computeFreshness(input.data, input.generatedAt);
  const plan = input.plan;

  const actions = plan?.actions ?? [];
  const waiting = actions.filter(a => WAITING_STATUSES.has(a.status));
  const ready = actions.filter(a => READY_STATUSES.has(a.status));
  const stale = actions.filter(a => a.status === 'stale');

  const sortedWaiting = [...waiting].sort((a, b) => {
    const priDiff = PRIORITY_WEIGHT[a.priority.class] - PRIORITY_WEIGHT[b.priority.class];
    if (priDiff !== 0) return priDiff;
    return b.financial.inventoryValueAtRiskCents - a.financial.inventoryValueAtRiskCents;
  });

  const topDecisions = sortedWaiting.slice(0, maxDecisions).map(toBriefDecision);

  const warningSummary = plan ? summarizeWarnings(plan.dataQuality) : null;
  const dataBlockers = warningSummary ? warningSummary.actionableCount : 0;

  const highlights: DailyBriefHighlight[] = [];

  // 1. Most urgent risk (expiry or critical shortage)
  const topRisk = sortedWaiting.find(
    a => a.condition === 'expired_stock' || a.condition === 'expiry_risk' || a.priority.class === 'critical'
  );
  if (topRisk && plan) {
    highlights.push({
      id: `risk-${topRisk.id}`,
      category: 'risk',
      titleAr: `أعلى مخاطرة: ${topRisk.productName}`,
      titleEn: `Top risk: ${topRisk.productName}`,
      explanationAr: buildWhyExplanation(topRisk),
      explanationEn: `Priority ${topRisk.priority.class} (${topRisk.condition.replace(/_/g, ' ')}) — review recommended ${topRisk.actionType.replace(/_/g, ' ')}.`,
      sourceRefs: [{ recordType: 'product', recordId: topRisk.productId }],
      relatedPlanId: plan.id,
      relatedActionId: topRisk.id,
      severity: topRisk.priority.class === 'critical' ? 'critical' : 'high',
    });
  }

  // 2. Replenishment / stock coverage decision
  const topReplenish = sortedWaiting.find(
    a => a.actionType === 'replenish' && a.id !== topRisk?.id
  );
  if (topReplenish && plan) {
    highlights.push({
      id: `decision-${topReplenish.id}`,
      category: 'decision',
      titleAr: `قرار تموين مقترح: ${topReplenish.productName}`,
      titleEn: `Replenishment review: ${topReplenish.productName}`,
      explanationAr: buildWhyExplanation(topReplenish),
      explanationEn: `Suggested replenishment for ${topReplenish.productName} (${topReplenish.sku}). Confirm no incoming purchase order is already on the way.`,
      sourceRefs: [{ recordType: 'product', recordId: topReplenish.productId }],
      relatedPlanId: plan.id,
      relatedActionId: topReplenish.id,
      severity: topReplenish.priority.class,
    });
  }

  // 3. Pricing / recovery opportunity
  const topOpportunity = sortedWaiting.find(
    a => (a.actionType === 'price_reduction' || a.actionType === 'supplier_return') && a.id !== topRisk?.id
  );
  if (topOpportunity && plan) {
    const basisNoteEn =
      topOpportunity.financial.benefitBasis === 'modeled'
        ? 'Elasticity-modeled estimate.'
        : 'Assumption-based (insufficient price elasticity history).';
    highlights.push({
      id: `opportunity-${topOpportunity.id}`,
      category: 'opportunity',
      titleAr: `فرصة تصريف: ${topOpportunity.productName}`,
      titleEn: `Recovery option: ${topOpportunity.productName}`,
      explanationAr: buildWhyExplanation(topOpportunity),
      explanationEn: `${topOpportunity.actionType.replace(/_/g, ' ')} for ${topOpportunity.productName}. ${basisNoteEn}`,
      sourceRefs: [{ recordType: 'product', recordId: topOpportunity.productId }],
      relatedPlanId: plan.id,
      relatedActionId: topOpportunity.id,
      severity: topOpportunity.priority.class,
    });
  }

  // 4. Data quality blockers
  if (warningSummary && warningSummary.actionableCount > 0 && plan) {
    const firstGroup = warningSummary.dataGroups[0];
    highlights.push({
      id: `data-quality-${firstGroup?.code ?? 'gaps'}`,
      category: 'data_quality',
      titleAr: `نواقص بيانات تؤثر على الدقة (${warningSummary.actionableCount})`,
      titleEn: `Data gaps affecting accuracy (${warningSummary.actionableCount})`,
      explanationAr: warningSummary.headline,
      explanationEn: `${warningSummary.actionableCount} fixable data gaps detected in the current snapshot. Completing missing cost or price fields unlocks blocked calculations.`,
      sourceRefs: (firstGroup?.productIds ?? []).slice(0, 5).map(id => ({ recordType: 'product', recordId: id })),
      relatedPlanId: plan.id,
      severity: 'medium',
    });
  }

  // 5. Ready to execute / stale follow-up
  if (ready.length > 0 && plan) {
    highlights.push({
      id: `followup-ready-${plan.id}`,
      category: 'decision',
      titleAr: `قرارات مقبولة بانتظار التنفيذ (${ready.length})`,
      titleEn: `Accepted decisions awaiting execution (${ready.length})`,
      explanationAr: `يوجد ${ready.length} إجراء تم قبوله ولم يُنفذ بعد. راجع تبويب الموافقات والتنفيذ.`,
      explanationEn: `${ready.length} accepted action(s) have not been executed yet. Review them in the Approvals tab.`,
      sourceRefs: ready.slice(0, 5).map(a => ({ recordType: 'action', recordId: a.id })),
      relatedPlanId: plan.id,
      severity: 'medium',
    });
  } else if (stale.length > 0 && plan) {
    highlights.push({
      id: `followup-stale-${plan.id}`,
      category: 'decision',
      titleAr: `توصيات تحتاج إعادة حساب (${stale.length})`,
      titleEn: `Stale recommendations need recalculation (${stale.length})`,
      explanationAr: `تغيّر المخزون أو السعر لـ ${stale.length} توصية منذ آخر خطة. أعد الحساب قبل الاعتماد.`,
      explanationEn: `Source stock or price changed for ${stale.length} recommendation(s). Recalculate the plan before acting.`,
      sourceRefs: stale.slice(0, 5).map(a => ({ recordType: 'action', recordId: a.id })),
      relatedPlanId: plan.id,
      severity: 'medium',
    });
  }

  return {
    generatedAt: input.generatedAt,
    analysisWindow: {
      from: shiftDate(input.analysisDate, -windowDays),
      to: input.analysisDate,
      timezone: input.timezone,
    },
    freshness,
    planMeta: plan
      ? {
          planId: plan.id,
          analysisDate: plan.analysisDate,
          planHash: plan.planHash,
          status: plan.status,
          source: input.planSource ?? 'stored',
        }
      : null,
    highlights: highlights.slice(0, 5),
    topDecisions,
    counts: {
      decisionsWaiting: waiting.length,
      readyToExecute: ready.length,
      staleDecisions: stale.length,
      dataBlockers,
    },
  };
}
