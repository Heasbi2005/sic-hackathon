import { getPlanByKey, type PlanKey } from '../../src/config/plans';
import { toDayKey } from '../analytics/dateRange';

export function isPlanEnforcementEnabled(env: Record<string, string | undefined> | undefined): boolean {
  return String(env?.PLAN_ENFORCEMENT_ENABLED || '').trim().toLowerCase() === 'true';
}

export interface InvoiceLike {
  date?: string;
  status?: string;
}

export function monthKey(now: Date, timeZone: string): string {
  return toDayKey(now, timeZone).slice(0, 7);
}

export function countInvoicesInMonth(
  data: { purchaseInvoices?: InvoiceLike[]; stockOutInvoices?: InvoiceLike[] },
  month: string,
  timeZone: string,
): number {
  const inMonth = (row: InvoiceLike) => {
    if (row.status === 'cancelled' || row.status === 'void') return false;
    const key = toDayKey(row.date, timeZone);
    return key.slice(0, 7) === month;
  };
  return (data.purchaseInvoices || []).filter(inMonth).length + (data.stockOutInvoices || []).filter(inMonth).length;
}

export interface LimitDecision {
  allowed: boolean;
  code?: 'plan_limit_reached';
  resource: 'users' | 'invoices';
  used: number;
  limit: number | null;
  plan: PlanKey;
}

export function decideLimit(
  planKey: string | null | undefined,
  resource: 'users' | 'invoices',
  used: number,
): LimitDecision {
  const plan = getPlanByKey(planKey) ?? getPlanByKey('starter')!;
  const limit = resource === 'users' ? plan.limits.users : plan.limits.invoicesPerMonth;
  const allowed = limit === null || used < limit;
  return {
    allowed,
    code: allowed ? undefined : 'plan_limit_reached',
    resource,
    used,
    limit,
    plan: plan.key,
  };
}

export function planLimitMessage(locale: 'ar' | 'en', resource: 'users' | 'invoices'): string {
  if (locale === 'en') {
    return resource === 'users'
      ? 'This workspace has reached its user limit. New invitations are paused until the plan changes.'
      : 'This workspace has reached its monthly invoice limit. Creating another invoice is paused until next month or a plan change.';
  }
  return resource === 'users'
    ? 'وصل هذا المتجر إلى حد المستخدمين في الخطة الحالية. لا يمكن إرسال دعوات جديدة قبل تغيير الخطة.'
    : 'وصل هذا المتجر إلى حد الفواتير الشهري في الخطة الحالية. إنشاء فاتورة جديدة متوقف حتى الشهر القادم أو تغيير الخطة.';
}

/**
 * Per-isolate lock. Safe for one Node process and for tests.
 * Serverless isolates do not share this map; the database lock in the
 * unapplied migration plan is the cross-instance guarantee.
 */
const tails = new Map<string, Promise<void>>();

export async function withTenantLock<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(tenantId) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const tail = prev.then(() => gate);
  tails.set(tenantId, tail);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(tenantId) === tail) tails.delete(tenantId);
  }
}
