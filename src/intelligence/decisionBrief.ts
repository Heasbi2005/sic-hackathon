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
 * Money is also deliberately double-counted on purpose, and both figures are
 * named: `openRecoveryCents` is everything on the table, while
 * `actionableRecoveryCents` excludes actions the engine cannot execute and
 * blocked actions. Presenting a single "recoverable" total that includes
 * undecidable items is how a plan oversells itself.
 *
 * Pure: no I/O, no clock, no formatting beyond counting.
 */

import type { InventoryPlan, InventoryPlanAction, PlanActionStatus } from './types';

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
  recoveredCents: number;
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
  /** Money on the table across open actions. */
  openRecoveryCents: number;
  /** Money on the table that we can actually act on today. */
  actionableRecoveryCents: number;
  /** Money tied to actions that cannot be executed or are blocked. */
  stuckRecoveryCents: number;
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

const toEntry = (action: InventoryPlanAction, blockedReason: string | null): DecisionBriefEntry => ({
  actionId: action.id,
  productName: action.productName,
  sku: action.sku,
  actionType: action.actionType,
  condition: action.condition,
  priorityClass: action.priority?.class ?? 'low',
  recoveredCents: action.financial?.potentialRecoveryCents ?? 0,
  atRiskCents: action.financial?.inventoryValueAtRiskCents ?? 0,
  executable: action.executionSupported === true,
  blockedReason,
});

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
    return action.executionNote || 'لا يوجد مسار تنفيذ آلي لهذا الإجراء — يُنفَّذ يدوياً';
  }
  return null;
}

const byPriorityThenMoney = (a: DecisionBriefEntry, b: DecisionBriefEntry): number =>
  (PRIORITY_WEIGHT[a.priorityClass] ?? 4) - (PRIORITY_WEIGHT[b.priorityClass] ?? 4) ||
  b.recoveredCents - a.recoveredCents ||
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

  const openRecoveryCents = open.reduce(
    (sum, action) => sum + (action.financial?.potentialRecoveryCents ?? 0),
    0,
  );
  // Actionable = open, executable, and not computed from blocked data.
  const actionableRecoveryCents = open
    .filter(action => action.executionSupported === true && action.dataQuality !== 'blocked')
    .reduce((sum, action) => sum + (action.financial?.potentialRecoveryCents ?? 0), 0);

  const ordered = [...entries].sort(byPriorityThenMoney);
  const quickWins = ordered
    .filter(entry => entry.executable && !entry.blockedReason && entry.recoveredCents > 0)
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
    openRecoveryCents,
    actionableRecoveryCents,
    stuckRecoveryCents: Math.max(0, openRecoveryCents - actionableRecoveryCents),
    topAction: ordered[0] ?? null,
    nextActions: ordered.slice(1, 1 + Math.max(0, limit)),
    quickWins,
    blocked,
    dataBlockers,
    headline,
  };
}
