/**
 * src/intelligence/warningFix.ts — turning a data warning into a form field.
 *
 * ## Why this exists
 *
 * The warnings panel says "صنف بدون سعر بيع — أدخل سعر البيع" and offers a button
 * to the products screen. That is a real improvement on a bare code, but it still
 * asks the shop owner to: leave the plan, find the product among hundreds, work
 * out which field the engine means, save, come back, and re-run the plan. The two
 * blocked fields are usually exactly the two nobody fills in.
 *
 * So the plan screen asks for the value inline. This module decides, per warning
 * code, whether an inline edit is possible at all and what to ask for.
 *
 * ## The rule that shapes everything here
 *
 * A fix may only be offered for a warning that is *about a value the user owns*.
 * Capability limitations (`no_price_elasticity`, `no_reservations`, …) are never
 * editable — offering a form for something the data model cannot store would be a
 * lie, and worse, a form that appears to work and changes nothing.
 *
 * Money is handled in piastres, as the whole codebase does, so the conversion to
 * "8.00" and back happens in one tested place rather than in JSX.
 *
 * Pure: no I/O, no clock, no React.
 */

import { WARNING_GUIDE, type WarningExplanation } from './warningGuide';

/** The product fields the engine actually reads to unblock pricing. */
export type FixableField = 'priceCents' | 'costCents';

export interface FixFieldSpec {
  field: FixableField;
  /** What the input asks for. */
  label: string;
  /** A worked example so the owner knows the expected format. */
  placeholder: string;
  /** Why the engine needs it, in shop terms. */
  helper: string;
}

export interface WarningFixSpec {
  code: string;
  productId: string;
  productName: string;
  /** Fields to ask for, in the order the engine needs them. */
  fields: FixFieldSpec[];
  /** One line stating what becomes possible once saved. */
  unblocks: string;
}

const FIELD_SPECS: Record<FixableField, FixFieldSpec> = {
  priceCents: {
    field: 'priceCents',
    label: 'سعر البيع للوحدة',
    placeholder: '8.00',
    helper: 'السعر الذي تبيعه به فعلاً، لا السعر المعلن على الرف.',
  },
  costCents: {
    field: 'costCents',
    label: 'تكلفة الشراء للوحدة',
    placeholder: '6.25',
    helper: 'من آخر فاتورة شراء أو استلام. عليها يُحسب الهامش وأقل سعر مسموح.',
  },
};

/** Which product field each warning code asks for. Absent ⇒ not editable inline. */
const CODE_TO_FIELDS: Record<string, FixableField[]> = {
  missing_price: ['priceCents'],
  missing_cost: ['costCents'],
};

/**
 * Can this warning be fixed from the plan screen?
 *
 * Requires: a code we know how to edit, AND a concrete product to edit. A warning
 * without a `productId` cannot be routed anywhere, so it is not offered inline.
 */
export function fixSpecForWarning(
  warning: Pick<WarningExplanation, 'code' | 'productIds'>,
  productNames: Readonly<Record<string, string>> = {},
): WarningFixSpec | null {
  const fields = CODE_TO_FIELDS[warning.code];
  if (!fields) return null;

  const productId = warning.productIds[0];
  if (!productId) return null;

  const name = productNames[productId] || productId;

  return {
    code: warning.code,
    productId,
    productName: name,
    fields: fields.map(field => FIELD_SPECS[field]),
    unblocks:
      warning.code === 'missing_price'
        ? 'بعد الحفظ يصبح الصنف مرشحاً لقرارات التسعير، ويُحتسب عائده في الخطة التالية.'
        : 'بعد الحفظ يُحسب الهامش وأقل سعر مسموح، ويظهر أثر التخفيض على العائد.',
  };
}

/** Group the fixable warnings by product, so one dialog covers a product's gaps. */
export interface ProductFixGroup {
  productId: string;
  productName: string;
  codes: string[];
  fields: FixFieldSpec[];
  unblocks: string[];
}

export function groupFixesByProduct(
  warnings: ReadonlyArray<Pick<WarningExplanation, 'code' | 'productIds'>>,
  productNames: Readonly<Record<string, string>> = {},
): ProductFixGroup[] {
  const byProduct = new Map<string, ProductFixGroup>();

  for (const warning of warnings) {
    const spec = fixSpecForWarning(warning, productNames);
    if (!spec) continue;

    const group = byProduct.get(spec.productId) ?? {
      productId: spec.productId,
      productName: spec.productName,
      codes: [],
      fields: [],
      unblocks: [],
    };
    if (!group.codes.includes(spec.code)) group.codes.push(spec.code);
    for (const field of spec.fields) {
      if (!group.fields.some(existing => existing.field === field.field)) group.fields.push(field);
    }
    if (!group.unblocks.includes(spec.unblocks)) group.unblocks.push(spec.unblocks);
    byProduct.set(spec.productId, group);
  }

  return [...byProduct.values()];
}

// ---------------------------------------------------------------------------
// Money input as text ⇄ piastres
// ---------------------------------------------------------------------------

/**
 * Parse what a shop owner types into piastres.
 *
 * Accepts what people actually type: "8", "8.5", "8.50", "٨.٥٠" (Arabic-Indic
 * digits), with spaces, a comma decimal separator, or a currency suffix. Rejects
 * anything that would silently become a different number — a typo must not save a
 * price that blocks the plan in a new way.
 */
export function parseMoneyInputToCents(input: string): { cents: number } | { error: string } {
  const normalised = normaliseDigits(String(input ?? ''))
    .replace(/[\s\u00a0]/g, '')
    .replace(/[جج]?\.م\.?$/u, '') // "8.00 ج.م"
    .replace(/جنيه|ج\.م|egp|LE/gi, '')
    // U+066B is the Arabic decimal separator — an Arabic keyboard emits it for
    // the "." key, so without this a fraction could never be typed at all.
    // U+066C is the Arabic thousands separator and is dropped.
    .replace(/\u066c/g, '')
    .replace(/[,\u066b]/g, '.');

  if (normalised === '') return { error: 'أدخل رقماً.' };
  if (!/^\d*\.?\d*$/.test(normalised)) return { error: 'أرقام فقط — بدون حروف أو رموز.' };
  if (normalised === '.' || normalised.startsWith('.')) {
    return { error: 'اكتب الصفر قبل العلامة العشرية، مثل 0.50.' };
  }
  if (!/\d/.test(normalised)) return { error: 'أدخل رقماً.' };

  const [whole, fraction = ''] = normalised.split('.');
  if (fraction.length > 2) return { error: 'خانتان عشريتان على الأكثر (قروش).' };

  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  if (!Number.isFinite(cents)) return { error: 'الرقم كبير جداً.' };

  // A price of literally zero is what caused the warning; saving it again is a no-op.
  if (cents === 0) return { error: 'السعر لازم يكون أكبر من صفر — الصفر هو سبب التحذير.' };

  // 10,000 EGP per unit is beyond any retail unit; almost certainly a typo.
  if (cents > 1_000_000) return { error: 'الرقم يبدو خطأً — أقصى قيمة مقبولة 10,000 ج.م للوحدة.' };

  return { cents };
}

/** Render piastres as the editable text "8.00". */
export function centsToMoneyInput(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) return '';
  return (cents / 100).toFixed(2);
}

/** Arabic-Indic and Persian-Indic digits → ASCII, so one parser handles both. */
function normaliseDigits(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - 0x06f0));
}

/** True when the warning's guide entry says a human can act on it. */
export function isUserFixable(warning: Pick<WarningExplanation, 'code'>): boolean {
  return WARNING_GUIDE[warning.code]?.kind === 'data';
}
