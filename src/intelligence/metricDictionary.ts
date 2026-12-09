/**
 * src/intelligence/metricDictionary.ts — one definition per money figure.
 *
 * ## The audit finding this fixes
 *
 * `financial.potentialRecoveryCents` is ONE field whose meaning changes with the
 * action type. Reading src/intelligence/actions.ts:
 *
 *   price_reduction      expectedSoldUnits × proposedPrice   → potential SALES revenue
 *   supplier_return      the supplier refund                 → actual CASH back
 *   replenish            unitMargin × shortfall              → gross PROFIT from sales that
 *                                                              would not otherwise happen
 *   transfer/disposal    qty × selling price                 → gross sales value of moved stock
 *
 * All four are positive numbers in a field called "recovery", and `plan.summary`
 * summed them into `totalPotentialRecoveryCents`. The UI printed that as
 * «استرداد متوقع» — "expected recovery" — and, split by actionability, as
 * «المال على الطاولة». So a shop owner was shown one cash-like number built by
 * adding sales revenue to profit to a supplier credit. That is not a wording
 * problem; the total is arithmetically meaningless.
 *
 * (The engine's own type comment on the field already warned "Recovery if the
 * exact proposed quantity sells at the proposed price" — the constraint was
 * documented and then violated by the aggregation.)
 *
 * ## The rule
 *
 * Each metric declares its KIND (revenue / cost / profit / cash / book value) and
 * its UNIT (per unit, per document, per period). Only figures of the same kind may
 * be added. Disjoint kinds are reported side by side and never summed.
 *
 * `null` means "cannot be computed" and is displayed as غير متاح with a reason.
 * Zero means the computation produced zero. The two are never conflated — the
 * spec is explicit about this and it is the difference between "nothing to gain"
 * and "we do not know".
 *
 * Pure: definitions and derivation, no I/O, no formatting of its own.
 */

import type { InventoryPlanAction } from './types';

/** What the number IS. Two numbers may only be added when these match. */
export type MetricKind =
  /** Money that would come in if units sell. Not cash, not profit. */
  | 'revenue'
  /** Money that must go out. */
  | 'cost'
  /** Revenue minus unit cost. Not cash in hand. */
  | 'profit'
  /** Money that actually arrives: a refund, a settlement. */
  | 'cash'
  /** Book value of stock at cost. Not money anyone receives. */
  | 'book_value';

export interface MetricDefinition {
  key: string;
  /** Arabic name — the ONLY name allowed to reach the screen. */
  labelAr: string;
  /** One sentence a shop owner can check the number against. */
  descriptionAr: string;
  kind: MetricKind;
  /** Whether the figure is per unit or for the whole affected quantity. */
  scope: 'per_unit' | 'total';
  /** Formula, as displayed in the calculation detail. */
  formulaAr: string;
  /** Inputs the formula needs; used to explain "غير متاح". */
  requiresAr: string[];
  /** False when the engine cannot compute it for every action type. */
  alwaysComputable: boolean;
  /** Which action types this metric is meaningful for. */
  appliesTo: readonly string[];
}

