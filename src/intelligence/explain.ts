import type { InventoryPlanAction } from './types';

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
};

const CONDITION_AR: Record<string, string> = {
  expired_stock: 'منتهي الصلاحية',
  expiry_risk: 'قرب انتهاء الصلاحية',
  overstock: 'تكدس مخزون',
  slow_moving: 'حركة بطيئة',
  dead_stock: 'مخزون راكد',
  replenishment_shortage: 'نقص توريد',
  warehouse_imbalance: 'اختلال مخازن',
  margin_floor_breach: 'هامش ربح منخفض',
};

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
  return raw
    .replace(/\bnot available \(zero demand\)/gi, 'غير متاح (لا توجد مبيعات)')
    .replace(/\bday\(s\)\b/gi, 'يوم')
    .replace(/\/day\b/gi, '/يوم')
    .replace(/\bdays\b/gi, 'يوم')
    .replace(/\bday\b/gi, 'يوم');
}

export function translateEvidenceLabel(label: string): string {
  return EVIDENCE_LABELS[label] || label;
}

export function formatEvidenceValue(value: string): string {
  return value
    .replace(/\bnot available \(zero demand\)/gi, 'غير متاح (لا توجد مبيعات)')
    .replace(/\bday\(s\)\b/gi, 'يوم')
    .replace(/\/day\b/gi, '/يوم')
    .replace(/\bdays\b/gi, 'يوم')
    .replace(/\bday\b/gi, 'يوم');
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
      const parts = [`${action.productName} عليه ${condition}.`];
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
      return `${action.productName} عليه ${condition}. الأوضح إرجاع ${qty || 'الكمية الفائضة'} للمورد بدل تجميد رأس المال.`;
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
      return `${action.productName} عليه ${condition}. راجع الكمية المقترحة قبل التنفيذ.`;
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
      result: qty && proposed ? `النتيجة: ${qty} وحدة بالسعر ${proposed}.` : action.calculationTrace.result,
    };
  }

  return {
    intro: 'الأرقام مأخوذة من رصيد المخزون وحركة البيع الفعلية.',
    steps: [
      qty ? `الكمية المقترحة: ${qty} وحدة.` : '',
      atRisk ? `قيمة المخزون المعرّض: ${atRisk}.` : '',
      cost ? `تكلفة الوحدة: ${cost}.` : '',
    ].filter(Boolean),
    result: action.calculationTrace.result
      .replace(/\bproposed at\b/gi, 'بسعر مقترح')
      .replace(/\boff\b/gi, 'خصم من'),
  };
}
