import type { InventoryPlanAction, PlanSummary } from './types';

type ScenarioSummaryMetrics = Pick<PlanSummary, 'actionsProposed' | 'totalInventoryValueAtRiskCents'>;

export interface ScenarioComparisonDelta {
  actionsProposed: number;
  inventoryValueAtRiskCents: number;
}

export function scenarioComparisonDelta(
  base: ScenarioSummaryMetrics,
  alternative: ScenarioSummaryMetrics
): ScenarioComparisonDelta {
  return {
    actionsProposed: alternative.actionsProposed - base.actionsProposed,
    inventoryValueAtRiskCents:
      alternative.totalInventoryValueAtRiskCents - base.totalInventoryValueAtRiskCents,
  };
}

export type ScenarioProductStatus =
  | 'resolved'
  | 'qty_reduced'
  | 'qty_increased'
  | 'price_changed'
  | 'new_action'
  | 'unchanged';

export interface ScenarioProductInsight {
  key: string;
  productId: string;
  productName: string;
  actionType: InventoryPlanAction['actionType'];
  condition: InventoryPlanAction['condition'];
  status: ScenarioProductStatus;
  baseQty: number | null;
  altQty: number | null;
  qtyDelta: number | null;
  basePriceCents: number | null;
  altPriceCents: number | null;
  baseRiskCents: number;
  altRiskCents: number;
  headlineAr: string;
  headlineEn: string;
  adviceAr: string;
  adviceEn: string;
}

function toUnits(milli: number | null | undefined): number | null {
  if (typeof milli !== 'number' || !Number.isFinite(milli)) return null;
  return Math.round(milli / 1000);
}

function formatMoneySimple(cents: number, locale: 'ar' | 'en'): string {
  const val = (cents / 100).toFixed(2);
  return locale === 'ar' ? `${val} ج.م` : `${val} EGP`;
}

/**
 * Compares base plan actions against scenario plan actions at the product+action
 * level so the shop owner sees what ACTUALLY changed (quantity drops, resolved
 * stockouts, newly triggered overstock, price shifts, or why a tested change
 * wasn't enough) — never just a bare total count like "13 vs 13".
 */