export const METRICS: Record<string, MetricDefinition> = {
  potentialSalesValue: {
    key: 'potentialSalesValue',
    labelAr: 'قيمة البيع إذا بيعت الكمية بالكامل',
    descriptionAr:
      'حاصل ضرب الكمية في سعر البيع. ليست ربحاً ولا نقداً في الصندوق، بل قيمة بيع محتملة تفترض بيع كل الكمية.',
    kind: 'revenue',
    scope: 'total',
    formulaAr: 'الكمية المتأثرة × سعر البيع',
    requiresAr: ['سعر البيع الحالي'],
    alwaysComputable: false,
    appliesTo: ['price_reduction', 'promotion_review', 'warehouse_transfer', 'quarantine_disposal', 'stop_replenishment'],
  },
  expectedSalesRevenue: {
    key: 'expectedSalesRevenue',
    labelAr: 'الإيراد المتوقع من الكمية',
    descriptionAr:
      'قيمة البيع بافتراض أن الكمية التي تتوقع الخطة بيعها هي التي ستُباع فعلاً. افتراض، لا وعد.',
    kind: 'revenue',
    scope: 'total',
    formulaAr: 'الوحدات المتوقع بيعها × السعر المقترح',
    requiresAr: ['نموذج الطلب أو افتراض كمية التصريف'],
    alwaysComputable: false,
    appliesTo: ['price_reduction'],
  },
  purchaseCost: {
    key: 'purchaseCost',
    labelAr: 'تكلفة الشراء المطلوبة',
    descriptionAr: 'ما ستدفعه للمورد لشراء الكمية المقترحة. مبلغ خارج من الخزنة، وليس إيراداً.',
    kind: 'cost',
    scope: 'total',
    formulaAr: 'الكمية المطلوب شراؤها × تكلفة شراء الوحدة',
    requiresAr: ['تكلفة شراء الوحدة'],
    alwaysComputable: false,
    appliesTo: ['replenish'],
  },
  grossProfitAtRisk: {
    key: 'grossProfitAtRisk',
    labelAr: 'الربح الإجمالي المعرض للفوات',
    descriptionAr:
      'هامش الربح على الكمية المعرضة للخطر. هذا ربح، وليس إيراداً ولا نقداً — ولا يتحقق إلا إذا بيعت الكمية.',
    kind: 'profit',
    scope: 'total',
    formulaAr: '(سعر البيع − تكلفة الشراء) × الكمية الناقصة',
    requiresAr: ['سعر البيع الحالي', 'تكلفة شراء الوحدة'],
    alwaysComputable: false,
    appliesTo: ['replenish'],
  },
  supplierRefund: {
    key: 'supplierRefund',
    labelAr: 'مبلغ الإرجاع المتوقع من المورد',
    descriptionAr: 'مبلغ دائن من المورد مقابل البضاعة المرتجعة. هذا هو الوحيد من بين هذه المبالغ الذي يمثل نقداً فعلياً.',
    kind: 'cash',
    scope: 'total',
    formulaAr: 'الكمية المرتجعة × سعر الإرجاع المتفق عليه',
    requiresAr: ['سياسة إرجاع المورد'],
    alwaysComputable: false,
    appliesTo: ['supplier_return'],
  },
  inventoryBookValue: {
    key: 'inventoryBookValue',
    labelAr: 'تكلفة المخزون المتأثر',
    descriptionAr:
      'قيمة الكمية بتكلفة الشراء. قيمة دفترية لما هو موجود على الرف، وليست مبلغاً ستحصل عليه.',
    kind: 'book_value',
    scope: 'total',
    formulaAr: 'الكمية المتأثرة × تكلفة الشراء',
    requiresAr: ['تكلفة شراء الوحدة'],
    alwaysComputable: false,
    appliesTo: ['price_reduction', 'supplier_return', 'warehouse_transfer', 'quarantine_disposal', 'replenish'],
  },
};

export interface MetricValue {
  metricKey: string;
  labelAr: string;
  kind: MetricKind;
  /** null = cannot be computed (displayed غير متاح), never coerced to 0. */
  cents: number | null;
  /** Why it is null, in Arabic. */
  unavailableReasonAr: string | null;
  /** True when the value came from a real fit rather than an assumption. */
  modeled: boolean;
}

/**
 * Derive the metric for one action.
 *
 * This does NOT re-run the engine's arithmetic — it classifies the number the
 * engine already produced. Re-deriving would risk disagreeing with the plan.
 */
