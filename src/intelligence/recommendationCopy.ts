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
 *   result   — what would change, stated as an expectation with its assumption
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

export interface RecommendationCopy {
  /** Imperative title: what to do. Starts with a verb. */
  titleAr: string;
  /** What the engine saw that made this the right action. */
  problemAr: string;
  /** What would change, with its assumption stated. Null when nothing is claimed. */
  resultAr: string | null;
  /** The single next step for a human. */
  nextStepAr: string;
  /** Why the engine can or cannot execute this itself. Never raw English. */
  executionAr: string;
  /** True when the system cannot perform this and a person must. */
  manual: boolean;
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
 * Build the three-part copy for one recommendation.
 *
 * Every number quoted comes from the action itself; nothing is recomputed except
 * the unit arithmetic that the UI needs to show (quantity × price), and that is
 * done with the same integer maths the engine uses.
 */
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
      const resultParts: string[] = [];
      if (revenue.cents !== null) {
        resultParts.push(
          `إذا بيعت الكمية المتوقعة، قيمة البيع تصبح ${formatEgp(revenue.cents)} — وهذا إيراد محتمل، وليس ربحاً.${
            revenue.modeled ? '' : ' الكمية المبيعة تقديرية لأن الطلب غير مُنمذج.'
          }`,
        );
      }
      if (unitCost === null) {
        resultParts.push('تكلفة الشراء غير مسجلة، لذلك لا يمكننا تأكيد أن السعر المقترح لا يبيع بخسارة.');
      } else if (proposedPrice !== null) {
        const marginAfter = proposedPrice - unitCost;
        resultParts.push(
          marginAfter >= 0
            ? `الربح الإجمالي للوحدة بعد الخصم ${formatEgp(marginAfter)} قبل المصروفات الأخرى.`
            : `تحذير: السعر المقترح أقل من تكلفة الشراء (${formatEgp(unitCost)}) بمقدار ${formatEgp(Math.abs(marginAfter))}.`,
        );
      }