export function buildScenarioProductInsights(
  baseActions: readonly InventoryPlanAction[],
  altActions: readonly InventoryPlanAction[],
  testedProductIds: ReadonlySet<string> = new Set(),
): ScenarioProductInsight[] {
  const keyOf = (a: InventoryPlanAction) => `${a.productId}:${a.actionType}`;
  const baseMap = new Map<string, InventoryPlanAction>();
  const altMap = new Map<string, InventoryPlanAction>();

  for (const a of baseActions) baseMap.set(keyOf(a), a);
  for (const a of altActions) altMap.set(keyOf(a), a);

  const allKeys = new Set<string>([...baseMap.keys(), ...altMap.keys()]);
  const insights: ScenarioProductInsight[] = [];

  for (const key of allKeys) {
    const base = baseMap.get(key) ?? null;
    const alt = altMap.get(key) ?? null;
    const ref = alt ?? base!;
    const isTested = testedProductIds.has(ref.productId);

    const baseQty = toUnits(base?.proposedQuantityMilli);
    const altQty = toUnits(alt?.proposedQuantityMilli);
    const qtyDelta = baseQty !== null && altQty !== null ? altQty - baseQty : null;

    const basePriceCents = base?.proposedPriceCents ?? null;
    const altPriceCents = alt?.proposedPriceCents ?? null;
    const baseRiskCents = base?.financial.inventoryValueAtRiskCents ?? 0;
    const altRiskCents = alt?.financial.inventoryValueAtRiskCents ?? 0;

    // Case 1: Action completely resolved in alternative!
    if (base && !alt) {
      const isReplenish = base.actionType === 'replenish';
      insights.push({
        key,
        productId: base.productId,
        productName: base.productName,
        actionType: base.actionType,
        condition: base.condition,
        status: 'resolved',
        baseQty,
        altQty: 0,
        qtyDelta: baseQty !== null ? -baseQty : null,
        basePriceCents,
        altPriceCents: null,
        baseRiskCents,
        altRiskCents: 0,
        headlineAr: isReplenish
          ? `تم حل نقص المخزون لـ «${base.productName}» بالكامل`
          : `اختفى تنبيه «${base.productName}» في السيناريو البديل`,
        headlineEn: isReplenish
          ? `Stock shortage for "${base.productName}" is fully resolved`
          : `Recommendation for "${base.productName}" is resolved in this scenario`,
        adviceAr: isReplenish
          ? `الكمية اللي جربتها كافية لتغطية الطلب ومفيش حاجة لطلب إضافي حالياً (كان مطلوب ${baseQty ?? 0} قطعة).`
          : `التعديل ده قفل المشكلة على الصنف ده ومبقاش محتاج إجراء إضافي في الخطة.`,
        adviceEn: isReplenish
          ? `This change covers expected demand with no further reorder needed (previously suggested ${baseQty ?? 0} units).`
          : `This adjustment clears the alert for this item so no further action is needed.`,
      });
      continue;
    }

    // Case 2: Brand-new action/risk appeared in alternative!
    if (!base && alt) {
      const isOverstock = alt.condition === 'overstock' || alt.condition === 'slow_moving';
      insights.push({
        key,
        productId: alt.productId,
        productName: alt.productName,
        actionType: alt.actionType,
        condition: alt.condition,
        status: 'new_action',
        baseQty: 0,
        altQty,
        qtyDelta: altQty,
        basePriceCents: null,
        altPriceCents,
        baseRiskCents: 0,
        altRiskCents,
        headlineAr: isOverstock
          ? `خلي بالك: «${alt.productName}» هيدخل في تكدس مخزون`
          : `ظهرت توصية جديدة على «${alt.productName}»`,
        headlineEn: isOverstock
          ? `Watch out: "${alt.productName}" would become overstocked`
          : `New recommendation triggered for "${alt.productName}"`,
        adviceAr: isOverstock
          ? `الكمية الزيادة دي أكبر من سرعة البيع الحالية، فممكن تجمّد فلوسك في بضاعة تقعد فترة طويلة في المخزن.`
          : `التعديل ده فتح إجراء جديد لازم تراجعه قبل التنفيذ.`,
        adviceEn: isOverstock
          ? `This extra quantity exceeds current sales velocity and risks tying up cash in slow-moving stock.`
          : `This change triggered a new recommendation you should review before acting.`,
      });
      continue;
    }

    // Case 3: Both exist — check quantity, price, or risk changes!
    if (base && alt) {
      if (qtyDelta !== null && qtyDelta < 0) {
        const saved = Math.abs(qtyDelta);
        insights.push({
          key,
          productId: alt.productId,
          productName: alt.productName,
          actionType: alt.actionType,
          condition: alt.condition,
          status: 'qty_reduced',
          baseQty,
          altQty,
          qtyDelta,
          basePriceCents,
          altPriceCents,
          baseRiskCents,
          altRiskCents,
          headlineAr: `الطلب المقترح لـ «${alt.productName}» قلّ من ${baseQty} إلى ${altQty} قطعة`,
          headlineEn: `Suggested order for "${alt.productName}" dropped from ${baseQty} to ${altQty} units`,
          adviceAr: `إضافتك خفّفت العجز بمقدار ${saved} قطعة، لكن خلي بالك: الصنف لسه محتاج ${altQty} قطعة إضافية علشان تغطي فترة المبيعات وميحصلش نفاد. لو عايز تقفل الطلب مرة واحدة اطلب ${baseQty} قطعة إجمالاً.`,
          adviceEn: `This reduces the shortage by ${saved} units, but "${alt.productName}" still needs ${altQty} more units to avoid running out. Ordering ${baseQty} total units clears the full shortage.`,
        });
        continue;
      }

      if (qtyDelta !== null && qtyDelta > 0) {
        insights.push({
          key,
          productId: alt.productId,
          productName: alt.productName,
          actionType: alt.actionType,
          condition: alt.condition,
          status: 'qty_increased',
          baseQty,
          altQty,
          qtyDelta,
          basePriceCents,
          altPriceCents,
          baseRiskCents,
          altRiskCents,
          headlineAr: `الكمية المقترحة لـ «${alt.productName}» زادت من ${baseQty} إلى ${altQty} قطعة`,
          headlineEn: `Suggested quantity for "${alt.productName}" increased from ${baseQty} to ${altQty} units`,
          adviceAr: `التعديل ده زوّد الكمية المطلوبة بمقدار ${qtyDelta} قطعة — راجع التكلفة والسيولة المتاحة قبل الاعتماد.`,
          adviceEn: `This change increased the recommended quantity by ${qtyDelta} units — review cash impact before approving.`,
        });
        continue;
      }

      if (basePriceCents !== altPriceCents && altPriceCents !== null) {
        insights.push({
          key,
          productId: alt.productId,
          productName: alt.productName,
          actionType: alt.actionType,
          condition: alt.condition,
          status: 'price_changed',
          baseQty,
          altQty,
          qtyDelta,
          basePriceCents,
          altPriceCents,
          baseRiskCents,
          altRiskCents,
          headlineAr: `السعر المقترح لـ «${alt.productName}» اتغيّر إلى ${formatMoneySimple(altPriceCents, 'ar')}`,
          headlineEn: `Suggested price for "${alt.productName}" changed to ${formatMoneySimple(altPriceCents, 'en')}`,
          adviceAr: `تغيير السعر عدّل توصية التسعير من ${basePriceCents !== null ? formatMoneySimple(basePriceCents, 'ar') : '—'} إلى ${formatMoneySimple(altPriceCents, 'ar')} — تأكد إن الهامش لسه فوق الحد الأدنى.`,
          adviceEn: `The price change shifted the recommended price from ${basePriceCents !== null ? formatMoneySimple(basePriceCents, 'en') : '—'} to ${formatMoneySimple(altPriceCents, 'en')} — confirm margin stays healthy.`,
        });
        continue;
      }

      // If the user specifically tested this product and nothing moved, explain WHY!
      if (isTested) {
        const isReplenish = alt.actionType === 'replenish';
        insights.push({
          key,
          productId: alt.productId,
          productName: alt.productName,
          actionType: alt.actionType,
          condition: alt.condition,
          status: 'unchanged',
          baseQty,
          altQty,
          qtyDelta: 0,
          basePriceCents,
          altPriceCents,
          baseRiskCents,
          altRiskCents,
          headlineAr: `التعديل على «${alt.productName}» ما غيّرش التوصية (${altQty !== null ? `لسه محتاج ${altQty} قطعة` : 'نفس الحالة'})`,
          headlineEn: `Your change on "${alt.productName}" did not shift the recommendation${altQty !== null ? ` (still needs ${altQty} units)` : ''}`,
          adviceAr: isReplenish
            ? `خلي بالك: الكمية اللي جربتها صغيرة مقارنة بالعجز أو الحد الأدنى للطلب (أو مضاعفات الكرتونة)، فالصنف لسه محتاج ${altQty ?? 'نفس الكمية'} قطعة. جرّب كمية أكبر لو عايز تشوف أثر حقيقي على قرار الشراء.`
            : `التعديل ده ما أثّرش على قرار الصنف ده في الخطة الحالية. جرّب نسبة أكبر أو راجع تفاصيل الصنف في مركز القرارات.`,
          adviceEn: isReplenish
            ? `The tested quantity was too small to move past the reorder threshold or carton rounding — "${alt.productName}" still suggests ${altQty ?? 'the same'} units. Try a larger quantity to test closing the gap.`
            : `This tweak did not alter the recommendation for this item. Try a larger adjustment or inspect the item in Decision Center.`,
        });
      }
    }
  }

  // Sort tested products & real changes first so the merchant sees the most useful info immediately
  const rank: Record<ScenarioProductStatus, number> = {
    resolved: 0,
    qty_reduced: 1,
    new_action: 2,
    price_changed: 3,
    qty_increased: 4,
    unchanged: 5,
  };

  return insights.sort((a, b) => {
    const aTested = testedProductIds.has(a.productId) ? 0 : 1;
    const bTested = testedProductIds.has(b.productId) ? 0 : 1;
    if (aTested !== bTested) return aTested - bTested;
    return rank[a.status] - rank[b.status];
  });
}