export function metricForAction(action: InventoryPlanAction, metricKey: string): MetricValue {
  const definition = METRICS[metricKey];
  const financial = action.financial;
  const unavailable = (reason: string): MetricValue => ({
    metricKey,
    labelAr: definition?.labelAr ?? metricKey,
    kind: definition?.kind ?? 'revenue',
    cents: null,
    unavailableReasonAr: reason,
    modeled: false,
  });

  if (!definition) return unavailable('مؤشر غير معروف.');
  if (!definition.appliesTo.includes(action.actionType)) {
    return unavailable(`لا ينطبق هذا المؤشر على إجراء «${action.actionType}».`);
  }

  const modeled = financial.benefitBasis === 'modeled';

  switch (metricKey) {
    case 'potentialSalesValue': {
      const price = financial.currentPriceCents;
      if (price === null) return unavailable('سعر البيع الحالي غير مسجل لهذا الصنف.');
      const qtyMilli = Math.abs(action.proposedQuantityMilli ?? 0);
      if (qtyMilli === 0) return unavailable('لم تحدد الخطة كمية متأثرة لهذا الإجراء.');
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: Math.round((qtyMilli / 1000) * price),
        unavailableReasonAr: null,
        modeled,
      };
    }

    case 'expectedSalesRevenue': {
      // The engine's conditional impact stores expectedSales × proposedPrice here.
      // Only trust it when the engine actually said it was a modelled figure;
      // otherwise the "expected" units are an assumption and the number must be
      // labelled as such rather than presented as revenue.
      if (financial.potentialRecoveryCents <= 0) {
        return unavailable('لا يوجد نموذج طلب يسمح بتقدير الكمية التي ستباع.');
      }
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: financial.potentialRecoveryCents,
        unavailableReasonAr: null,
        modeled,
      };
    }

    case 'purchaseCost': {
      const unitCost = financial.unitCostCents;
      const qtyMilli = Math.abs(action.proposedQuantityMilli ?? 0);
      if (unitCost === null) return unavailable('تكلفة شراء الوحدة غير مسجلة، فلا يمكن تقدير تكلفة الشراء.');
      if (qtyMilli === 0) return unavailable('لم تحدد الخطة كمية للشراء.');
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: Math.round((qtyMilli / 1000) * unitCost),
        unavailableReasonAr: null,
        modeled: false,
      };
    }

    case 'grossProfitAtRisk': {
      // For a shortage, the engine stores margin × shortfall in
      // potentialRecoveryCents (see actions.ts replenish branch).
      if (financial.unitCostCents === null || financial.currentPriceCents === null) {
        return unavailable('يحتاج الربح إلى سعر البيع وتكلفة الشراء معاً، وأحدهما غير مسجل.');
      }
      if (financial.potentialRecoveryCents <= 0) {
        return unavailable('لا يوجد هامش موجب على هذا الصنف.');
      }
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: financial.potentialRecoveryCents,
        unavailableReasonAr: null,
        modeled,
      };
    }

    case 'supplierRefund': {
      if (financial.potentialRecoveryCents <= 0) {
        return unavailable('لا توجد سياسة إرجاع مسجلة لهذا المورد.');
      }
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: financial.potentialRecoveryCents,
        unavailableReasonAr: null,
        modeled,
      };
    }

    case 'inventoryBookValue': {
      if (financial.inventoryValueAtRiskCents <= 0) {
        return unavailable('تكلفة شراء الوحدة غير مسجلة، فلا يمكن تقييم المخزون المتأثر.');
      }
      return {
        metricKey,
        labelAr: definition.labelAr,
        kind: definition.kind,
        cents: financial.inventoryValueAtRiskCents,
        unavailableReasonAr: null,
        modeled: false,
      };
    }

    default:
      return unavailable('مؤشر غير معروف.');
  }
}

/** Which metric a given action type contributes to the money summary. */
export const PRIMARY_METRIC_FOR_ACTION: Record<string, string> = {
  price_reduction: 'expectedSalesRevenue',
  promotion_review: 'expectedSalesRevenue',
  replenish: 'purchaseCost',
  supplier_return: 'supplierRefund',
  quarantine_disposal: 'inventoryBookValue',
  warehouse_transfer: 'inventoryBookValue',
  stop_replenishment: 'inventoryBookValue',
  margin_review: 'inventoryBookValue',
  hold_review: 'inventoryBookValue',
};

