/**
 * src/intelligence/decisionBrief.ts — the answer to "so what do I do first?".
 *
 * ## The problem this solves
 *
 * A plan can hold 15 recommendations, all equally prominent, with a summary strip
 * that says "تحتاج إجراء 15". A shop owner opening that screen has to read all
 * fifteen, in a filter order they did not choose, to work out three things:
 *
 *   1. what is the single most important thing to do today;
 *   2. what is the total money on the table, split into money we can act on now
 *      versus money we must NOT act on yet;
 *   3. what is stopping the rest.
 *
 * None of that was ever computed. The data was all there — priority class,
 * financial impact, execution support, waiting-on-data flags, blocking warnings —
 * but the page showed rows and left the synthesis to the reader.
 *
 * ## What this is not
 *
 * It does not rank or re-score. Ordering comes from the engine's own priority
 * class and then the money at stake, so the brief can never disagree with the
 * action list below it. It only *summarises* facts that are already in the plan.
 *
 * ## Money, after the metric-dictionary fix
 *
 * An earlier version of this file summed `financial.potentialRecoveryCents`
 * across every action into `openRecoveryCents` / `actionableRecoveryCents` /
 * `stuckRecoveryCents`. That field carries a different meaning per action type
 * (sales revenue, supplier refund, gross profit, book value), so those three
 * totals added profit to revenue to a supplier credit — see the header of
 * metricDictionary.ts. The totals are gone; `money` is now one tally per metric
 * kind, and each entry carries the label of the metric it belongs to, so a
 * number on screen always says what it measures.
 *
 * Pure: no I/O, no clock, no formatting beyond counting.
 */

import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from './types';
import { PRIMARY_METRIC_FOR_ACTION, metricForAction } from './metricDictionary';
import { summarizeMoney } from './metricDictionary';
import { executionSentence } from './recommendationCopy';
import type { MoneySummary } from './metricDictionary';

/** Statuses where a person still has to make a call. */
const NEEDS_DECISION: ReadonlySet<PlanActionStatus> = new Set<PlanActionStatus>([
  'proposed',
  'awaiting_approval',
]);

/** Statuses that still carry money on the table. */
const OPEN: ReadonlySet<PlanActionStatus> = new Set<PlanActionStatus>([
  'proposed',
  'awaiting_approval',
  'accepted',
  'approved',
]);

const PRIORITY_WEIGHT: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export interface DecisionBriefEntry {
  actionId: string;
  productName: string;
  sku: string;
  actionType: string;
  condition: string;
  priorityClass: string;
  /**
   * The primary money figure for this action, in cents, with the metric it
   * measures. `null` means it could not be computed — it is never 0.
   */
  amountCents: number | null;
  /** Arabic name of what `amountCents` measures, e.g. «إيراد مبيعات متوقع». */
  amountLabelAr: string;
  /** Metric kind, so callers can group without re-deriving it. */
  amountKind: string;
  atRiskCents: number;
  /** Engine says this can actually be executed through a workflow. */
  executable: boolean;
  /** Something blocks acting on it: blocked data, or no execution path. */
  blockedReason: string | null;
}

export interface DecisionBrief {
  /** Total recommendations in the plan. */
  totalActions: number;
  /** How many still need a human decision. */
  needsDecisionCount: number;
  /** Which conditions are waiting, largest first. */
  byCondition: Array<{ condition: string; count: number }>;
  /**
   * Money across the open actions, one tally per metric. There is deliberately
   * no grand total: revenue and profit and purchase cost cannot be added.
   */
  money: MoneySummary;
  /** Same, restricted to actions we could act on today. */
  actionableMoney: MoneySummary;
  /** Same, restricted to blocked / manual-only actions. */
  stuckMoney: MoneySummary;
  /** The single thing to do first, or null when nothing needs a decision. */
  topAction: DecisionBriefEntry | null;
  /** Up to `limit` further decisions, in the order the list shows them. */
  nextActions: DecisionBriefEntry[];
  /** Only actions that can be executed, largest recovery first. */
  quickWins: DecisionBriefEntry[];
  /** Actions that need a decision but cannot be executed yet, with the reason. */
  blocked: DecisionBriefEntry[];
  /** Blocking data-quality warnings, deduplicated, that explain the blocked set. */
  dataBlockers: Array<{ code: string; message: string }>;
  /** One-line headline for the summary strip. */
  headline: string;
}

