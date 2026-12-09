/**
 * src/intelligence/warningGuide.ts — what a data warning actually means.
 *
 * ## The problem
 *
 * The plan screen listed 7 warnings for a tenant whose only real problem was two
 * missing fields on one product. The other five were the engine stating what its
 * data model cannot do at all:
 *
 *   missing_price / missing_cost        ← your product data   (fixable, actionable)
 *   no_price_elasticity                 ← our design          (never fixable here)
 *   no_supplier_return_policy           ← our design
 *   no_warehouse_dimension              ← our design
 *   no_reservations                     ← our design
 *   no_open_purchase_orders             ← the ERP schema
 *
 * Rendering them as one flat list of codes says "your inventory has 7 problems",
 * which is false. Worse, the fixable ones are the ones nobody touches, because
 * they were indistinguishable from the design notes.
 *
 * ## What this module does
 *
 * Classifies each warning into what the reader can do about it, and phrases the
 * consequence in terms the shop understands. It never invents a fix for a design
 * limitation — those are reported as "not available yet", not as chores.
 *
 * The engine's warning CODES are a contract (agent tools and audit records read
 * them), so this translates at presentation only and never rewrites the code.
 *
 * Pure: no I/O, no clock.
 */

export type WarningKind =
  /** Something in THIS tenant's data is missing or contradictory. Fixable today. */
  | 'data'
  /** A capability the product does not have. Nobody in the shop can fix it. */
  | 'design'
  /** Worth knowing, no action needed. */
  | 'info';

export interface WarningExplanation {
  code: string;
  kind: WarningKind;
  /** Short, shop-level statement of the consequence. */
  title: string;
  /** What stops working because of it. */
  consequence: string;
  /** The concrete next step, or null when the reader cannot act on it. */
  fix: string | null;
  /** Where to go in the app to fix it, when there is a place to go. */
  route?: { label: string; href: string };
  /** Products this applies to, when the warning names them. */
  productIds: string[];
  /** Raw engine message, kept for the audit trail and for support. */
  raw: string;
  severity: string;
}

interface GuideEntry {
  kind: WarningKind;
  title: string;
  consequence: string;
  fix: string | null;
  route?: { label: string; href: string };
}

/**
 * Every code the engine can emit.
 *
 * `tests/intelligence/warning-guide.test.ts` scans `src/intelligence/**` for
 * `code: '…'` literals and fails if a code is emitted that is missing here — so
 * a new warning can never reach the screen untranslated.
 */
export const WARNING_GUIDE: Record<string, GuideEntry> = {
  // ---- this tenant's data ------------------------------------------------
  missing_price: {
    kind: 'data',
    title: 'صنف بدون سعر بيع',
    consequence: 'لا يمكن اقتراح تخفيض أو حساب عائد على هذا الصنف.',
    fix: 'أدخل سعر البيع للصنف. بعدها أعد حساب الخطة ليظهر أثره.',
    route: { label: 'الأصناف', href: '/inventory/items' },
  },
  missing_cost: {
    kind: 'data',
    title: 'صنف بدون تكلفة شراء',
    consequence: 'لا يمكن حساب الهامش ولا أقل سعر مسموح، فتتوقف قرارات التسعير.',
    fix: 'أدخل تكلفة الشراء (من آخر فاتورة شراء أو استلام بضاعة).',
    route: { label: 'الأصناف', href: '/inventory/items' },
  },
  missing_expiry: {
    kind: 'data',
    title: 'تشغيلة بدون تاريخ صلاحية',
    consequence: 'التشغيلة مستبعدة من تحليل الصلاحية، فقد تنتهي دون تنبيه.',
    fix: 'أضف تاريخ الصلاحية للتشغيلة عند الاستلام أو من بطاقة الصنف.',
    route: { label: 'الأصناف', href: '/inventory/items' },
  },
  batch_over_available: {
    kind: 'data',
    title: 'كمية التشغيلات أكبر من المخزون',
    consequence: 'تحليل الصلاحية محدود بالتشغيلات المسجلة لأن الأرقام غير متسقة.',
    fix: 'راجع أرصدة التشغيلات مع رصيد الصنف — غالباً استلام أو جرد لم يُسجَّل.',
    route: { label: 'الجرد والتسويات', href: '/inventory/stocktake' },
  },
  negative_stock: {
    kind: 'data',
    title: 'رصيد سالب',
    consequence: 'الصنف محجوب: أي إجراء يخصه لن يُقترح حتى يصح الرصيد.',
    fix: 'اعمل جرداً أو تسوية للصنف لتصحيح الرصيد.',
    route: { label: 'الجرد والتسويات', href: '/inventory/stocktake' },
  },

  // `zero_observed_sales` and `demand_suppressed_by_stockout` are deliberately
  // NOT here: they are per-product quality markers inside the snapshot
  // (`productWarnings`), never entries in `plan.dataQuality`. Listing them would
  // mean carrying explanations for warnings that can never reach the screen.
  // tests/intelligence/warning-guide.test.ts fails if such a dead entry exists.

  // ---- capabilities the product does not have yet -----------------------
  no_price_elasticity: {
    kind: 'design',
    title: 'مرونة السعر غير محسوبة بعد',
    consequence: 'التخفيض يُحسب على أن الطلب لن يتغير، ويُوسَم العائد بأنه مشروط.',
    fix: 'يحتاج 8 أسابيع من تاريخ أسعار حقيقي. يتفعّل تلقائياً عند توفره — لا حاجة لأي إجراء منك.',
  },
  no_supplier_return_policy: {
    kind: 'design',
    title: 'مرتجعات الموردين غير مفعّلة',
    consequence: 'لا تُقترح إعادة بضاعة للمورد، حتى لو كانت الصلاحية قريبة.',
    fix: 'يحتاج سياسة إرجاع لكل مورد. غير متاح حالياً — التشغيل يدوي.',
  },
  no_warehouse_dimension: {
    kind: 'design',
    title: 'المخزون غير مقسَّم على مخازن',
    consequence: 'لا تُقترح تحويلات بين المخازن لأن النظام لا يعرف أرصدة كل مخزن.',
    fix: 'غير متاح في نموذج البيانات الحالي — تحويلات المخازن تتم يدوياً.',
  },
  no_reservations: {
    kind: 'design',
    title: 'لا يوجد حجز مخزون',
    consequence: 'المتاح = المسجَّل؛ لا يوجد مخزون محجوز لطلبات مؤكدة غير مصروفة.',
    fix: 'معلومة تصميمية فقط — لا إجراء مطلوب.',
  },
  no_open_purchase_orders: {
    kind: 'design',
    title: 'أوامر الشراء المفتوحة غير مخزَّنة',
    consequence: 'إعادة التموين لا تُخصم منها الكميات القادمة في الطريق.',
    fix: 'غير متاح — يُحسب على المخزون الفعلي فقط.',
  },
};

