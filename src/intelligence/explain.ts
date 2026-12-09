import type { InventoryPlanAction } from './types';

/**
 * Engine evidence labels → Arabic.
 *
 * The engine emits these in English on purpose: the same strings are the
 * contract for the agent tools and the audit trail, so they must not change with
 * the UI language. This table is the presentation layer for them.
 *
 * It was missing six labels — all of them introduced by the OR upgrade
 * (safety stock, demand variability, s/S targets, replenishment policy) — so the
 * plan tab printed those as raw English keys. `tests/intelligence/labels.test.ts`
 * now reads the engine source and fails if any emitted label has no entry, so
 * the table cannot fall behind the engine again.
 */
const EVIDENCE_LABELS: Record<string, string> = {
  'Available quantity': 'الكمية المتاحة',
  'Deterministic daily demand': 'متوسط البيع اليومي',
  'Days of cover': 'أيام تغطية المخزون',
  'Reorder level (policy)': 'حد إعادة الطلب',
  'Maximum stock (configured cover)': 'الحد الأقصى للمخزون',
  'Excess above maximum': 'الفائض فوق الحد الأقصى',
  'Allocated quantity after overlap check': 'الكمية المشمولة بالتوصية',
  'Batch quantity': 'كمية التشغيلية',
  'Expiry date': 'تاريخ الصلاحية',
  'Batch status': 'حالة التشغيلية',
  'Remaining shelf life': 'العمر المتبقي',
  'Expected demand before expiry': 'الطلب المتوقع قبل انتهاء الصلاحية',
  'Configured expiry warning window': 'نافذة التنبيه للصلاحية',
  'Sales velocity (selling days)': 'أيام البيع الفعلية',
  'Coverage threshold': 'حد التغطية المعتمد',
  'Net units sold in the observation window': 'الوحدات المباعة في فترة الرصد',
  'Age since last confirmed stock-in': 'المدة منذ آخر استلام',
  'Dead-stock age threshold': 'حد اعتبار المخزون راكداً',
  'Inventory position': 'رصيد المخزون',
  'Reorder point': 'نقطة إعادة الطلب',
  'Outstanding purchase orders': 'أوامر شراء معلّقة',
  'Current selling price': 'سعر البيع الحالي',
  'Unit cost': 'تكلفة الوحدة',
  'Minimum permitted price': 'أقل سعر مسموح',
  'Safety stock basis': 'أساس مخزون الأمان',
  'Demand variability (CV / class)': 'تذبذب الطلب (معامل التباين / الفئة)',
  'Expected daily demand (selling days)': 'الطلب اليومي المتوقع (أيام البيع)',
  'Order-up-to target': 'حد الطلب الأعلى',
  'Order-up-to target (s, S)': 'حد الطلب الأعلى (سياسة s, S)',
  'Replenishment policy': 'سياسة التموين',
};

/**
 * How a condition reads INSIDE a sentence: «الصنف {condition}». The old values
 * were bare status nouns («تكدس مخزون», «نقص توريد») which, dropped after «عليه»,
 * produced "الصنف عليه تكدس مخزون" — a label stapled to a preposition instead of
 * a statement about the stock. These are the grammatical predicate forms.
 */
const CONDITION_AR: Record<string, string> = {
  expired_stock: 'منتهي الصلاحية',
  expiry_risk: 'قريب من انتهاء الصلاحية',
  overstock: 'مخزونه أعلى من المستوى المستهدف',
  slow_moving: 'بيعه أبطأ من المعتاد',
  dead_stock: 'مخزونه بلا حركة بيع',
  replenishment_shortage: 'رصيده أقل من حد إعادة الطلب',
  warehouse_imbalance: 'توزيعه غير متوازن بين المخازن',
  margin_floor_breach: 'هامش ربحه تحت الحد المعتمد',
  no_history: 'لا يوجد سجل مبيعات كافٍ عنه',
};

/**
 * A condition as a complete problem sentence — subject included, so it can be
 * dropped anywhere without the caller stitching a preposition around it. The
 * spec requires the problem to be its own field, never concatenated into the
 * action label, and this is what that field says.
 */
export function conditionProblemSentence(action: InventoryPlanAction): string {
  const name = action.productName;
  switch (action.condition) {
    case 'overstock':
      return `${name}: الكمية الموجودة أكبر مما يستطيع البيع تصريفه قبل أن يقترب انتهاء الصلاحية.`;
    case 'expiry_risk':
      return `${name}: دفعة قاربت انتهاء الصلاحية وما زالت في المخزون.`;
    case 'expired_stock':
      return `${name}: الكمية الموجودة انتهت صلاحيتها ولا يجوز بيعها.`;
    case 'slow_moving':
      return `${name}: معدل البيع أبطأ من المعتاد، فالمخزون يتراكم.`;
    case 'dead_stock':
      return `${name}: لا توجد مبيعات مسجلة، والمخزون محتجز بلا فائدة.`;
    case 'replenishment_shortage':
      return `${name}: الرصيد أقل من حد إعادة الطلب، وقد ينفد قبل وصول توريد جديد.`;
    case 'warehouse_imbalance':
      return `${name}: الكمية موزعة بشكل غير متوازن بين المخازن.`;
    case 'margin_floor_breach':
      return `${name}: سعر البيع الحالي لا يحقق الحد الأدنى للهامش.`;
    default:
      return `${name}: يحتاج مراجعة بناءً على أرقام المخزون الحالية.`;
  }
}