/**
 * Translates raw English engine assumption strings into natural merchant Arabic
 * when the UI is in Arabic (preserving exact meaning without developer jargon).
 */
export function localizeScenarioAssumption(raw: string, locale: 'ar' | 'en'): string {
  if (locale !== 'ar') return raw;

  if (raw === 'Scenario results are hypothetical and are not persisted as an operational plan.') {
    return 'دي مقارنة تجريبية فقط — مش بتحفظ أي تعديل على المخزون أو الخطة الفعلية.';
  }
  if (raw === 'No demand elasticity or sales uplift is assumed for price changes.') {
    return 'تعديل السعر هنا لا يفترض زيادة تلقائية في المبيعات (لعدم وجود مرونة سعرية مؤكدة).';
  }
  if (raw === 'Incoming order quantity is treated as on-hand for the scenario; this differs from real receiving.') {
    return 'الكمية الإضافية اتعاملت كأنها وصلت المخزن فوراً بدون حساب مدة التوريد.';
  }
  if (raw === 'Replenishment actions were withheld for the selected products.') {
    return 'تم استبعاد توصيات إعادة الطلب للأصناف اللي اخترتها في السيناريو ده.';
  }

  const addMatch = raw.match(/^Product (.+): \+(\d+) units treated as available immediately \(no lead time\)\.$/);
  if (addMatch) {
    return `صنف «${addMatch[1]}»: تمت تجربة إضافة ${addMatch[2]} قطعة كأنها متاحة فوراً بالمخزن.`;
  }

  const priceMatch = raw.match(/^Product (.+): selling price adjusted by (-?\d+(?:\.\d+)?)% \(scenario only\)\.$/);
  if (priceMatch) {
    const pct = Number(priceMatch[2]);
    const dir = pct < 0 ? `تخفيض ${Math.abs(pct)}%` : `زيادة ${pct}%`;
    return `صنف «${priceMatch[1]}»: تمت تجربة ${dir} في سعر البيع (للمقارنة فقط).`;
  }

  return raw;
}

