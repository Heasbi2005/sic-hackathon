import type { Locale } from './dictionary';
import type {
  ActionType,
  ConditionType,
  InventoryPlanAction,
  PlanActionStatus,
  PriorityClass,
} from '../intelligence/types';
import type { MetricKind } from '../intelligence/metricDictionary';
import type { PlanEmptyKind, PlanEmptyVerdict } from '../intelligence/planEmptyState';

const CONDITION_AR: Record<ConditionType, string> = {
  expired_stock: 'منتهي الصلاحية',
  expiry_risk: 'قرب انتهاء الصلاحية',
  overstock: 'مخزون أعلى من المستهدف',
  slow_moving: 'حركة بيع أبطأ من المعتاد',
  dead_stock: 'مخزون بلا حركة',
  replenishment_shortage: 'مخزون أقل من حد الطلب',
  warehouse_imbalance: 'توزيع غير متوازن بين المخازن',
  margin_floor_breach: 'هامش ربح تحت الحد',
};

const CONDITION_EN: Record<ConditionType, string> = {
  expired_stock: 'Expired',
  expiry_risk: 'Near expiry',
  overstock: 'Above target stock',
  slow_moving: 'Slower than usual sales',
  dead_stock: 'No movement',
  replenishment_shortage: 'Below reorder level',
  warehouse_imbalance: 'Uneven warehouse split',
  margin_floor_breach: 'Margin below floor',
};

const ACTION_AR: Record<ActionType, string> = {
  price_reduction: 'تخفيض سعر',
  supplier_return: 'مرتجع للمورد',
  warehouse_transfer: 'تحويل بين المخازن',
  replenish: 'إعادة تموين',
  stop_replenishment: 'إيقاف تموين',
  quarantine_disposal: 'حجر / إتلاف',
  promotion_review: 'مراجعة عرض ترويجي',
  margin_review: 'مراجعة تسعير',
  hold_review: 'مراجعة يدوية للصنف',
};

const ACTION_EN: Record<ActionType, string> = {
  price_reduction: 'Price reduction',
  supplier_return: 'Return to supplier',
  warehouse_transfer: 'Warehouse transfer',
  replenish: 'Replenish',
  stop_replenishment: 'Stop replenishment',
  quarantine_disposal: 'Quarantine / disposal',
  promotion_review: 'Promotion review',
  margin_review: 'Pricing review',
  hold_review: 'Manual item review',
};

const STATUS_AR: Record<PlanActionStatus, string> = {
  proposed: 'ينتظر قرارك',
  awaiting_approval: 'ينتظر موافقة',
  accepted: 'وافقت عليه',
  approved: 'معتمد',
  rejected: 'رفضته',
  executed: 'تم التنفيذ',
  failed: 'فشل التنفيذ',
  expired: 'انتهت صلاحيته',
  stale: 'يحتاج إعادة حساب',
};

const STATUS_EN: Record<PlanActionStatus, string> = {
  proposed: 'Awaiting your decision',
  awaiting_approval: 'Awaiting approval',
  accepted: 'You accepted it',
  approved: 'Approved',
  rejected: 'You rejected it',
  executed: 'Executed',
  failed: 'Execution failed',
  expired: 'Expired',
  stale: 'Needs recalculation',
};

const EXECUTION_AR: Partial<Record<PlanActionStatus, string>> = {
  executed: 'نُفِّذ على المخزون',
  failed: 'لم يُنفَّذ — يمكنك إعادة المحاولة',
};

const EXECUTION_EN: Partial<Record<PlanActionStatus, string>> = {
  executed: 'Applied to stock',
  failed: 'Not executed — you can retry',
};

const PRIORITY_AR: Record<PriorityClass, string> = {
  critical: 'حرج',
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
};

const PRIORITY_EN: Record<PriorityClass, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const KIND_AR: Record<MetricKind, string> = {
  revenue: 'إيراد متوقع',
  cost: 'تكلفة',
  profit: 'ربح إجمالي',
  cash: 'نقدي',
  book_value: 'قيمة دفترية',
};