function qtyLabel(milli: number | null): string | null {
  if (milli === null) return null;
  const value = milli / 1000;
  const text = Number.isInteger(value) ? String(value) : value.toFixed(3);
  return text;
}

function money(cents: number | null): string | null {
  if (cents === null) return null;
  return `${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`;
}

function evidence(action: InventoryPlanAction, label: string): string | null {
  const raw = action.evidence.find(item => item.label === label)?.value ?? null;
  if (!raw) return null;
  return localizeEngineValue(raw);
}

export function translateEvidenceLabel(label: string): string {
  return EVIDENCE_LABELS[label] || label;
}

/**
 * Engine values are English on purpose. `day(s)` has no word boundary after the
 * closing parenthesis, so a trailing `\b` left the screen reading «22 يوم(s)».
 */
export function localizeEngineValue(value: string): string {
  return value
    .replace(/\bnot available \(zero demand\)/gi, 'غير متاح (لا توجد مبيعات)')
    .replace(/\bstockout day\(s\)/gi, 'يوم نفاد')
    .replace(/\bday\(s\)/gi, 'يوم')
    .replace(/\/day\b/gi, '/يوم')
    .replace(/\bdays\b/gi, 'يوم')
    .replace(/\bday\b/gi, 'يوم');
}

export function formatEvidenceValue(value: string): string {
  return localizeEngineValue(value);
}

export function buildWhyExplanation(action: InventoryPlanAction): string {
  const qty = qtyLabel(action.proposedQuantityMilli);
  const condition = CONDITION_AR[action.condition] || action.condition;
  const cover = evidence(action, 'Days of cover');
  const excess = evidence(action, 'Excess above maximum');
  const maxStock = evidence(action, 'Maximum stock (configured cover)');
  const remaining = evidence(action, 'Remaining shelf life');
  const available = evidence(action, 'Available quantity');
  const currentPrice = money(action.financial.currentPriceCents);
  const proposedPrice = money(action.proposedPriceCents ?? action.financial.proposedPriceCents);
  const discount = action.financial.proposedDiscountPct;
  const floor = money(action.financial.minimumPriceCents);

  switch (action.actionType) {
    case 'price_reduction': {
      const parts = [`${action.productName} مخزونه أعلى من المستوى المستهدف.`];
      if (cover) parts.push(`المخزون الحالي يكفي حوالي ${cover} يوم.`);
      if (maxStock) parts.push(`حد التغطية المعتمد عندكم ${maxStock}.`);
      if (excess || qty) parts.push(`الفائض المطلوب تحريكه حوالي ${excess || qty} وحدة.`);
      if (currentPrice && proposedPrice) {
        const discountText = discount != null ? ` بخصم ${discount}%` : '';
        parts.push(`نقترح خفض السعر من ${currentPrice} إلى ${proposedPrice}${discountText}.`);
      }
      if (floor) parts.push(`السعر الجديد يبقى فوق حد التكلفة ${floor}.`);
      return parts.join(' ');
    }
    case 'supplier_return':
      return `${action.productName}: ${condition}. الأوضح إرجاع ${qty || 'الكمية الفائضة'} للمورد بدل تجميد رأس المال.`;
    case 'warehouse_transfer':
      return `${action.productName} موزع بشكل غير متوازن بين المخازن. تحويل ${qty || 'الكمية'} يعيد التوازن بدون شراء جديد.`;
    case 'replenish':
      return `${action.productName} تحت حد التموين (${available || 'الرصيد الحالي منخفض'}). اطلب ${qty || 'كمية تغطي العجز'} قبل نفاد الصنف.`;
    case 'stop_replenishment':
      return `${action.productName} متكدس${available ? ` (المتاح ${available})` : ''}. أوقف التموين مؤقتاً حتى ينخفض الرصيد.`;
    case 'quarantine_disposal':
      return `${action.productName} منتهي الصلاحية. اعزل أو أتلف ${qty || 'الكمية'} حتى لا تُصرف بالخطأ.`;
    case 'promotion_review':
      return `${action.productName} بطيء الحركة${cover ? ` وتغطيته ${cover} يوم` : ''}. راجع عرضاً ترويجياً لتحريكه.`;
    case 'margin_review':
      return `سعر بيع ${action.productName} أقل من الحد المسموح${floor ? ` (${floor})` : ''}. راجع التسعير قبل أي خصم جديد.`;
    case 'hold_review':
      return `${action.productName} يحتاج مراجعة يدوية. لا يوجد إجراء تلقائي آمن حالياً${remaining ? `، والعمر المتبقي ${remaining}` : ''}.`;
    default:
      return `${action.productName}: ${condition}. راجع الكمية المقترحة قبل التنفيذ.`;
  }
}

