/**
 * src/intelligence/businessPlan.ts — deterministic Future Business Action Plan.
 *
 * Pure module (no I/O, no clock reads, no LLM calls).
 * Transforms an existing deterministic `InventoryPlan` into an actionable,
 * goal-aware retail Business Action Plan organized around what a shop owner
 * actually needs to do over the next 7 / 14 / 30 days:
 *   - What to Buy (with pre-purchase checklist & explicit quantity label)
 *   - What to Move / Clear (strictly excluding expired stock; discount basis explicit)
 *   - What to Reduce / Pause Reordering
 *   - Risks to Handle (explicitly separating ALREADY EXPIRED vs EXPIRING SOON)
 *   - Profit & Margin Opportunities (only when real price/cost data exists)
 *   - Phased Execution Timeline dynamically ordered by urgency and owner focus
 */

import type { InventoryPlan, InventoryPlanAction, PriorityClass } from './types';
import { buildWhyExplanation } from './explain';
import { summarizeWarnings } from './warningGuide';

export type PlanHorizonDays = 7 | 14 | 30;
export type BusinessPlanFocus = 'balanced' | 'reduce_waste' | 'protect_cash' | 'boost_sales';

export interface BusinessPlanItem {
  actionId: string;
  productId: string;
  productName: string;
  sku: string;
  priority: PriorityClass;
  actionType: InventoryPlanAction['actionType'];
  condition: InventoryPlanAction['condition'];
  /** Proposed units in pieces (null when action has no unit quantity). */
  quantityUnits: number | null;
  /** Semantic label distinguishing purchase qty vs clearance/disposal qty. */
  quantityRole: 'buy' | 'move' | 'quarantine' | 'review';
  currentPriceCents: number | null;
  proposedPriceCents: number | null;
  unitCostCents: number | null;
  discountPct: number | null;
  /** Book value at cost (explicitly NOT cash or guaranteed recovery). */
  bookValueAtRiskCents: number;
  benefitBasis: 'modeled' | 'conditional_unknown_demand';
  /** Current stock extracted from evidence if present. */
  currentStockLabel: string | null;
  /** Reorder threshold extracted from evidence if present. */
  reorderPointLabel: string | null;
  /** Expiry date or remaining shelf-life extracted from evidence if present. */
  expiryLabel: string | null;
  reasonAr: string;
  reasonEn: string;
  checklistAr: string[];
  checklistEn: string[];
  impactAr: string;
  impactEn: string;
  executionSupported: boolean;
}

export interface TimelinePhase {
  id: string;
  stepNumber: number;
  whenAr: string;
  whenEn: string;
  titleAr: string;
  titleEn: string;
  priority: 'urgent' | 'high' | 'medium' | 'followup';
  tasksAr: string[];
  tasksEn: string[];
  relatedActionIds: string[];
}

export interface FutureBusinessPlan {
  planId: string;
  analysisDate: string;
  horizonDays: PlanHorizonDays;
  focus: BusinessPlanFocus;
  counts: {
    toBuy: number;
    toMove: number;
    toReduce: number;
    expired: number;
    expiringSoon: number;
    profitOpportunities: number;
    dataBlockers: number;
    totalTasks: number;
  };
  topAdvice: {
    tone: 'danger' | 'warning' | 'success' | 'neutral';
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
  };
  toBuy: BusinessPlanItem[];
  toMove: BusinessPlanItem[];
  toReduce: BusinessPlanItem[];
  expiredRisks: BusinessPlanItem[];
  expiringSoonRisks: BusinessPlanItem[];
  profitOpportunities: BusinessPlanItem[];
  timeline: TimelinePhase[];
}

const OPEN_STATUSES = new Set(['proposed', 'awaiting_approval', 'accepted', 'approved']);

const PRIORITY_RANK: Record<PriorityClass, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function findEvidence(action: InventoryPlanAction, labels: readonly string[]): string | null {
  for (const label of labels) {
    const hit = action.evidence.find(ev => ev.label === label);
    if (hit && hit.value) return hit.value;
  }
  return null;
}