const KIND_EN: Record<MetricKind, string> = {
  revenue: 'Expected revenue',
  cost: 'Cost',
  profit: 'Gross profit',
  cash: 'Cash',
  book_value: 'Book value',
};

const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function qty(milli: number | null): string {
  if (milli === null) return '—';
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function formatAmountNumber(cents: number | null): string {
  if (cents === null) return '—';
  return (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function intelligencePageCopy(locale: Locale) {
  const en = locale === 'en';

  const conditionLabels = en ? CONDITION_EN : CONDITION_AR;
  const actionLabels = en ? ACTION_EN : ACTION_AR;
  const statusLabels = en ? STATUS_EN : STATUS_AR;
  const executionLabels = en ? EXECUTION_EN : EXECUTION_AR;
  const priorityLabels = en ? PRIORITY_EN : PRIORITY_AR;
  const kindLabels = en ? KIND_EN : KIND_AR;
  const months = en ? MONTHS_EN : MONTHS_AR;
  const currencySuffix = en ? 'EGP' : 'ج.م';

  const executionStateLabel = (status: PlanActionStatus, executionSupported: boolean): string | null => {
    const fromMap = executionLabels[status];
    if (fromMap) return fromMap;
    if (executionSupported) return null;
    return en ? 'Manual execution' : 'يُنفَّذ يدوياً';
  };

  const formatPlanDate = (isoDate: string): string => {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      const year = Number(parts[0]);
      const monthIndex = Number(parts[1]) - 1;
      const day = Number(parts[2]);
      if (Number.isFinite(year) && Number.isFinite(day) && monthIndex >= 0 && monthIndex < 12) {
        return en ? `${months[monthIndex]} ${day}, ${year}` : `${day} ${months[monthIndex]} ${year}`;
      }
    }
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return en
      ? `${months[parsed.getMonth()]} ${parsed.getDate()}, ${parsed.getFullYear()}`
      : `${parsed.getDate()} ${months[parsed.getMonth()]} ${parsed.getFullYear()}`;
  };

  const formatMoney = (cents: number | null): string => {
    if (cents === null) return '—';
    return `${formatAmountNumber(cents)} ${currencySuffix}`;
  };

  const actionCountLabel = (count: number): string => {
    if (en) {
      if (count === 0) return 'No recommendations';
      if (count === 1) return '1 recommendation';
      return `${count} recommendations`;
    }
    if (count === 0) return 'لا توجد توصيات';
    if (count === 1) return 'توصية واحدة';
    if (count === 2) return 'توصيتان';
    if (count >= 3 && count <= 10) return `${count} توصيات`;
    return `${count} توصية`;
  };

  const sanitizeEngineText = (text: string): string => {
    if (en) return text;
    return text
      .replace(/\bday\(s\)\b/gi, 'يوم')
      .replace(/\/day\b/gi, '/يوم')
      .replace(/\bdays\b/gi, 'يوم')
      .replace(/\bday\b/gi, 'يوم');
  };

  const formatRecommendationSentence = (action: InventoryPlanAction): string => {
    const unitWord = en ? 'units' : 'وحدة';
    const unitQty =
      action.proposedQuantityMilli !== null ? `${qty(action.proposedQuantityMilli)} ${unitWord}` : null;

    const evidenceValue = (label: string): string | null => {
      const raw = action.evidence.find(item => item.label === label)?.value ?? null;
      return raw ? sanitizeEngineText(raw) : null;
    };

    const availableQty = evidenceValue('Available quantity');
    const remainingShelf = evidenceValue('Remaining shelf life');
    const daysOfCover = evidenceValue('Days of cover');
    const agingDays = evidenceValue('Age since last confirmed stock-in');

    switch (action.actionType) {
      case 'price_reduction': {
        const proposed = action.proposedPriceCents ?? action.financial.proposedPriceCents;
        const discount = action.financial.proposedDiscountPct;
        const priceBit =
          proposed !== null
            ? en
              ? ` to ${formatMoney(proposed)}${discount != null ? ` (−${discount}%)` : ''}`
              : ` إلى ${formatMoney(proposed)}${discount != null ? ` (−${discount}%)` : ''}`
            : '';
        if (unitQty && remainingShelf) {
          return en
            ? `Reduce price on ${unitQty}${priceBit} · ${remainingShelf} left on shelf`
            : `خفّض السعر على ${unitQty}${priceBit} · متبقي ${remainingShelf}`;
        }
        if (unitQty) {
          return en ? `Reduce price on ${unitQty}${priceBit}` : `خفّض السعر على ${unitQty}${priceBit}`;
        }
        return en ? 'Reduce price to clear stock faster' : 'خفّض السعر لتسريع التصريف';
      }
      case 'supplier_return':
        return unitQty
          ? en
            ? `Return to supplier · ${unitQty}`
            : `أرجِع للمورد · ${unitQty}`
          : en
            ? 'Return excess quantity to the supplier'
            : 'أرجِع الكمية الفائضة للمورد';
      case 'warehouse_transfer':
        return unitQty
          ? en
            ? `Transfer between warehouses · ${unitQty}`
            : `حوّل بين المخازن · ${unitQty}`
          : en
            ? 'Transfer quantity between warehouses'
            : 'حوّل الكمية بين المخازن';
      case 'replenish':
        return unitQty
          ? en
            ? `Order replenishment · ${unitQty} to cover the gap`
            : `اطلب تموين · ${unitQty} لتغطية العجز`
          : en
            ? 'Order replenishment to cover the gap'
            : 'اطلب تمويناً لتغطية العجز';
      case 'stop_replenishment':
        return availableQty
          ? en
            ? `Stop replenishment · available ${availableQty} exceeds the cap`
            : `أوقف التموين · المتاح ${availableQty} يتجاوز الحد الأقصى`
          : en
            ? 'Pause replenishment because stock is overstocked'
            : 'أوقف التموين مؤقتاً بسبب تكدس المخزون';
      case 'quarantine_disposal':
        return unitQty
          ? en
            ? `Quarantine or dispose · ${unitQty} expired`
            : `اعزل أو أتلف · ${unitQty} منتهية الصلاحية`
          : en
            ? 'Quarantine or dispose expired quantity'
            : 'اعزل أو أتلف الكمية منتهية الصلاحية';
      case 'promotion_review':
        return daysOfCover
          ? en
            ? `Review a promotion · ${daysOfCover} days of cover`
            : `راجع عرضاً ترويجياً · تغطية ${daysOfCover} يوم`
          : en
            ? 'Review a promotion to move stock'
            : 'راجع عرضاً ترويجياً لتحريك المخزون';
      case 'margin_review':
        return en
          ? 'Review pricing · sale price is below the allowed floor'
          : 'راجع التسعير · سعر البيع أقل من الحد المسموح';
      case 'hold_review':
        if (agingDays) {
          return en
            ? `Review without action · no sales for ${agingDays}`
            : `راجع بدون إجراء · بدون مبيعات منذ ${agingDays}`;
        }
        return unitQty
          ? en
            ? `Review without action · ${unitQty}`
            : `راجع بدون إجراء · ${unitQty}`
          : en
            ? 'Review the item with no immediate action'
            : 'راجع الصنف بدون إجراء فوري';
      default:
        return `${actionLabels[action.actionType]}${unitQty ? ` · ${unitQty}` : ''}`;
    }
  };

  const mentionSummaryLines = (action: InventoryPlanAction, why: string) => {
    if (en) {
      return [
        `Item: ${action.productName}`,
        `Code: ${action.sku}`,
        `Apparent reason: ${conditionLabels[action.condition]}`,
        `Recommendation: ${formatRecommendationSentence(action)}`,
        `Explanation: ${why}`,
      ].join('\n');
    }
    return [
      `الصنف: ${action.productName}`,
      `الكود: ${action.sku}`,
      `السبب الظاهر: ${conditionLabels[action.condition]}`,
      `التوصية: ${formatRecommendationSentence(action)}`,
      `التوضيح: ${why}`,
    ].join('\n');
  };

  const localizeEmptyVerdict = (verdict: PlanEmptyVerdict): PlanEmptyVerdict => {
    if (!en) return verdict;
    const factsEn = [
      { label: 'Items analysed', value: verdict.facts[0]?.value ?? '—' },
      { label: 'Batches analysed', value: verdict.facts[1]?.value ?? '—' },
      { label: 'Data quality warnings', value: verdict.facts[2]?.value ?? '—' },
    ];
    const byKind: Record<PlanEmptyKind, { headline: string; detail: string }> = {
      noInventory: {
        headline: 'Nothing to analyse',
        detail:
          'The plan found no items in stock. Add items or receive goods first, then create the plan again.',
      },
      filterHidesRows: {
        headline: 'No recommendations in this category',
        detail: `There are recommendations in the plan, but none in the selected category. Choose All to view them.`,
      },
      nothingToDo: {
        headline: 'Stock analysed with no recommendation',
        detail:
          'Expiry, overstock, slow-movement, and replenishment rules were checked against current stock, and none triggered. Stock is within configured limits — the analysis did not fail.',
      },
    };
    const localized = byKind[verdict.kind] ?? byKind.nothingToDo;
    return { ...verdict, headline: localized.headline, detail: localized.detail, facts: factsEn };
  };

  return {
    conditionLabels,
    actionLabels,
    statusLabels,
    priorityLabels,
    kindLabels,
    executionStateLabel,
    formatPlanDate,
    formatMoney,
    formatAmountNumber,
    actionCountLabel,
    formatRecommendationSentence,
    mentionSummaryLines,
    localizeEmptyVerdict,
    perUnit: en ? 'per unit' : 'للوحدة',
    unavailable: en ? 'Unavailable' : 'غير متاح',
    errors: {
      loadPlan: en ? 'Could not load the plan.' : 'تعذر تحميل الخطة',
      loadPlans: en ? 'Could not load plans.' : 'تعذر تحميل الخطط',
      serverUnreachable: en
        ? 'Could not reach the server. Check your connection and try again.'
        : 'تعذر الوصول إلى الخادم. تحقّق من الاتصال ثم أعد المحاولة.',
      createPlan: (status: number) =>
        en ? `Could not create the plan (${status}).` : `تعذر إنشاء الخطة (${status})`,
      createPlanGeneric: en ? 'Could not create the plan.' : 'تعذر إنشاء الخطة',
      planCreatedCarried: (n: number) =>
        en
          ? `Plan created; kept ${n} decision(s) from your earlier reviews`
          : `تم إنشاء الخطة، واحتفظت بـ ${n} قراراً من مراجعاتك السابقة`,
      planCreatedFresh: en
        ? 'Action plan created from current stock data.'
        : 'تم إنشاء خطة العمل من بيانات المخزون الحالية',
      recordDecision: en ? 'Could not record the decision.' : 'تعذر تسجيل القرار',
      acceptedToast: en ? 'Accepted. You will find it under Sign-off.' : 'تم القبول. ستجده في الاعتمادات.',
      rejectedToast: en ? 'Action rejected.' : 'تم رفض الإجراء',
      bulkAccepted: (n: number) =>
        en ? `Accepted ${n} action(s). Find them under Sign-off.` : `تم قبول ${n} إجراء. ستجدها في الاعتمادات.`,
      executeFailed: en ? 'Could not execute the action.' : 'تعذر تنفيذ الإجراء',
      executedToast: en ? 'Action executed and stock updated.' : 'تم تنفيذ الإجراء وتحديث المخزون',
      savedAndRecalc: en ? 'Data saved and plan updated.' : 'تم حفظ البيانات وتحديث الخطة',
      savedRecalcFailed: en
        ? 'Data saved. Could not refresh the plan — tap Recalculate.'
        : 'تم حفظ البيانات. تعذر تحديث الخطة — اضغط «إعادة حساب».',
      recalcFailed: en ? 'Could not recalculate.' : 'تعذر إعادة الحساب',
      recalcCarried: (n: number) =>
        en
          ? `New plan; kept ${n} decision(s) from your earlier reviews`
          : `خطة جديدة، احتفظت بـ ${n} قراراً من مراجعاتك السابقة`,
      recalcFresh: en ? 'New plan created from the current state.' : 'تم إنشاء خطة جديدة من الحالة الحالية',
      exported: en ? 'Plan exported for records.' : 'تم تصدير الخطة للسجلات',
      staleMarkers: ['تغيّر', 'قديم'],
      staleMarkersEn: ['changed', 'stale', 'outdated'],
    },
    ui: {
      whatWillChange: en ? 'What will change' : 'ما الذي سيتغيّر',
      execution: en ? 'Execution' : 'التنفيذ',
      decisionPrefix: en ? 'Decision:' : 'قرار:',
      automatedPath: en ? 'Automated path available' : 'مسار آلي متاح',
      manualExecution: en ? 'Manual execution' : 'تنفيذ يدوي',
      whyHeading: en ? 'Why this recommendation?' : 'لماذا هذه التوصية؟',
      numbersUsed: en ? 'Numbers used' : 'الأرقام المستخدمة',
      fromSnapshot: en ? 'From the fixed inventory snapshot' : 'من اللقطة المخزنية المثبّتة',
      priceAndCost: en ? 'Price and cost' : 'السعر والتكلفة',
      inventoryAtRisk: en ? 'Inventory value at risk' : 'قيمة المخزون المعرّض',
      unitCost: en ? 'Unit cost' : 'تكلفة الوحدة',
      minAllowedPrice: en ? 'Minimum allowed price' : 'أقل سعر مسموح',
      calculationMethod: en ? 'How it is calculated' : 'طريقة الحساب',
      priorityPrefix: en ? 'Priority:' : 'الأولوية:',
      accept: en ? 'Accept' : 'قبول',
      reject: en ? 'Reject' : 'رفض',
      execute: en ? 'Execute' : 'تنفيذ',
      colProduct: en ? 'Item' : 'الصنف',
      colPrice: en ? `Price ${currencySuffix}` : 'السعر ج.م',
      colImpact: en ? `Impact ${currencySuffix}` : 'الأثر ج.م',
      colStatus: en ? 'Status' : 'الحالة',
      hideDetails: en ? 'Hide details' : 'إخفاء التفاصيل',
      showDetails: en ? 'Show details' : 'عرض التفاصيل',
      planning: en ? 'Planning…' : 'جاري التخطيط…',
      newPlan: en ? 'Create new plan' : 'إنشاء خطة جديدة',
      recalculate: en ? 'Recalculate' : 'إعادة حساب',
      export: en ? 'Export' : 'تصدير',
      planInfo: en ? 'Plan information' : 'معلومات الخطة',
      acceptedSection: en ? 'Recommendations you accepted' : 'توصيات قبلتها',
      archiveSection: en ? 'Closed recommendations' : 'توصيات منتهية',
      retry: en ? 'Retry' : 'إعادة المحاولة',
      emptyTitle: en ? 'No plan yet' : 'لا توجد خطة بعد',
      emptyDesc: en
        ? 'Create a deterministic action plan from expiry, overstock, slow-movement, and replenishment rules.'
        : 'أنشئ خطة عمل حتمية من قواعد الصلاحية والتكدس والبطء والتموين.',
      carryHeading: en ? 'Decisions kept from your earlier reviews' : 'قرارات محفوظة من مراجعاتك السابقة',
      hide: en ? 'Hide' : 'إخفاء',
      carryBody: en
        ? 'These actions were recalculated with the same figures, so they stayed on the decision you already made instead of being shown again.'
        : 'هذه الإجراءات أُعيد حسابها بنفس الأرقام، فبقيت على القرار الذي اتخذته سابقاً بدلاً من أن تُعرض عليك من جديد.',
      notCarriedTitle: (n: number) =>
        en ? `${n} decision(s) not carried — figures changed` : `${n} قراراً لم يُنقل — تغيّرت أرقامه`,
      notCarriedBody: en
        ? 'The earlier decision was tied to the stock, price, and batch it was made on. When those change, the review is no longer valid, so the action returns to awaiting your decision.'
        : 'القرار السابق مرتبط بالمخزون والسعر والتشغيلة التي اتُّخذ عليها. تغيّرها يعني أن المراجعة السابقة لم تعد صالحة، فأُعيد الإجراء إلى «بحاجة لقرارك».',
      completeData: en ? 'Complete data' : 'استكمل البيانات',
      completeDataN: (n: number) =>
        en ? `Complete ${n} items at once` : `استكمل ${n} أصناف مرة واحدة`,
      capabilityNotes: (n: number) =>
        en
          ? `${n} system capability note(s) are recorded in the export file — nothing needs action from you.`
          : `${n} ملاحظات على قدرات النظام مسجّلة في ملف التصدير — لا شيء يحتاج إجراءً منك.`,
      blockersHeading: en ? 'Missing data blocking recommendations' : 'بيانات ناقصة تمنع التوصية',
      reviewedAllTitle: en ? 'You reviewed this plan’s recommendations' : 'راجعت توصيات هذه الخطة',
      reviewedAllBody: en
        ? 'What you accepted appears under Sign-off, including what the system can execute.'
        : 'ما قبلته يظهر في الاعتمادات، ومنها ما يمكن تنفيذه من النظام.',
      openApprovals: en ? 'Open Sign-off' : 'فتح الاعتمادات',
      selectedCount: (n: number) => (en ? `${n} selected` : `تم تحديد ${n}`),
      acceptSelected: en ? 'Accept selected' : 'قبول المحدد',
      clearSelection: en ? 'Clear selection' : 'إلغاء التحديد',
      executeDialogTitle: en ? 'Execute inventory action' : 'تنفيذ الإجراء المخزني',
      executeDialogBody: (actionLabel: string, product: string) =>
        en
          ? `«${actionLabel}» will be executed for «${product}» and data will be updated.`
          : `سيتم تنفيذ «${actionLabel}» على الصنف «${product}» وتحديث البيانات.`,
      planInfoTitle: en ? 'Plan information' : 'معلومات الخطة',
      analysisDate: en ? 'Analysis date' : 'تاريخ التحليل',
      rulesetVersion: en ? 'Ruleset version' : 'إصدار القواعد',
      configVersion: en ? 'Configuration version' : 'إصدار الإعدادات',
      algorithmVersion: en ? 'Algorithm version' : 'إصدار الخوارزمية',
      planHash: en ? 'Plan hash' : 'بصمة الخطة (Plan Hash)',
      snapshotHash: en ? 'Snapshot hash' : 'بصمة اللقطة (Snapshot Hash)',
      planMeta: (date: string, awaiting: number) => {
        if (awaiting === 0) return en ? `Plan ${date}` : `خطة ${date}`;
        const count =
          awaiting === 1
            ? en
              ? 'one decision waiting for you'
              : 'قرار واحد ينتظرك'
            : en
              ? `${awaiting} decisions waiting for you`
              : `${awaiting} قرارات تنتظرك`;
        return en ? `Plan ${date} · ${count}` : `خطة ${date} · ${count}`;
      },
    },
  };
}