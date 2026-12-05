import { Locale } from '../i18n/dictionary';

/**
 * Plan keys matching `public.tenants.plan` CHECK constraint:
 *   ('starter', 'professional', 'business')
 * plus `enterprise` (contact-only CTA, not written to `tenants.plan` on signup).
 */
export type PlanKey = 'starter' | 'professional' | 'business' | 'enterprise';

export interface PlanDefinition {
  key: PlanKey;
  displayName: { ar: string; en: string };
  tagline: { ar: string; en: string };
  monthlyPrice: number | null;
  yearlyDiscountPercent: number;
  currency: 'EGP';
  limits: {
    users: number | null;
    locations: number | null;
    invoicesPerMonth: number | null;
    aiActionsPerMonth: number | null;
  };
  featured: boolean;
  cta: 'signup' | 'contact';
  isPlaceholder: boolean;
}

export const PLANS: PlanDefinition[] = [
  {
    key: 'starter',
    displayName: { ar: 'البداية', en: 'Starter' },
    tagline: {
      ar: 'للمتاجر الناشئة وتنظيم المخزون الأساسي.',
      en: 'For new stores organizing their core operations.',
    },
    monthlyPrice: 299,
    yearlyDiscountPercent: 20,
    currency: 'EGP',
    limits: {
      users: 2,
      locations: 1,
      invoicesPerMonth: 300,
      aiActionsPerMonth: 100,
    },
    featured: false,
    cta: 'signup',
    isPlaceholder: true,
  },
  {
    key: 'professional',
    displayName: { ar: 'النمو', en: 'Growth' },
    tagline: {
      ar: 'للمخازن النشطة وتتبع الصلاحية والمرتجعات.',
      en: 'For active warehouses managing batches and returns.',
    },
    monthlyPrice: 699,
    yearlyDiscountPercent: 20,
    currency: 'EGP',
    limits: {
      users: 5,
      locations: 3,
      invoicesPerMonth: 1500,
      aiActionsPerMonth: 500,
    },
    featured: false,
    cta: 'signup',
    isPlaceholder: true,
  },
  {
    key: 'business',
    displayName: { ar: 'الأعمال', en: 'Business' },
    tagline: {
      ar: 'لشركات التوزيع والفرق متعددة الأدوار.',
      en: 'For distribution teams and multi-role operations.',
    },
    monthlyPrice: 1299,
    yearlyDiscountPercent: 20,
    currency: 'EGP',
    limits: {
      users: 15,
      locations: 10,
      invoicesPerMonth: 10000,
      aiActionsPerMonth: 2500,
    },
    featured: true,
    cta: 'signup',
    isPlaceholder: true,
  },
  {
    key: 'enterprise',
    displayName: { ar: 'المؤسسات', en: 'Enterprise' },
    tagline: {
      ar: 'سعات مخصصة وحلول تناسب احتياجات شركات التوزيع الكبرى.',
      en: 'Custom capacity and solutions for large distribution operations.',
    },
    monthlyPrice: null,
    yearlyDiscountPercent: 20,
    currency: 'EGP',
    limits: {
      users: null,
      locations: null,
      invoicesPerMonth: null,
      aiActionsPerMonth: null,
    },
    featured: false,
    cta: 'contact',
    isPlaceholder: true,
  },
];

export function getPlanByKey(key: string | undefined | null): PlanDefinition | undefined {
  if (!key) return undefined;
  return PLANS.find(p => p.key === key);
}

export function getEffectiveMonthlyPrice(plan: PlanDefinition, billing: 'monthly' | 'yearly'): number | null {
  if (plan.monthlyPrice === null) return null;
  if (billing === 'monthly') return plan.monthlyPrice;
  return Math.round(plan.monthlyPrice * (1 - plan.yearlyDiscountPercent / 100));
}

export function formatPlanMoney(amount: number, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US-u-nu-latn', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
    numberingSystem: 'latn',
  }).format(amount);
}

export function formatPlanCount(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US-u-nu-latn', {
    numberingSystem: 'latn',
  }).format(value);
}