const FALLBACK: GuideEntry = {
  kind: 'info',
  title: 'تحذير من المحرّك',
  consequence: 'تعذّر تصنيف هذا التحذير في الواجهة.',
  fix: null,
};

export interface WarningGroup {
  kind: WarningKind;
  /** One line the shop can act on immediately, or is told nothing is needed. */
  headline: string;
  items: WarningExplanation[];
}

export interface WarningSummary {
  /** Fixable data problems, most frequent product first. */
  data: WarningExplanation[];
  /** Product-data warnings grouped by code, for a compact "N اصناف" line. */
  dataGroups: Array<{ code: string; title: string; productIds: string[]; fix: string | null; route?: { label: string; href: string } }>;
  /** Design limitations, shown separately and calmly. */
  design: WarningExplanation[];
  /** Informational notes. */
  info: WarningExplanation[];
  /** The count that belongs in a KPI strip — fixable problems only. */
  actionableCount: number;
  /** Total warnings, for the "of which" line. */
  totalCount: number;
  /** One sentence to lead with. */
  headline: string;
}

const EMPTY: WarningSummary = {
  data: [],
  dataGroups: [],
  design: [],
  info: [],
  actionableCount: 0,
  totalCount: 0,
  headline: 'لا توجد تحذيرات على البيانات.',
};

const severityRank: Record<string, number> = { blocking: 0, warning: 1, info: 2 };

/**
 * @param warnings `plan.dataQuality` exactly as the server returned it
 */
export function summarizeWarnings(
  warnings: ReadonlyArray<{ code?: unknown; message?: unknown; severity?: unknown; productId?: unknown }> | null | undefined,
): WarningSummary {
  if (!Array.isArray(warnings) || warnings.length === 0) return EMPTY;

  const explanations: WarningExplanation[] = [];
  for (const warning of warnings) {
    const code = String(warning?.code ?? 'unknown');
    const entry = WARNING_GUIDE[code] ?? FALLBACK;
    explanations.push({
      code,
      kind: entry.kind,
      title: entry.title,
      consequence: entry.consequence,
      fix: entry.fix,
      route: entry.route,
      productIds: typeof warning?.productId === 'string' && warning.productId ? [warning.productId] : [],
      raw: String(warning?.message ?? ''),
      severity: String(warning?.severity ?? 'warning'),
    });
  }

  explanations.sort(
    (a, b) =>
      (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3) ||
      a.code.localeCompare(b.code) ||
      (a.productIds[0] ?? '').localeCompare(b.productIds[0] ?? ''),
  );

  const data = explanations.filter(entry => entry.kind === 'data');

  // Group the fixable ones by code: "2 أصناف بدون سعر بيع" is one chore, not two.
  const groupMap = new Map<string, WarningExplanation[]>();
  for (const entry of data) {
    const list = groupMap.get(entry.code) ?? [];
    list.push(entry);
    groupMap.set(entry.code, list);
  }
  const dataGroups = [...groupMap.entries()]
    .map(([code, list]) => ({
      code,
      title: list[0].title,
      productIds: [...new Set(list.flatMap(entry => entry.productIds))],
      fix: list[0].fix,
      route: list[0].route,
    }))
    .sort((a, b) => b.productIds.length - a.productIds.length || a.code.localeCompare(b.code));

  const actionableCount = data.length;
  const totalCount = explanations.length;

  const headline =
    actionableCount === 0
      ? `لا شيء يحتاج تصحيحاً في بياناتك (${totalCount} ملاحظات تصميمية).`
      : actionableCount === 1
        ? 'مشكلة بيانات واحدة تمنع بعض التوصيات — والباقي ملاحظات تصميمية.'
        : `${actionableCount} مشكلات بيانات تمنع بعض التوصيات — والباقي ملاحظات تصميمية.`;

  return {
    data,
    dataGroups,
    design: explanations.filter(entry => entry.kind === 'design'),
    info: explanations.filter(entry => entry.kind === 'info'),
    actionableCount,
    totalCount,
    headline,
  };
}