/** Plain-language top verdict summarizing the scenario for a busy shop owner. */
export function buildScenarioVerdict(
  insights: readonly ScenarioProductInsight[],
  locale: 'ar' | 'en',
): { tone: 'success' | 'warning' | 'neutral'; title: string; body: string } {
  const resolved = insights.filter(i => i.status === 'resolved');
  const reduced = insights.filter(i => i.status === 'qty_reduced');
  const newRisks = insights.filter(i => i.status === 'new_action');
  const unchanged = insights.filter(i => i.status === 'unchanged');

  if (newRisks.length > 0 && resolved.length === 0) {
    const first = newRisks[0];
    return {
      tone: 'warning',
      title: locale === 'ar' ? first.headlineAr : first.headlineEn,
      body: locale === 'ar' ? first.adviceAr : first.adviceEn,
    };
  }

  if (resolved.length > 0) {
    const first = resolved[0];
    return {
      tone: 'success',
      title:
        locale === 'ar'
          ? resolved.length === 1
            ? first.headlineAr
            : `الاختبار ده حلّ ${resolved.length} تنبيهات بالكامل`
          : resolved.length === 1
            ? first.headlineEn
            : `This scenario fully resolves ${resolved.length} alerts`,
      body: locale === 'ar' ? first.adviceAr : first.adviceEn,
    };
  }

  if (reduced.length > 0) {
    const first = reduced[0];
    return {
      tone: 'success',
      title: locale === 'ar' ? first.headlineAr : first.headlineEn,
      body: locale === 'ar' ? first.adviceAr : first.adviceEn,
    };
  }

  if (unchanged.length > 0) {
    const first = unchanged[0];
    return {
      tone: 'warning',
      title: locale === 'ar' ? first.headlineAr : first.headlineEn,
      body: locale === 'ar' ? first.adviceAr : first.adviceEn,
    };
  }

  const first = insights[0];
  if (first) {
    return {
      tone: 'neutral',
      title: locale === 'ar' ? first.headlineAr : first.headlineEn,
      body: locale === 'ar' ? first.adviceAr : first.adviceEn,
    };
  }

  return {
    tone: 'neutral',
    title:
      locale === 'ar'
        ? 'التعديل ده ما غيّرش قرارات الخطة الحالية'
        : 'This adjustment did not change any plan recommendations',
    body:
      locale === 'ar'
        ? 'جرّب كمية أو نسبة أكبر علشان تشوف الفرق العملي على قرارات الشراء أو التسعير.'
        : 'Try a larger quantity or percentage adjustment to see a meaningful shift in replenishment or pricing.',
  };
}
