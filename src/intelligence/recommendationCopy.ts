/**
 * src/intelligence/recommendationCopy.ts — what to do, in words a shop owner uses.
 *
 * ## What was wrong before
 *
 * The plan printed the engine's vocabulary as if it were an instruction:
 * «تخفيض سعر · تكدس مخزون · مقترح». Three internal labels stacked on one line, no
 * quantity, no prices, no sentence. The engineer's audit turned that into a rule:
 * **the problem, the action and the expected result are three different things and
 * must never be concatenated into a label.**
 *
 * So this module builds a `RecommendationCopy` with those three parts separate:
 *
 *   problem  — what the engine saw, with the numbers it saw
 *   action   — an imperative sentence: "خفّض سعر بيع 57 كيساً من 11.00 إلى 9.45"
 *   result   — two short facts: what changes, then the effect on sales and on profit
 *
 * ## Rules taken literally from the spec
 *
 * - The action line starts with a verb.
 * - A quantity always carries its unit; a money figure always carries its currency.
 * - «مقترح» is never a status on its own.
 * - «استرداد» is never used for a purchase cost or a potential sales value.
 * - A missing value is never rendered as 0.
 * - No raw English reaches the user, including `executionNote` ("No purchase-order
 *   draft workflow exists in this backend") — that becomes a sentence about which
 *   screen to use instead.
 *
 * ## Determinism
 *
 * Everything here is a pure function of the action. No Date.now(), no locale
 * lookup that could vary, no random. Same plan in → same words out, which is what
 * lets a test pin the copy and what lets the audit trail quote it.
 */

import type { InventoryPlanAction } from './types';
import { metricForAction, METRICS } from './metricDictionary';
import { localizeEngineValue } from './explain';

/** Arabic unit nouns by the unit a product is sold in. */
const UNIT_NOUNS: Record<string, { one: string; two: string; few: string; many: string }> = {
  carton: { one: 'كرتونة', two: 'كرتونتا', few: 'كراتين', many: 'كرتونة' },
  piece: { one: 'قطعة', two: 'قطعتا', few: 'قطع', many: 'قطعة' },
  bag: { one: 'كيس', two: 'كيسا', few: 'أكياس', many: 'كيس' },
  jar: { one: 'برطمان', two: 'برطمانا', few: 'برطمانات', many: 'برطمان' },
  bottle: { one: 'عبوة', two: 'عبوتا', few: 'عبوات', many: 'عبوة' },
  box: { one: 'علبة', two: 'علبتا', few: 'علب', many: 'علبة' },
};

/**
 * Pick the Arabic plural form for a count.
 *
 * Arabic has four cases that matter here (1, 2, 3–10, 11+); getting them wrong
 * makes the whole screen read as machine output, which is precisely the complaint.
 */
export function unitLabel(count: number, unit: string): string {
  const nouns = UNIT_NOUNS[unit] ?? { one: 'وحدة', two: 'وحدتان', few: 'وحدات', many: 'وحدة' };
  const abs = Math.abs(count);
  if (abs === 1) return nouns.one;
  if (abs === 2) return nouns.two;
  if (abs >= 3 && abs <= 10) return nouns.few;
  return nouns.many;
}

/** Guess the sale unit from the product category/name; defaults to a neutral noun. */
export function inferUnit(category: string, name: string): string {
  const haystack = `${category} ${name}`.toLowerCase();
  if (/كيك|بسكويت|cake|biscuit/.test(haystack)) return 'box';
  if (/عصير|مياه|مشروب|juice|water|drink/.test(haystack)) return 'bottle';
  if (/نسكافيه|مربى|برطمان|coffee|jam/.test(haystack)) return 'jar';
  if (/شيبسي|مقرمش|chips|snack/.test(haystack)) return 'bag';
  if (/كرتون|شوال|صندوق/.test(haystack)) return 'carton';
  return 'piece';
}