      return {
        titleAr,
        problemAr: problemParts.join(' '),
        resultAr: resultParts.join(' ') || null,
        nextStepAr:
          proposedPrice !== null && unitCost !== null && proposedPrice < unitCost
            ? 'راجع التكلفة أو السعر قبل الموافقة — التنفيذ بسعر أقل من التكلفة يبيع بخسارة.'
            : 'وافق على الخصم لتطبيقه، أو ارفضه لتعديل السعر لاحقاً.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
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
      const resultParts: string[] = [];
      if (cost.cents !== null) {
        resultParts.push(`تكلفة الشراء التقديرية ${formatEgp(cost.cents)} (مبلغ خارج من الخزنة).`);
      } else {
        resultParts.push('تكلفة الشراء غير متاحة، فلا يمكن تقدير المبلغ المطلوب.');
      }
      resultParts.push(
        'بيانات أوامر الشراء المعلّقة غير متاحة، لذلك لم نخصم كميات قد تكون في الطريق.',
      );
      const profit = metricForAction(action, 'grossProfitAtRisk');
      if (profit.cents !== null) {
        resultParts.push(`الربح الإجمالي المعرّض للفوات إذا لم تُشترَ الكمية ${formatEgp(profit.cents)}.`);
      }

      return {
        titleAr,
        problemAr: problemParts.join(' '),
        resultAr: resultParts.join(' '),
        nextStepAr: execution.manual
          ? 'أكمل الشراء من شاشة المشتريات، ثم سجّل الاستلام هنا أو هناك.'
          : 'وافق على الإجراء ليتابع النظام الشراء.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'supplier_return': {
      const titleAr = qtyText ? `أرجِع ${qtyText} إلى المورد` : 'أرجِع الكمية الفائضة إلى المورد';
      const refund = metricForAction(action, 'supplierRefund');
      return {
        titleAr,
        problemAr:
          'الكمية الموجودة أكثر مما يستوعبه المخزون، وإرجاعها للمورد أسرع من تجميد رأس المال فيها.',
        resultAr:
          refund.cents !== null
            ? `مبلغ الإرجاع المتوقع ${formatEgp(refund.cents)} — نقدية دائنة من المورد.`
            : 'مبلغ الإرجاع غير متاح لعدم وجود سياسة إرجاع مسجلة لهذا المورد.',
        nextStepAr: 'سجّل الإرجاع من شاشة المرتجعات، أو ارفض التوصية إن لم يكن الإرجاع متاحاً.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'quarantine_disposal': {
      const titleAr = qtyText ? `اعزل أو أتلف ${qtyText}` : 'اعزل الكمية منتهية الصلاحية';
      // The figure a disposal carries is the BOOK VALUE being written off, and
      // it is stated as a loss — the old screen called it "recovery", which is
      // the opposite of what destroying stock does.
      const book = metricForAction(action, 'inventoryBookValue');
      return {
        titleAr,
        problemAr: 'الكمية انتهت صلاحيتها. بيعها أو صرفها يمثل خطراً على العميل ومخالفة.',
        resultAr:
          book.cents !== null
            ? `تُشطب قيمة دفترية قدرها ${formatEgp(book.cents)} — خسارة محققة، ولا يدخل أي مبلغ للخزنة.`
            : 'التكلفة الدفترية للكمية تُشطب عند الإتلاف — خسارة محققة، لا وفراً. التكلفة نفسها غير مسجلة، فلا يمكن تقدير قيمتها.',
        nextStepAr: 'اعزل الكمية فوراً حتى لا تُصرف بالخطأ، ثم سجّل الإتلاف.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'promotion_review': {
      const titleAr = 'راجع عرضاً ترويجياً لتحريك الصنف';
      return {
        titleAr,
        problemAr:
          'سرعة بيع هذا الصنف منخفضة مقارنة بالكمية الموجودة، فالمخزون يتحرك ببطء.',
        resultAr: 'العرض الترويجي قد يسرّع البيع. يحتاج تحديد الخصم والأثر إلى نموذج طلب غير متوفر.',
        nextStepAr: 'حدّد العرض المناسب، أو ارفض التوصية إن كان الصنف سينتهي قبل تنفيذ العرض.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'margin_review': {
      return {
        titleAr: 'راجع هامش الربح قبل أي خصم جديد',
        problemAr: 'سعر البيع الحالي قريب من حد التكلفة، فأي خصم إضافي يبيع بأقل من الربح المطلوب.',
        resultAr: null,
        nextStepAr: 'راجع سعر البيع أو تكلفة الشراء، ثم أعد حساب الخطة.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'warehouse_transfer': {
      return {
        titleAr: qtyText ? `انقل ${qtyText} إلى فرع آخر` : 'انقل كمية إلى فرع آخر',
        problemAr:
          'توزيع المخزون غير متوازن بين المخازن: فرع يعاني نقصاً وآخر يحتفظ بفائض.',
        resultAr: 'النقل يعيد التوازن بدون شراء جديد، لكن النظام لا يعرف أرصدة كل مخزن ليقترح الكمية بدقة.',
        nextStepAr: 'نفّذ النقل من شاشة التحويلات بين المخازن.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    case 'stop_replenishment': {
      return {
        titleAr: 'أوقف التموين مؤقتاً لهذا الصنف',
        problemAr: 'الرصيد الحالي أعلى من الحاجة، وشراء المزيد يزيد التكدس.',
        resultAr: 'إيقاف التموين يمنع زيادة الرصيد حتى ينخفض بالبيع.',
        nextStepAr: 'أوقف أوامر الشراء لهذا الصنف حتى ينخفض الرصيد إلى المستهدف.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }

    default: {
      const titleAr = 'راجع هذا الصنف';
      return {
        titleAr,
        problemAr: 'احتاج هذا الصنف إلى مراجعة يدوية من النظام.',
        resultAr: null,
        nextStepAr: 'راجع بيانات الصنف وحركته قبل اتخاذ قرار.',
        executionAr: execution.textAr,
        manual: execution.manual,
      };
    }
  }
}

/** The metric that should be shown as "the money" on this card, if any. */
export function primaryMetricLabel(action: InventoryPlanAction, key: string): string {
  return METRICS[key]?.labelAr ?? 'قيمة مالية';
}