function toUnits(milli: number | null): number | null {
  if (typeof milli !== 'number' || !Number.isFinite(milli)) return null;
  const rounded = Math.round(milli / 1000);
  return rounded > 0 ? rounded : null;
}

function buildItem(
  action: InventoryPlanAction,
  quantityRole: BusinessPlanItem['quantityRole'],
): BusinessPlanItem {
  const quantityUnits = toUnits(action.proposedQuantityMilli);
  const currentStockLabel = findEvidence(action, ['Available quantity', 'Inventory position']);
  const reorderPointLabel = findEvidence(action, ['Reorder point', 'Reorder level (policy)']);
  const expiryLabel = findEvidence(action, ['Expiry date', 'Remaining shelf life']);
  const whyAr = buildWhyExplanation(action);

  let reasonEn = `${action.productName} (${action.sku}) requires review based on current stock and confirmed sales.`;
  let impactAr = 'تحسين استقرار المخزون وتقليل الخسائر المحتملة';
  let impactEn = 'Improve stock balance and reduce avoidable loss';
  let checklistAr: string[] = [];
  let checklistEn: string[] = [];

  if (quantityRole === 'buy') {
    reasonEn = `Current stock and confirmed sales indicate "${action.productName}" is approaching or below its reorder point.`;
    impactAr = 'تجنب نفاد الصنف وخسارة مبيعاته خلال الفترة القادمة';
    impactEn = 'Avoid running out of stock and losing sales';
    checklistAr = [
      'راجع الكمية الفعلية الموجودة على الرف وفي المخزن.',
      'تأكد إنه مفيش أمر شراء وارد من المورد لنفس الصنف (أوامر الشراء المفتوحة غير مسجلة بالنظام حالياً).',
      'راجع موعد التوريد المتوقع وسعر الشراء قبل التأكيد.',
    ];
    checklistEn = [
      'Verify physical on-hand count on shelf and storage.',
      'Confirm no open supplier shipment is already on the way (open POs are not yet tracked).',
      'Confirm expected delivery lead time and unit cost before ordering.',
    ];
  } else if (quantityRole === 'quarantine') {
    reasonEn = `"${action.productName}" has already expired and is legally blocked from sale. Quarantine and dispose per store policy.`;
    impactAr = 'منع بيع بضاعة منتهية الصلاحية بالخطأ وحماية سمعة المتجر';
    impactEn = 'Prevent accidental sale of expired stock';
    checklistAr = [
      'اسحب الكمية المنتهية من الرف فوراً واعزلها عن البضاعة الصالحة.',
      'سجّلها كهالك أو تالف حسب سياسة المحل — ممنوع عرضها للبيع أو عمل خصم عليها.',
    ];
    checklistEn = [
      'Remove expired units from shelves immediately and segregate from sellable stock.',
      'Record disposal/write-off per store policy — never sell or discount expired stock.',
    ];
  } else if (quantityRole === 'move') {
    const discountNoteAr =
      action.financial.proposedDiscountPct != null
        ? action.financial.benefitBasis === 'modeled'
          ? `الخصم المقترح (${action.financial.proposedDiscountPct}%) محسوب من سجل تغيّر الأسعار السابق مع احترام حد التكلفة.`
          : `الخصم المقترح (${action.financial.proposedDiscountPct}%) مبني على افتراض (لعدم كفاية سجل تغيّر الأسعار) — راجع هامش الربح قبل الاعتماد.`
        : 'راجع إمكانية تحريك الصنف بعرض واضح أو إرجاعه للمورد إذا كانت سياسة المورد تسمح.';
    const discountNoteEn =
      action.financial.proposedDiscountPct != null
        ? action.financial.benefitBasis === 'modeled'
          ? `Suggested discount (${action.financial.proposedDiscountPct}%) is modeled from past price history within your cost floor.`
          : `Suggested discount (${action.financial.proposedDiscountPct}%) is assumption-based (insufficient price history) — review margin before approving.`
        : 'Consider shelf visibility, bundling, or supplier return if eligible.';
    reasonEn = `"${action.productName}" is moving slowly or approaching expiry; active clearance can help free tied-up stock value.`;
    impactAr = 'تحريك البضاعة الراكدة أو القريبة من الانتهاء وتقليل تجميد السيولة';
    impactEn = 'Move slow or near-expiry stock and reduce cash tied up on shelves';
    checklistAr = [
      discountNoteAr,
      'تأكد إن هامش الربح بعد أي عرض يظل مناسباً لمتجرك.',
      'ضع الصنف في مكان ظاهر للعملاء لزيادة سرعة التصريف.',
    ];
    checklistEn = [
      discountNoteEn,
      'Verify post-discount margin remains acceptable for your store.',
      'Improve shelf visibility to accelerate sell-through.',
    ];
  } else {
    reasonEn =
      action.actionType === 'stop_replenishment'
        ? `Stock on hand already covers demand beyond target; pause reordering "${action.productName}" until stock moves.`
        : `Review pricing, unit cost, and stock coverage for "${action.productName}" before ordering more.`;
    impactAr =
      action.actionType === 'margin_review'
        ? 'حماية هامش الربح وتصحيح تسعير الصنف'
        : 'منع تجميد سيولة إضافية في مخزون يكفي بالفعل';
    impactEn =
      action.actionType === 'margin_review'
        ? 'Protect gross margin and correct pricing'
        : 'Avoid tying up additional cash in excess inventory';
    checklistAr = [
      'راجع سعر التكلفة وسعر البيع الحالي للتأكد من دقة الهامش.',
      'أجّل أي طلبية جديدة حتى يتحرك الرصيد الحالي.',
    ];
    checklistEn = [
      'Verify current unit cost and selling price accuracy.',
      'Hold new orders until existing stock sells down.',
    ];
  }

  return {
    actionId: action.id,
    productId: action.productId,
    productName: action.productName,
    sku: action.sku,
    priority: action.priority.class,
    actionType: action.actionType,
    condition: action.condition,
    quantityUnits,
    quantityRole,
    currentPriceCents: action.financial.currentPriceCents,
    proposedPriceCents: action.proposedPriceCents ?? action.financial.proposedPriceCents,
    unitCostCents: action.financial.unitCostCents,
    discountPct: action.financial.proposedDiscountPct,
    bookValueAtRiskCents: action.financial.inventoryValueAtRiskCents,
    benefitBasis: action.financial.benefitBasis,
    currentStockLabel,
    reorderPointLabel,
    expiryLabel,
    reasonAr: whyAr,
    reasonEn,
    checklistAr,
    checklistEn,
    impactAr,
    impactEn,
    executionSupported: action.executionSupported,
  };
}