export const formatEgp = (cents: number | null): string =>
  cents === null
    ? 'غير متاح'
    : `${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;

/** Quantities are stored in thousandths; show a whole number or three decimals. */
export const formatQuantity = (milli: number | null): string | null => {
  if (milli === null) return null;
  const value = Math.abs(milli) / 1000;
  return Number.isInteger(value) ? value.toLocaleString('en-US') : value.toFixed(3);
};

export interface ChangeLine {
  /** السعر، الكمية، الشراء… */
  label: string;
  /** Previous value. Null when there is no before → after pair. */
  before: string | null;
  after: string;
}

export interface ImpactLine {
  kind: 'sales' | 'profit';
  label: string;
  /** A figure with its unit, or «لا يتغير» / «غير محسوب». */
  value: string;
  /** One short clause. Null when the value is enough. */
  note: string | null;
}

export interface RecommendationCopy {
  /** Imperative title: what to do. Starts with a verb. */
  titleAr: string;
  /** What the engine saw that made this the right action. */
  problemAr: string;
  /** Short lines: what actually changes. */
  changes: ChangeLine[];
  /** Sales impact, then profit impact. Always both, so a blank is explicit. */
  impacts: ImpactLine[];
  /** One short caveat. Null when the lines already say everything. */
  caveatAr: string | null;
  /** The same lines joined, for tests and any caller that still wants a sentence. */
  resultAr: string | null;
  /** The single next step for a human. */
  nextStepAr: string;
  /** Why the engine can or cannot execute this itself. Never raw English. */
  executionAr: string;
  /** True when the system cannot perform this and a person must. */
  manual: boolean;
}

const SALES_LABEL = 'أثر على المبيعات';
const PROFIT_LABEL = 'أثر على الربح';

const salesImpact = (value: string, note: string | null = null): ImpactLine => ({
  kind: 'sales',
  label: SALES_LABEL,
  value,
  note,
});

const profitImpact = (value: string, note: string | null = null): ImpactLine => ({
  kind: 'profit',
  label: PROFIT_LABEL,
  value,
  note,
});

function composeResult(changes: ChangeLine[], impacts: ImpactLine[], caveatAr: string | null): string | null {
  const parts = [
    ...changes.map(change =>
      change.before ? `${change.label} من ${change.before} إلى ${change.after}` : `${change.label}: ${change.after}`,
    ),
    ...impacts.map(impact => `${impact.label}: ${impact.value}${impact.note ? ` (${impact.note})` : ''}`),
  ];
  if (caveatAr) parts.push(caveatAr);
  return parts.length > 0 ? parts.join(' · ') : null;
}

const qtyWithUnit = (action: InventoryPlanAction, count: number): string =>
  `${count.toLocaleString('en-US')} ${unitLabel(count, inferUnit(action.category, action.productName))}`;

function evidenceNumber(action: InventoryPlanAction, label: string): number | null {
  const raw = action.evidence.find(item => item.label === label)?.value;
  if (raw === undefined) return null;
  const match = String(raw).match(/-?\d[\d,.]*/);
  if (!match) return null;
  const parsed = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function evidenceText(action: InventoryPlanAction, label: string): string | null {
  const raw = action.evidence.find(item => item.label === label)?.value;
  if (!raw || !raw.trim()) return null;
  return localizeEngineValue(raw);
}

/**
 * Translate the engine's English execution note into what the user does next.
 *
 * The raw strings are a contract for the audit trail, so they are matched here
 * rather than changed at the source; anything unmatched falls back to a safe
 * sentence instead of leaking English.
 */
export function executionSentence(action: InventoryPlanAction): { textAr: string; manual: boolean } {
  if (action.executionSupported) {
    // The engine's terminal success state is 'executed' (executedAt/executedBy
    // are set by the server), not 'completed'.
    if (action.status === 'executed') return { textAr: 'تم تنفيذ هذا الإجراء من النظام.', manual: false };
    return { textAr: 'يمكن تنفيذ هذا الإجراء من النظام مباشرة بعد موافقتك.', manual: false };
  }

  const note = (action.executionNote || '').toLowerCase();
  if (note.includes('purchase-order') || note.includes('purchasing') || note.includes('purchase order')) {
    return {
      textAr:
        'لا يمكن إنشاء طلب الشراء من هذه الشاشة. أكمل عملية الشراء من شاشة المشتريات ثم سجّل الاستلام.',
      manual: true,
    };
  }
  if (note.includes('supplier return') || note.includes('return')) {
    return {
      textAr: 'الإرجاع للمورد يُنفَّذ من شاشة المرتجعات. سجّل الإرجاع هناك ليتحدّث المخزون.',
      manual: true,
    };
  }
  if (note.includes('transfer') || note.includes('warehouse')) {
    return {
      textAr: 'نقل المخزون بين المخازن يتم يدوياً — النظام لا يعرف أرصدة كل مخزن.',
      manual: true,
    };
  }
  if (note.includes('no inventory operation') || note.includes('acknowledge')) {
    return { textAr: 'هذا الإجراء لا يحرّك مخزوناً — مجرد تسجيل لقرارك.', manual: false };
  }
  return {
    textAr: 'هذا الإجراء يُنفَّذ يدوياً بعد موافقتك. لا يوجد مسار تنفيذ آلي له في النظام.',
    manual: true,
  };
}

/**
 * Build the copy for one recommendation.
 *
 * The screen shows three short lines, not a paragraph: what changes, the effect
 * on sales, and the effect on profit. Every number comes from the action.
 * Quantity × price uses the same integer cents the engine stored.
 */
function finish(
  copy: Omit<RecommendationCopy, 'caveatAr' | 'resultAr'> & { caveatAr?: string | null },
): RecommendationCopy {
  const caveatAr = copy.caveatAr ?? null;
  return { ...copy, caveatAr, resultAr: composeResult(copy.changes, copy.impacts, caveatAr) };
}

function priceProfit(proposedPrice: number | null, unitCost: number | null): ImpactLine {
  if (unitCost === null) return profitImpact('غير محسوب', 'التكلفة غير مسجلة');
  if (proposedPrice === null) return profitImpact('غير محسوب', 'السعر الجديد غير محدد');
  const margin = proposedPrice - unitCost;
  if (margin < 0) return profitImpact(`خسارة ${formatEgp(Math.abs(margin))} للوحدة`, 'أقل من تكلفة الشراء');
  return profitImpact(`${formatEgp(margin)} للوحدة`);
}

export function buildRecommendationCopy(action: InventoryPlanAction): RecommendationCopy {
  const quantity = action.proposedQuantityMilli === null ? null : Math.abs(action.proposedQuantityMilli) / 1000;
  const qtyText = quantity === null ? null : qtyWithUnit(action, quantity);
  const currentPrice = action.financial.currentPriceCents;
  const proposedPrice = action.proposedPriceCents ?? action.financial.proposedPriceCents;
  const unitCost = action.financial.unitCostCents;
  const execution = executionSentence(action);

  switch (action.actionType) {
    case 'price_reduction': {
      const discountPct = action.financial.proposedDiscountPct;
      const titleAr =
        qtyText && currentPrice !== null && proposedPrice !== null
          ? `خفّض سعر بيع ${qtyText} من ${formatEgp(currentPrice)} إلى ${formatEgp(proposedPrice)}`
          : 'راجع سعر بيع هذا الصنف';

      const cover = evidenceNumber(action, 'Days of cover');
      const target = evidenceNumber(action, 'Maximum stock (configured cover)');
      const excess = evidenceNumber(action, 'Excess above maximum');

      const problemParts: string[] = [];
      if (cover !== null) problemParts.push(`المخزون الحالي يكفي ${cover.toLocaleString('en-US')} يوم بيع.`);
      if (target !== null) problemParts.push(`الحد المستهدف ${target.toLocaleString('en-US')}.`);
      if (excess !== null) problemParts.push(`أي أن الكمية أعلى من المستهدف بـ${excess.toLocaleString('en-US')}.`);
      if (problemParts.length === 0) problemParts.push('الكمية الموجودة في المخزون أعلى من المستوى المستهدف مقارنة بسرعة البيع.');
      if (discountPct !== null) problemParts.push(`الخصم المقترح ${discountPct}% لتشجيع البيع وتقليل الكمية المتبقية.`);

      const revenue = metricForAction(action, 'expectedSalesRevenue');
      const changes: ChangeLine[] = [];
      if (currentPrice !== null && proposedPrice !== null) {
        changes.push({ label: 'السعر', before: formatEgp(currentPrice), after: formatEgp(proposedPrice) });
      } else {
        changes.push({ label: 'السعر', before: null, after: 'يحتاج مراجعة' });
      }
      if (qtyText) changes.push({ label: 'الكمية', before: null, after: qtyText });

      return finish({
        titleAr,
        problemAr: problemParts.join(' '),
        changes,
        impacts: [
          revenue.cents !== null
            ? salesImpact(formatEgp(revenue.cents), revenue.modeled ? null : 'تقديري')
            : salesImpact('غير محسوب', 'الطلب غير معروف'),
          priceProfit(proposedPrice, unitCost),
        ],
        nextStepAr:
          proposedPrice !== null && unitCost !== null && proposedPrice < unitCost
            ? 'راجع التكلفة أو السعر قبل الموافقة — التنفيذ بسعر أقل من التكلفة يبيع بخسارة.'
            : 'وافق على الخصم لتطبيقه، أو ارفضه لتعديل السعر لاحقاً.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'replenish': {
      const onHand = evidenceNumber(action, 'Available quantity');
      const reorderLevel = evidenceNumber(action, 'Reorder level (policy)') ?? evidenceNumber(action, 'Reorder point');
      const titleAr = qtyText ? `اشترِ ${qtyText}` : 'اشترِ كمية لتعويض النقص';

      const problemParts: string[] = [];
      if (onHand !== null) problemParts.push(`الموجود حالياً ${qtyWithUnit(action, onHand)}.`);
      if (reorderLevel !== null) problemParts.push(`حد إعادة الطلب ${reorderLevel.toLocaleString('en-US')}.`);
      if (onHand !== null && reorderLevel !== null) {
        const diff = Math.max(0, reorderLevel - onHand);
        problemParts.push(`أي أن العجز ${diff.toLocaleString('en-US')} قبل النفاد.`);
      }
      if (problemParts.length === 0) {
        problemParts.push('المخزون الحالي أقل من حد إعادة الطلب المحدد في سياسة المخزون.');
      }

      const cost = metricForAction(action, 'purchaseCost');
      const profit = metricForAction(action, 'grossProfitAtRisk');
      const changes: ChangeLine[] = [];
      if (onHand !== null && quantity !== null) {
        changes.push({
          label: 'المخزون',
          before: qtyWithUnit(action, onHand),
          after: qtyWithUnit(action, onHand + quantity),
        });
      } else if (qtyText) {
        changes.push({ label: 'الكمية', before: null, after: qtyText });
      } else {
        changes.push({ label: 'الكمية', before: null, after: 'تعويض النقص' });
      }
      changes.push({
        label: 'تكلفة الشراء',
        before: null,
        after: cost.cents !== null ? formatEgp(cost.cents) : 'غير محسوبة',
      });

      return finish({
        titleAr,
        problemAr: problemParts.join(' '),
        changes,
        impacts: [
          salesImpact('غير محسوب'),
          profit.cents !== null
            ? profitImpact(formatEgp(profit.cents), 'يفوت إن لم يُشترَ')
            : profitImpact('غير محسوب', 'الهامش غير معروف'),
        ],
        caveatAr:
          cost.cents !== null
            ? 'خارج من الخزنة، ولم نخصم كميات قد تكون في الطريق.'
            : 'لم نخصم كميات قد تكون في الطريق.',
        nextStepAr: execution.manual
          ? 'أكمل الشراء من شاشة المشتريات، ثم سجّل الاستلام هنا أو هناك.'
          : 'وافق على الإجراء ليتابع النظام الشراء.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'supplier_return': {
      const titleAr = qtyText ? `أرجِع ${qtyText} إلى المورد` : 'أرجِع الكمية الفائضة إلى المورد';
      const refund = metricForAction(action, 'supplierRefund');
      return finish({
        titleAr,
        problemAr: 'الكمية الموجودة أكثر مما يستوعبه المخزون، وإرجاعها للمورد أسرع من تجميد رأس المال فيها.',
        changes: [{ label: 'الكمية', before: null, after: qtyText ?? 'الفائض للمورد' }],
        impacts: [
          salesImpact('لا يتغير'),
          refund.cents !== null
            ? profitImpact(formatEgp(refund.cents), 'نقد من المورد')
            : profitImpact('غير محسوب', 'لا توجد سياسة إرجاع'),
        ],
        nextStepAr: 'سجّل الإرجاع من شاشة المرتجعات، أو ارفض التوصية إن لم يكن الإرجاع متاحاً.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'quarantine_disposal': {
      const titleAr = qtyText ? `اعزل أو أتلف ${qtyText}` : 'اعزل الكمية منتهية الصلاحية';
      const book = metricForAction(action, 'inventoryBookValue');
      return finish({
        titleAr,
        problemAr: 'الكمية انتهت صلاحيتها. بيعها أو صرفها يمثل خطراً على العميل ومخالفة.',
        changes: [{ label: 'البيع', before: null, after: qtyText ? `تتوقف ${qtyText}` : 'تتوقف الكمية' }],
        impacts: [
          salesImpact(qtyText ? `تتوقف ${qtyText}` : 'تتوقف'),
          book.cents !== null
            ? profitImpact(`خسارة ${formatEgp(book.cents)}`)
            : profitImpact('غير محسوب', 'التكلفة غير مسجلة'),
        ],
        nextStepAr: 'اعزل الكمية فوراً حتى لا تُصرف بالخطأ، ثم سجّل الإتلاف.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'promotion_review': {
      return finish({
        titleAr: 'راجع عرضاً ترويجياً لتحريك الصنف',
        problemAr: 'سرعة بيع هذا الصنف منخفضة مقارنة بالكمية الموجودة، فالمخزون يتحرك ببطء.',
        changes: [{ label: 'السعر', before: null, after: 'بدون تغيير تلقائي' }],
        impacts: [salesImpact('غير محسوب', 'العرض غير محدد'), profitImpact('غير محسوب')],
        nextStepAr: 'حدّد العرض المناسب، أو ارفض التوصية إن كان الصنف سينتهي قبل تنفيذ العرض.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'margin_review': {
      const margin = currentPrice !== null && unitCost !== null ? currentPrice - unitCost : null;
      const floor = action.financial.minimumPriceCents;
      const belowFloor = floor !== null && currentPrice !== null && currentPrice < floor;
      return finish({
        titleAr: 'راجع هامش الربح قبل أي خصم جديد',
        problemAr: 'سعر البيع الحالي قريب من حد التكلفة، فأي خصم إضافي يبيع بأقل من الربح المطلوب.',
        changes: [{ label: 'الخصم', before: null, after: 'لا خصم جديد' }],
        impacts: [
          salesImpact('لا يتغير'),
          margin === null
            ? profitImpact('غير محسوب', 'التكلفة أو السعر غير مسجل')
            : profitImpact(`${formatEgp(margin)} للوحدة`, belowFloor ? 'تحت الحد المسموح' : null),
        ],
        nextStepAr: 'راجع سعر البيع أو تكلفة الشراء، ثم أعد حساب الخطة.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'warehouse_transfer': {
      return finish({
        titleAr: qtyText ? `انقل ${qtyText} إلى فرع آخر` : 'انقل كمية إلى فرع آخر',
        problemAr: 'توزيع المخزون غير متوازن بين المخازن: فرع يعاني نقصاً وآخر يحتفظ بفائض.',
        changes: [{ label: 'النقل', before: null, after: qtyText ?? 'إلى فرع آخر' }],
        impacts: [salesImpact('لا يتغير'), profitImpact('لا يتغير')],
        nextStepAr: 'نفّذ النقل من شاشة التحويلات بين المخازن.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'stop_replenishment': {
      return finish({
        titleAr: 'أوقف التموين مؤقتاً لهذا الصنف',
        problemAr: 'الرصيد الحالي أعلى من الحاجة، وشراء المزيد يزيد التكدس.',
        changes: [{ label: 'الشراء', before: null, after: 'يتوقف' }],
        impacts: [salesImpact('لا يتغير'), profitImpact('لا يزيد المخزون الراكد')],
        nextStepAr: 'أوقف أوامر الشراء لهذا الصنف حتى ينخفض الرصيد إلى المستهدف.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }

    case 'hold_review':
    default: {
      const demand = evidenceText(action, 'Expected demand before expiry');
      const cover = evidenceNumber(action, 'Days of cover');
      const atRisk = action.financial.inventoryValueAtRiskCents;
      return finish({
        titleAr: 'راجع هذا الصنف',
        problemAr: 'لا يوجد إجراء تلقائي آمن، فتبقى الكمية والسعر كما هما.',
        changes: [{ label: 'السعر والكمية', before: null, after: 'بدون تغيير' }],
        impacts: [
          demand
            ? salesImpact(demand, 'قبل انتهاء الصلاحية')
            : cover !== null
              ? salesImpact(`تغطية ${cover.toLocaleString('en-US')} يوم`)
              : salesImpact('غير محسوب'),
          atRisk > 0
            ? profitImpact(formatEgp(atRisk), 'قيمة قد لا تُباع')
            : unitCost === null
              ? profitImpact('غير محسوب', 'التكلفة غير مسجلة')
              : profitImpact('لا يتغير'),
        ],
        nextStepAr: 'راجع بيانات الصنف وحركته قبل اتخاذ قرار.',
        executionAr: execution.textAr,
        manual: execution.manual,
      });
    }
  }
}

/** The metric that should be shown as "the money" on this card, if any. */
export function primaryMetricLabel(action: InventoryPlanAction, key: string): string {
  return METRICS[key]?.labelAr ?? 'قيمة مالية';
}