const toEntry = (action: InventoryPlanAction, blockedReason: string | null): DecisionBriefEntry => {
  const primaryMetric = metricForAction(action, PRIMARY_METRIC_FOR_ACTION[action.actionType]);
  return ({
  actionId: action.id,
  productName: action.productName,
  sku: action.sku,
  actionType: action.actionType,
  condition: action.condition,
  priorityClass: action.priority?.class ?? 'low',
  amountCents: primaryMetric.cents,
  amountLabelAr: primaryMetric.labelAr,
  amountKind: primaryMetric.kind,
  atRiskCents: action.financial?.inventoryValueAtRiskCents ?? 0,
  executable: action.executionSupported === true,
  blockedReason,
});
};

/**
 * Why we cannot act on this action even though it needs a decision.
 *
 * Three distinct situations, and they need different fixes, so they are not
 * collapsed into one "not supported":
 *   - the engine computed it from blocked data  → fix the data;
 *   - the engine has no execution workflow      → do it by hand, we cannot automate;
 *   - it is fine, nothing blocks it             → null.
 */
function blockReasonOf(action: InventoryPlanAction, plan: InventoryPlan): string | null {
  const blocking = (plan.dataQuality || []).filter(warning => warning.severity === 'blocking');
  const forProduct = blocking.find(warning =>
    (warning as { productId?: string }).productId
      ? (warning as { productId?: string }).productId === action.productId
      : false,
  );
  if (action.dataQuality === 'blocked') {
    return forProduct
      ? `بيانات ناقصة على الصنف: ${forProduct.code}`
      : 'بيانات الصنف غير كافية لتنفيذ الإجراء';
  }
  if (!action.executionSupported) {
    // The engine's `executionNote` is English developer text ("No purchase-order
    // draft workflow exists in this backend"). It used to be returned verbatim
    // and rendered under the row, so the note leaked into the primary UI. The
    // translator turns every known note into an Arabic sentence about what the
    // person has to do instead.
    return executionSentence(action).textAr;
  }
  return null;
}

const byPriorityThenMoney = (a: DecisionBriefEntry, b: DecisionBriefEntry): number =>
  (PRIORITY_WEIGHT[a.priorityClass] ?? 4) - (PRIORITY_WEIGHT[b.priorityClass] ?? 4) ||
  (b.amountCents ?? -1) - (a.amountCents ?? -1) ||
  a.actionId.localeCompare(b.actionId);

/**
 * @param plan the plan exactly as the server returned it
 * @param limit how many follow-up decisions to list (default 4)
 */
export function buildDecisionBrief(plan: InventoryPlan | null, limit = 4): DecisionBrief | null {
  if (!plan || !Array.isArray(plan.actions)) return null;

  const open = plan.actions.filter(action => OPEN.has(action.status));
  const waiting = plan.actions.filter(action => NEEDS_DECISION.has(action.status));

  const entries = waiting.map(action => toEntry(action, blockReasonOf(action, plan)));

  const counts = new Map<string, number>();
  for (const action of waiting) counts.set(action.condition, (counts.get(action.condition) ?? 0) + 1);
  const byCondition = [...counts.entries()]
    .map(([condition, count]) => ({ condition, count }))
    .sort((a, b) => b.count - a.count || a.condition.localeCompare(b.condition));

  // Actionable = open, executable, and not computed from blocked data.
  const isActionable = (action: InventoryPlanAction) =>
    action.executionSupported === true && action.dataQuality !== 'blocked';
  const openActionable = open.filter(isActionable);
  const openStuck = open.filter(action => !isActionable(action));

  const ordered = [...entries].sort(byPriorityThenMoney);
  const quickWins = ordered
    .filter(entry => entry.executable && !entry.blockedReason && (entry.amountCents ?? 0) > 0)
    .slice(0, 3);
  const blocked = ordered.filter(entry => entry.blockedReason !== null);

  const seen = new Set<string>();
  const dataBlockers: Array<{ code: string; message: string }> = [];
  for (const warning of plan.dataQuality || []) {
    if (warning.severity !== 'blocking') continue;
    const code = String(warning.code ?? 'UNKNOWN');
    if (seen.has(code)) continue;
    seen.add(code);
    dataBlockers.push({ code, message: String(warning.message ?? '') });
  }

  const totalActions = plan.actions.length;
  const headline =
    waiting.length === 0
      ? totalActions === 0
        ? 'لا توجد توصيات في هذه الخطة'
        : 'كل التوصيات في هذه الخطة تمت مراجعتها'
      : waiting.length === 1
        ? 'قرار واحد يحتاجك'
        : `${waiting.length} قرارات تحتاجك`;

  return {
    totalActions,
    needsDecisionCount: waiting.length,
    byCondition,
    money: summarizeMoney(open),
    actionableMoney: summarizeMoney(openActionable),
    stuckMoney: summarizeMoney(openStuck),
    topAction: ordered[0] ?? null,
    nextActions: ordered.slice(1, 1 + Math.max(0, limit)),
    quickWins,
    blocked,
    dataBlockers,
    headline,
  };
}