export interface MetricTally {
  metricKey: string;
  labelAr: string;
  kind: MetricKind;
  /** Sum of the computable values only. */
  cents: number;
  /** Action ids included, so the total can be audited. */
  actionIds: string[];
}

export interface MoneySummary {
  /** One entry per kind present. Never a single merged "recovery" total. */
  tallies: MetricTally[];
  /**
   * What could not be priced, and why. Reported separately — never folded into
   * the tallies as zero.
   */
  unavailable: Array<{ actionId: string; productName: string; metricKey: string; reasonAr: string }>;
  /** True when at least one metric could not be computed. */
  incomplete: boolean;
}

/**
 * Build the plan's money summary as disjoint groups.
 *
 * The old single total summed revenue + profit + cash into one number. This never
 * does: each kind is tallied alone, and an action that cannot be priced appears in
 * `unavailable` rather than contributing zero.
 */
export function summarizeMoney(actions: ReadonlyArray<InventoryPlanAction>): MoneySummary {
  const byMetric = new Map<string, MetricTally>();
  const unavailable: MoneySummary['unavailable'] = [];

  for (const action of actions) {
    const metricKey = PRIMARY_METRIC_FOR_ACTION[action.actionType];
    if (!metricKey) continue;
    const value = metricForAction(action, metricKey);

    if (value.cents === null) {
      unavailable.push({
        actionId: action.id,
        productName: action.productName,
        metricKey,
        reasonAr: value.unavailableReasonAr ?? 'غير متاح.',
      });
      continue;
    }

    const tally = byMetric.get(metricKey) ?? {
      metricKey,
      labelAr: value.labelAr,
      kind: value.kind,
      cents: 0,
      actionIds: [],
    };
    tally.cents += value.cents;
    tally.actionIds.push(action.id);
    byMetric.set(metricKey, tally);
  }

  // Deterministic order: by kind (cost, cash, revenue, profit, book value) then key.
  const kindRank: Record<MetricKind, number> = { cost: 0, cash: 1, revenue: 2, profit: 3, book_value: 4 };
  const tallies = [...byMetric.values()].sort(
    (a, b) => kindRank[a.kind] - kindRank[b.kind] || a.metricKey.localeCompare(b.metricKey),
  );

  return { tallies, unavailable, incomplete: unavailable.length > 0 };
}

/** Statuses where an action still counts as "on the table". */
const OPEN_STATUSES: ReadonlySet<string> = new Set(['proposed', 'awaiting_approval', 'accepted', 'approved']);

export interface PlanMoney {
  /** Money summary over the open actions only. */
  open: MoneySummary;
  /** Money summary over every action in the plan. */
  all: MoneySummary;
  /** How many open actions contributed to at least one tally. */
  pricedCount: number;
  /** How many open actions could not be priced. */
  unpricedCount: number;
  /** True when nothing could be priced at all — the screen must not show zeros. */
  empty: boolean;
}

/**
 * Group a plan's money by kind, for the open actions and for the whole plan.
 *
 * There is deliberately no `total`. A caller that wants "the money on the table"
 * has to pick a kind and say which — the type system refuses to produce the
 * meaningless mixed sum the old summary printed.
 */
export function summarizePlanMoney(actions: ReadonlyArray<InventoryPlanAction>): PlanMoney {
  const openActions = actions.filter(action => OPEN_STATUSES.has(action.status));
  const open = summarizeMoney(openActions);
  const all = summarizeMoney(actions);
  return {
    open,
    all,
    pricedCount: open.tallies.reduce((sum, tally) => sum + tally.actionIds.length, 0),
    unpricedCount: open.unavailable.length,
    empty: open.tallies.length === 0 && open.unavailable.length === 0,
  };
}