function sortItems(items: BusinessPlanItem[]): BusinessPlanItem[] {
  return [...items].sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    return b.bookValueAtRiskCents - a.bookValueAtRiskCents;
  });
}

export function buildFutureBusinessPlan(
  plan: InventoryPlan,
  options: { horizonDays?: PlanHorizonDays; focus?: BusinessPlanFocus } = {},
): FutureBusinessPlan {
  const horizonDays: PlanHorizonDays = options.horizonDays ?? 7;
  const focus: BusinessPlanFocus = options.focus ?? 'balanced';
  const open = plan.actions.filter(a => OPEN_STATUSES.has(a.status));
  const warningSummary = summarizeWarnings(plan.dataQuality);

  const expiredRisks: BusinessPlanItem[] = [];
  const expiringSoonRisks: BusinessPlanItem[] = [];
  const toBuy: BusinessPlanItem[] = [];
  const toMove: BusinessPlanItem[] = [];
  const toReduce: BusinessPlanItem[] = [];
  const profitOpportunities: BusinessPlanItem[] = [];

  for (const action of open) {
    // 1. ALREADY EXPIRED — strictly quarantined, NEVER placed in sell/move/discount!
    if (action.condition === 'expired_stock' || action.actionType === 'quarantine_disposal') {
      expiredRisks.push(buildItem(action, 'quarantine'));
      continue;
    }

    // 2. Expiring soon — track in expiringSoonRisks AND (if sellable intervention) in toMove
    if (action.condition === 'expiry_risk') {
      const moveItem = buildItem(action, 'move');
      expiringSoonRisks.push(moveItem);
      if (
        action.actionType === 'price_reduction' ||
        action.actionType === 'promotion_review' ||
        action.actionType === 'supplier_return'
      ) {
        toMove.push(moveItem);
      }
      continue;
    }

    // 3. Replenishment (What to Buy)
    if (action.actionType === 'replenish' || action.condition === 'replenishment_shortage') {
      toBuy.push(buildItem(action, 'buy'));
      continue;
    }

    // 4. Pause / Reduce Ordering (What to Reduce)
    if (action.actionType === 'stop_replenishment') {
      toReduce.push(buildItem(action, 'review'));
      continue;
    }

    // 5. Profit & Margin Opportunities
    if (action.actionType === 'margin_review' || action.condition === 'margin_floor_breach') {
      profitOpportunities.push(buildItem(action, 'review'));
      continue;
    }

    // 6. Slow-moving / Overstock / Dead stock clearance (What to Move)
    if (
      action.actionType === 'price_reduction' ||
      action.actionType === 'promotion_review' ||
      action.actionType === 'supplier_return'
    ) {
      const item = buildItem(action, 'move');
      toMove.push(item);
      if (action.financial.benefitBasis === 'modeled') {
        profitOpportunities.push(item);
      }
      continue;
    }

    // Overstock / dead stock holds go to What to Reduce
    if (action.condition === 'overstock' || action.condition === 'dead_stock' || action.condition === 'slow_moving') {
      toReduce.push(buildItem(action, 'review'));
    }
  }

  const sortedExpired = sortItems(expiredRisks);
  const sortedExpiringSoon = sortItems(expiringSoonRisks);
  const sortedBuy = sortItems(toBuy);
  const sortedMove = sortItems(toMove);
  const sortedReduce = sortItems(toReduce);
  const sortedProfit = sortItems(profitOpportunities);

  // Build top priority recommendation based on REAL store state + selected focus
  let topAdvice: FutureBusinessPlan['topAdvice'];
  if (sortedExpired.length > 0) {
    topAdvice = {
      tone: 'danger',
      titleAr: `ابدأ اليوم بعزل ${sortedExpired.length} ${sortedExpired.length === 1 ? 'صنف منتهي الصلاحية' : 'أصناف منتهية الصلاحية'}`,
      titleEn: `Start today by quarantining ${sortedExpired.length} expired item${sortedExpired.length === 1 ? '' : 's'}`,
      bodyAr: `عندك بضاعة انتهت صلاحيتها بالفعل (مثل «${sortedExpired[0].productName}»). عزلها فوراً يمنع صرفها للعملاء بالخطأ قبل ما تبدأ في أي شراء أو عروض.`,
      bodyEn: `Expired stock (such as "${sortedExpired[0].productName}") is currently on hand. Remove and quarantine it immediately before working on reorders or promotions.`,
    };
  } else if (focus === 'reduce_waste' && sortedExpiringSoon.length > 0) {
    topAdvice = {
      tone: 'warning',
      titleAr: `ركز الأول على تصريف ${sortedExpiringSoon.length} أصناف قريبة من انتهاء الصلاحية`,
      titleEn: `Focus first on moving ${sortedExpiringSoon.length} near-expiry items`,
      bodyAr: `تحريك الأصناف القريبة من الانتهاء (مثل «${sortedExpiringSoon[0].productName}») خلال الأيام الجاية يحميك من تحويلها لهالك.`,
      bodyEn: `Moving near-expiry items (like "${sortedExpiringSoon[0].productName}") now helps prevent avoidable write-offs.`,
    };
  } else if (focus === 'protect_cash' && (sortedMove.length > 0 || sortedReduce.length > 0)) {
    topAdvice = {
      tone: 'warning',
      titleAr: 'حرّك المخزون الزائد وأجّل الطلبيات غير العاجلة قبل صرف سيولة جديدة',
      titleEn: 'Move excess stock and pause non-urgent orders before spending more cash',
      bodyAr: `عندك ${sortedMove.length + sortedReduce.length} أصناف بمخزون زائد أو حركة بطيئة. تصريفها وتقليل طلبها يوفّر سيولة للأصناف الأسرع بيعاً.`,
      bodyEn: `You have ${sortedMove.length + sortedReduce.length} overstocked or slow-moving items. Moving them first frees cash for faster-selling products.`,
    };
  } else if (sortedBuy.length > 0) {
    topAdvice = {
      tone: 'warning',
      titleAr: `راجع احتياجات الشراء لـ ${sortedBuy.length} ${sortedBuy.length === 1 ? 'صنف قرب ينفد' : 'أصناف قربت تنفد'}`,
      titleEn: `Review purchase needs for ${sortedBuy.length} item${sortedBuy.length === 1 ? '' : 's'} running low`,
      bodyAr: `أصناف مثل «${sortedBuy[0].productName}» وصلت لحد إعادة الطلب. راجع الكمية الفعلية وتأكد إنه مفيش طلبية في الطريق قبل ما تطلب.`,
      bodyEn: `Items like "${sortedBuy[0].productName}" are near or below their reorder level. Confirm shelf stock and any incoming deliveries before ordering.`,
    };
  } else if (sortedMove.length > 0) {
    topAdvice = {
      tone: 'warning',
      titleAr: `ابدأ بتحريك ${sortedMove.length} أصناف بطيئة أو زائدة عن الاحتياج`,
      titleEn: `Start moving ${sortedMove.length} slow-moving or overstocked items`,
      bodyAr: `تحسين ظهور الأصناف دي أو مراجعة تسعيرها بيساعدك تفك الفلوس المجمدة في المخزن.`,
      bodyEn: `Reviewing shelf placement or pricing for these items helps free cash tied up on the shelf.`,
    };
  } else {
    topAdvice = {
      tone: 'success',
      titleAr: 'وضع المخزون مستقر للفترة الحالية',
      titleEn: 'Inventory looks balanced for this period',
      bodyAr: 'لا توجد مخاطر عاجلة أو نواقص مفتوحة في الخطة الحالية. تابع المبيعات اليومية وحدّث الخطة نهاية الأسبوع.',
      bodyEn: 'No urgent risks or shortages are open in the current plan. Monitor daily sales and refresh the plan next week.',
    };
  }

  // Dynamic phased execution timeline (tailored to ACTUAL items & owner focus)
  const rawPhases: Array<Omit<TimelinePhase, 'stepNumber' | 'whenAr' | 'whenEn'> & { weight: number }> = [];

  if (sortedExpired.length > 0 || sortedExpiringSoon.length > 0 || warningSummary.actionableCount > 0) {
    const tasksAr: string[] = [];
    const tasksEn: string[] = [];
    if (sortedExpired.length > 0) {
      tasksAr.push(`عزل ${sortedExpired.length} أصناف منتهية الصلاحية فوراً (ابدأ بـ «${sortedExpired[0].productName}»).`);
      tasksEn.push(`Quarantine ${sortedExpired.length} expired item(s) immediately (start with "${sortedExpired[0].productName}").`);
    }
    if (sortedExpiringSoon.length > 0) {
      tasksAr.push(`مراجعة ${sortedExpiringSoon.length} دفعات قريبة من انتهاء الصلاحية وتحديد خطة تصريفها.`);
      tasksEn.push(`Review ${sortedExpiringSoon.length} near-expiry batch(es) and pick a clearance action.`);
    }
    if (warningSummary.actionableCount > 0) {
      tasksAr.push(`استكمال ${warningSummary.actionableCount} بيانات ناقصة (أسعار/تكلفة) لتحسين دقة التوصيات.`);
      tasksEn.push(`Complete ${warningSummary.actionableCount} missing product price/cost field(s) to unlock accurate calculations.`);
    }
    rawPhases.push({
      id: 'urgent-risks',
      weight: focus === 'reduce_waste' ? 0 : 1,
      titleAr: 'عالج المخاطر العاجلة أولاً',
      titleEn: 'Handle urgent risks first',
      priority: 'urgent',
      tasksAr,
      tasksEn,
      relatedActionIds: [...sortedExpired, ...sortedExpiringSoon].slice(0, 5).map(i => i.actionId),
    });
  }

  if (sortedBuy.length > 0) {
    const topNames = sortedBuy.slice(0, 2).map(i => `«${i.productName}»`).join(' و ');
    const topNamesEn = sortedBuy.slice(0, 2).map(i => `"${i.productName}"`).join(' and ');
    rawPhases.push({
      id: 'purchase-review',
      weight: focus === 'protect_cash' ? 3 : 2,
      titleAr: 'راجع احتياجات الشراء وجهّز الطلبية',
      titleEn: 'Review replenishment needs & prepare order list',
      priority: 'high',
      tasksAr: [
        `راجع الكميات المقترح شراؤها لـ ${sortedBuy.length} أصناف (أهمها ${topNames}).`,
        'تأكد من الكمية الفعلية على الرف ومن عدم وجود طلبية قادمة من المورد.',
        'اعتماد قائمة الشراء حسب السيولة المتاحة ومواعيد التوريد.',
      ],
      tasksEn: [
        `Review suggested order quantities for ${sortedBuy.length} item(s) (starting with ${topNamesEn}).`,
        'Confirm physical shelf count and verify no incoming supplier delivery is already on the way.',
        'Finalize the purchase list against available cash and delivery dates.',
      ],
      relatedActionIds: sortedBuy.slice(0, 5).map(i => i.actionId),
    });
  }

  if (sortedMove.length > 0 || sortedReduce.length > 0) {
    const tasksAr: string[] = [];
    const tasksEn: string[] = [];
    if (sortedMove.length > 0) {
      tasksAr.push(`حرّك ${sortedMove.length} أصناف بطيئة أو قريبة من الانتهاء (راجع العرض أو هامش الربح قبل أي خصم).`);
      tasksEn.push(`Move ${sortedMove.length} slow-moving or near-expiry item(s) — check margin before approving any discount.`);
    }
    if (sortedReduce.length > 0) {
      tasksAr.push(`أوقف أو قلّل طلب ${sortedReduce.length} أصناف مخزونها يكفي بالفعل لتجنب تجميد السيولة.`);
      tasksEn.push(`Pause or reduce reorders on ${sortedReduce.length} overstocked item(s) to protect cash.`);
    }
    rawPhases.push({
      id: 'move-and-reduce',
      weight: focus === 'protect_cash' || focus === 'reduce_waste' ? 1.5 : 3,
      titleAr: 'حرّك المخزون الزائد وقلّل الطلبيات غير الضرورية',
      titleEn: 'Move excess stock & pause unnecessary orders',
      priority: 'medium',
      tasksAr,
      tasksEn,
      relatedActionIds: [...sortedMove, ...sortedReduce].slice(0, 5).map(i => i.actionId),
    });
  }

  if (sortedProfit.length > 0) {
    rawPhases.push({
      id: 'profit-opportunities',
      weight: focus === 'boost_sales' ? 1.2 : 4,
      titleAr: 'راجع فرص تحسين الهامش والربحية',
      titleEn: 'Review margin & profit opportunities',
      priority: 'medium',
      tasksAr: [
        `راجع تسعير وهامش الربح لـ ${sortedProfit.length} أصناف (ابدأ بـ «${sortedProfit[0].productName}»).`,
        'حسّن عرض الأصناف ذات الطلب الجيد والهامش المناسب داخل المحل.',
      ],
      tasksEn: [
        `Review selling price and margin on ${sortedProfit.length} item(s) (starting with "${sortedProfit[0].productName}").`,
        'Highlight healthy-margin, steady-demand products in prime shelf locations.',
      ],
      relatedActionIds: sortedProfit.slice(0, 5).map(i => i.actionId),
    });
  }

  // Always end with a concrete review & follow-up step
  rawPhases.push({
    id: 'end-of-period-review',
    weight: 99,
    titleAr: 'راجع النتائج وحدّث خطة الفترة القادمة',
    titleEn: 'Review results & refresh next period plan',
    priority: 'followup',
    tasksAr: [
      'قارن حركة البيع الفعلية بالأصناف التي تم شراؤها أو تحريكها.',
      'أعد تشغيل تحليل ذكاء حسابي لتحديث الأولويات على الأرصدة الجديدة.',
    ],
    tasksEn: [
      'Compare actual sales movement on items you reordered or promoted.',
      'Re-run Hesabi Intelligence to refresh priorities on updated stock levels.',
    ],
    relatedActionIds: [],
  });

  rawPhases.sort((a, b) => a.weight - b.weight);

  const whenLabel = (index: number, total: number): { ar: string; en: string } => {
    if (horizonDays === 7) {
      if (index === total - 1) return { ar: 'نهاية الأسبوع (يوم ٦–٧)', en: 'End of week (Days 6–7)' };
      const arDays = ['اليوم الأول', 'اليوم الثاني', 'اليوم الثالث', 'اليوم الرابع والخامس'];
      const enDays = ['Day 1', 'Day 2', 'Day 3', 'Days 4–5'];
      return { ar: arDays[index] ?? `اليوم ${index + 1}`, en: enDays[index] ?? `Day ${index + 1}` };
    }
    if (horizonDays === 14) {
      if (index === total - 1) return { ar: 'نهاية الأسبوع الثاني', en: 'End of Week 2' };
      const ar = ['أيام ١–٢', 'أيام ٣–٥', 'الأسبوع الثاني', 'أيام ١٠–١٢'];
      const en = ['Days 1–2', 'Days 3–5', 'Week 2', 'Days 10–12'];
      return { ar: ar[index] ?? `المرحلة ${index + 1}`, en: en[index] ?? `Phase ${index + 1}` };
    }
    if (index === total - 1) return { ar: 'نهاية الشهر (الأسبوع ٤)', en: 'End of month (Week 4)' };
    const ar = ['الأسبوع ١ (عاجل)', 'الأسبوع ١–٢', 'الأسبوع ٢', 'الأسبوع ٣'];
    const en = ['Week 1 (Immediate)', 'Weeks 1–2', 'Week 2', 'Week 3'];
    return { ar: ar[index] ?? `المرحلة ${index + 1}`, en: en[index] ?? `Phase ${index + 1}` };
  };

  const timeline: TimelinePhase[] = rawPhases.map((phase, idx) => {
    const when = whenLabel(idx, rawPhases.length);
    return {
      id: phase.id,
      stepNumber: idx + 1,
      whenAr: when.ar,
      whenEn: when.en,
      titleAr: phase.titleAr,
      titleEn: phase.titleEn,
      priority: phase.priority,
      tasksAr: phase.tasksAr,
      tasksEn: phase.tasksEn,
      relatedActionIds: phase.relatedActionIds,
    };
  });

  const totalTasks = timeline.reduce((sum, p) => sum + p.tasksAr.length, 0);

  return {
    planId: plan.id,
    analysisDate: plan.analysisDate,
    horizonDays,
    focus,
    counts: {
      toBuy: sortedBuy.length,
      toMove: sortedMove.length,
      toReduce: sortedReduce.length,
      expired: sortedExpired.length,
      expiringSoon: sortedExpiringSoon.length,
      profitOpportunities: sortedProfit.length,
      dataBlockers: warningSummary.actionableCount,
      totalTasks,
    },
    topAdvice,
    toBuy: sortedBuy,
    toMove: sortedMove,
    toReduce: sortedReduce,
    expiredRisks: sortedExpired,
    expiringSoonRisks: sortedExpiringSoon,
    profitOpportunities: sortedProfit,
    timeline,
  };
}