export function buildCalculationSteps(action: InventoryPlanAction): {
  intro: string;
  steps: string[];
  result: string;
} {
  const qty = qtyLabel(action.proposedQuantityMilli);
  const cost = money(action.financial.unitCostCents);
  const current = money(action.financial.currentPriceCents);
  const floor = money(action.financial.minimumPriceCents);
  const proposed = money(action.proposedPriceCents ?? action.financial.proposedPriceCents);
  const discount = action.financial.proposedDiscountPct;
  const atRisk = money(action.financial.inventoryValueAtRiskCents);

  if (action.actionType === 'price_reduction') {
    return {
      intro: 'الحساب يعتمد على التكلفة وسقف الخصم المعتمد، بدون تخمين لزيادة الطلب.',
      steps: [
        cost && floor ? `أقل سعر يحافظ على الهامش: ${floor} من تكلفة ${cost}.` : 'أقل سعر = التكلفة مع هامش الربح الأدنى المعتمد.',
        discount != null
          ? `الخصم المقترح ${discount}% ولا يتجاوز سقف السياسة.`
          : 'الخصم لا يتجاوز سقف السياسة.',
        current && proposed ? `السعر الجديد ${proposed} بدل ${current}.` : '',
        qty ? `الكمية المشمولة: ${qty} وحدة.` : '',
      ].filter(Boolean),
      result: qty && proposed ? `النتيجة: ${qty} وحدة بالسعر ${proposed}.` : traceResult(action),
    };
  }

  return {
    intro: 'الأرقام مأخوذة من رصيد المخزون وحركة البيع الفعلية.',
    steps: [
      qty ? `الكمية المقترحة: ${qty} وحدة.` : '',
      atRisk ? `قيمة المخزون المعرّض: ${atRisk}.` : '',
      cost ? `تكلفة الوحدة: ${cost}.` : '',
    ].filter(Boolean),
    result: traceResult(action)
      .replace(/\bproposed at\b/gi, 'بسعر مقترح')
      .replace(/\boff\b/gi, 'خصم من'),
  };
}

/**
 * The trace result, or a plain fallback.
 *
 * A stored action can legitimately carry no `result` — older records, or a
 * candidate that produced no summary sentence. Reading it directly threw inside
 * the render tree and blanked the entire plan tab, so one malformed action hid
 * every other recommendation. Explanations degrade; they do not crash.
 */
function traceResult(action: InventoryPlanAction): string {
  const raw = (action.calculationTrace as { result?: unknown } | undefined)?.result;
  return typeof raw === 'string' && raw.trim() ? raw : 'لا يوجد وصف محفوظ لهذا الحساب.';
}

/**
 * Grouping for the "numbers used" list.
 *
 * An action carries 4–12 evidence items. Rendered as one flat list they read as
 * a wall of pairs, and the reader cannot tell which numbers describe the shelf
 * (stock), which describe demand, and which are policy settings. Grouping is
 * presentation only: it never drops or reorders the values themselves.
 */
export type EvidenceGroup = 'stock' | 'demand' | 'policy' | 'money' | 'other';

const GROUP_OF: Record<string, EvidenceGroup> = {
  'Available quantity': 'stock',
  'Inventory position': 'stock',
  'Batch quantity': 'stock',
  'Batch status': 'stock',
  'Expiry date': 'stock',
  'Remaining shelf life': 'stock',
  'Excess above maximum': 'stock',
  'Maximum stock (configured cover)': 'stock',
  'Age since last confirmed stock-in': 'stock',
  'Dead-stock age threshold': 'stock',
  'Allocated quantity after overlap check': 'stock',
  'Days of cover': 'demand',
  'Coverage threshold': 'demand',
  'Deterministic daily demand': 'demand',
  'Sales velocity (selling days)': 'demand',
  'Expected daily demand (selling days)': 'demand',
  'Expected demand before expiry': 'demand',
  'Net units sold in the observation window': 'demand',
  'Demand variability (CV / class)': 'demand',
  'Reorder level (policy)': 'policy',
  'Reorder point': 'policy',
  'Order-up-to target': 'policy',
  'Order-up-to target (s, S)': 'policy',
  'Outstanding purchase orders': 'policy',
  'Replenishment policy': 'policy',
  'Safety stock basis': 'policy',
  'Configured expiry warning window': 'policy',
  'Unit cost': 'money',
  'Current selling price': 'money',
  'Minimum permitted price': 'money',
};

export function evidenceGroup(label: string): EvidenceGroup {
  return GROUP_OF[label] ?? 'other';
}

/** Reading order: physical facts first, policy last, money where it belongs. */
export const EVIDENCE_GROUP_ORDER: EvidenceGroup[] = ['stock', 'demand', 'policy', 'money', 'other'];

export const EVIDENCE_GROUP_TITLES: Record<EvidenceGroup, string> = {
  stock: 'المخزون',
  demand: 'الطلب والتغطية',
  policy: 'إعدادات السياسة',
  money: 'السعر والتكلفة',
  other: 'تفاصيل أخرى',
};
