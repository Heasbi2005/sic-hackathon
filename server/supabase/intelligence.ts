/**
 * HTTP surface for the deterministic Inventory Intelligence engine.
 *
 * Security:
 *  - every read/write goes through the caller's Supabase client (RLS),
 *  - plan records are stored inside the tenant's own app_records partition,
 *  - only owner/admin can execute an accepted action through the existing
 *    inventory workflows,
 *  - the LLM/agent surface is not given write access here.
 */

import crypto from 'node:crypto';
import { createInventoryRepository } from '../inventoryRepository';
import type { DatabaseSchema } from '../inventoryRepository';
import type { AuthedCtx } from './auth';
import { canManage, canWrite, json } from './auth';
import {
  OPERATIONS,
  PLANS,
  commitStore,
  diffStore,
  fingerprintOf,
  getRecord,
  listRecords,
  loadStore,
  putRecord,
  VersionConflictError,
} from './store';
import {
  ALGORITHM_VERSION,
  RULESET_VERSION,
  buildDailyBrief,
  checkActionFreshness,
  decideAction,
  generatePlan,
  markPlanSuperseded,
  sealPlan,
  runScenario,
  setActionStatus,
  carryForwardDecisions,
  type CarryForwardResult,
  SYSTEM_CONFIG,
  type PlanBuildInput,
  type ScenarioRequest,
} from '../../src/intelligence';
import type { InventoryPlan } from '../../src/intelligence/types';
import { toPlanInput } from '../../src/intelligence/service';

const PLAN_PREFIX = '/api/intelligence';
const MAX_SCENARIO_ITEMS = 100;

function planDate(timezone = 'Africa/Cairo'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Shared with the agent's intelligence tools so both paths agree exactly. */
function buildInput(
  data: DatabaseSchema,
  tenantId: string,
  actor: string,
  planId: string,
  analysisDate: string,
): PlanBuildInput {
  return toPlanInput(data, { tenantId, createdBy: actor, planId, analysisDate });
}

/**
 * Earlier plans for this tenant, newest first. Review decisions live inside plan
 * records, so a newly generated plan needs this history to avoid re-asking work
 * that was already accepted, rejected or executed.
 */
async function recentPlans(ctx: AuthedCtx, limit = 30): Promise<InventoryPlan[]> {
  const records = (await listRecords(ctx.db, ctx.tenant.id, PLANS)) as InventoryPlan[];
  return records
    .filter(record => record && record.tenantId === ctx.tenant.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
}

/**
 * Stamps the carry-forward outcome onto the plan itself. The API response also
 * returns it, but the response is gone after a reload — and the whole point is
 * that a dropped decision must never disappear without a trace.
 */
function withReviewCarry(carried: CarryForwardResult): InventoryPlan {
  const plan = carried.plan;
  if (carried.carried.length === 0 && carried.notCarried.length === 0) return plan;
  return { ...plan, reviewCarry: { carried: carried.carried, notCarried: carried.notCarried } };
}

async function loadPlan(ctx: AuthedCtx, planId: string): Promise<InventoryPlan | null> {
  const record = await getRecord(ctx.db, ctx.tenant.id, PLANS, planId);
  if (!record || record.tenantId !== ctx.tenant.id) return null;
  return record as InventoryPlan;
}

function summaryOf(plan: InventoryPlan) {
  return {
    id: plan.id,
    createdAt: plan.createdAt,
    analysisDate: plan.analysisDate,
    snapshotHash: plan.snapshotHash,
    planHash: plan.planHash,
    // The audit identities are stored on the plan record; expose them in the
    // summary too, otherwise a client can see a planHash but has no way to check
    // that a recomputation reproduces the same DECISION content.
    decisionHash: plan.decisionHash,
    artifactHash: plan.artifactHash,
    status: plan.status,
    summary: plan.summary,
  };
}

function actorOf(ctx: AuthedCtx): string {
  return String(ctx.appUser.fullName || ctx.user.email || 'user');
}

function planActionPath(path: string) {
  const match = path.match(/^\/api\/intelligence\/plans\/([^/]+)\/actions\/([^/]+)\/(decision|execute)$/);
  return match ? { planId: decodeURIComponent(match[1]), actionId: decodeURIComponent(match[2]), operation: match[3] } : null;
}

function sanitizeScenario(raw: any): ScenarioRequest {
  const numberList = (value: any, key: 'productId' | 'pct' | 'units') =>
    Array.isArray(value)
      ? value
          .filter((entry: any) => entry && typeof entry.productId === 'string' && typeof entry[key] === 'number' && Number.isFinite(entry[key]))
          .slice(0, MAX_SCENARIO_ITEMS)
          .map((entry: any) => ({ productId: entry.productId.slice(0, 100), [key]: entry[key] }))
      : [];
  return {
    base: typeof raw?.base === 'string' ? raw.base.slice(0, 100) : 'latest',
    priceChangePct: numberList(raw?.priceChangePct, 'pct').map((entry: any) => ({ productId: entry.productId, pct: entry.pct })),
    additionalOrderUnits: numberList(raw?.additionalOrderUnits, 'units').map((entry: any) => ({
      productId: entry.productId,
      units: Math.max(0, Math.floor(entry.units)),
    })),
    stopReplenishmentFor: Array.isArray(raw?.stopReplenishmentFor)
      ? raw.stopReplenishmentFor.filter((value: any) => typeof value === 'string').slice(0, MAX_SCENARIO_ITEMS)
      : [],
  };
}

export async function handleIntelligence(
  ctx: AuthedCtx,
  body: any,
): Promise<Response | null> {
  const { path, method } = ctx;
  if (!path.startsWith(PLAN_PREFIX)) return null;
  const sub = path.slice(PLAN_PREFIX.length).replace(/^\/+/, '');
  const segments = sub.split('/').map(segment => decodeURIComponent(segment));

  if (method === 'GET' && segments[0] === 'config') {
    return json({
      success: true,
      rulesetVersion: RULESET_VERSION,
      algorithmVersion: ALGORITHM_VERSION,
      configurationVersion: SYSTEM_CONFIG.configVersion,
      config: SYSTEM_CONFIG,
    });
  }

  if (method === 'GET' && segments[0] === 'daily-brief') {
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const timezone = String((loaded.data as any)?.appSettings?.timezone || 'Africa/Cairo');
    const analysisDate = planDate(timezone);
    const generatedAt = new Date().toISOString();
    const stored = await recentPlans(ctx, 1);
    const latestPlan = stored[0] ?? null;
    const plan =
      latestPlan ??
      generatePlan(
        buildInput(loaded.data, ctx.tenant.id, actorOf(ctx), 'live-daily-brief', analysisDate),
      );
    const brief = buildDailyBrief({
      plan,
      planSource: latestPlan ? 'stored' : 'live_preview',
      data: loaded.data,
      analysisDate,
      timezone,
      generatedAt,
    });
    return json({ success: true, brief });
  }

  if (segments[0] === 'plans' && !segments[1] && method === 'GET') {
    const records = await listRecords(ctx.db, ctx.tenant.id, PLANS);
    const plans = records
      .filter((record: any) => record && record.tenantId === ctx.tenant.id)
      .map((record: any) => summaryOf(record as InventoryPlan))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
    return json({ success: true, plans });
  }

  if (segments[0] === 'plans' && !segments[1] && method === 'POST') {
    if (!canWrite(ctx.role)) return json({ success: false, error: 'غير مصرح بإنشاء خطة.' }, 403);
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const fresh = generatePlan(
      buildInput(loaded.data, ctx.tenant.id, actorOf(ctx), crypto.randomUUID(), planDate()),
    );
    // A regenerated action is the SAME recommendation, so an earlier accept /
    // reject / execute must travel with it. Re-asking settled work read as
    // "the plan forgot what I did".
    const carried = carryForwardDecisions(fresh, await recentPlans(ctx));
    // sealPlan attaches the auditable SHA-256 identities before persistence, so
    // the carried statuses are part of the sealed artifact.
    const plan = await sealPlan(withReviewCarry(carried));
    await putRecord(ctx.db, ctx.tenant.id, PLANS, plan.id, plan);
    return json({ success: true, plan, carriedDecisions: carried.carried, notCarriedDecisions: carried.notCarried }, 201);
  }

  if (segments[0] === 'plans' && segments[1] && !segments[2] && method === 'GET') {
    const plan = await loadPlan(ctx, segments[1]);
    return plan ? json({ success: true, plan }) : json({ success: false, error: 'الخطة غير موجودة.' }, 404);
  }

  if (segments[0] === 'plans' && segments[1] && segments[2] === 'recalculate' && method === 'POST') {
    if (!canWrite(ctx.role)) return json({ success: false, error: 'غير مصرح بإعادة الحساب.' }, 403);
    const previous = await loadPlan(ctx, segments[1]);
    if (!previous) return json({ success: false, error: 'الخطة غير موجودة.' }, 404);
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const fresh = generatePlan(
      buildInput(loaded.data, ctx.tenant.id, actorOf(ctx), crypto.randomUUID(), planDate()),
    );
    const carried = carryForwardDecisions(fresh, await recentPlans(ctx));
    const plan = await sealPlan(withReviewCarry(carried));
    plan.supersedesPlanId = previous.id;
    const superseded = markPlanSuperseded(previous, plan.id);
    await putRecord(ctx.db, ctx.tenant.id, PLANS, superseded.id, superseded);
    await putRecord(ctx.db, ctx.tenant.id, PLANS, plan.id, plan);
    return json({ success: true, plan, supersededPlanId: previous.id, carriedDecisions: carried.carried, notCarriedDecisions: carried.notCarried });
  }

  const actionPath = planActionPath(path);
  if (actionPath && method === 'POST') {
    if (!canWrite(ctx.role)) return json({ success: false, error: 'غير مصرح بمراجعة الخطة.' }, 403);
    const plan = await loadPlan(ctx, actionPath.planId);
    if (!plan) return json({ success: false, error: 'الخطة غير موجودة.' }, 404);
    if (plan.status === 'superseded') {
      return json({ success: false, error: 'هذه الخطة مستبدلة ولا تقبل قرارات أو تنفيذاً. استخدم أحدث خطة.' }, 409);
    }
    const action = plan.actions.find(item => item.id === actionPath.actionId);
    if (!action) return json({ success: false, error: 'الإجراء غير موجود في هذه الخطة.' }, 404);

    const loaded = await loadStore(ctx.db, ctx.tenant);

    if (actionPath.operation === 'decision') {
      const decision = body?.decision === 'reject' ? 'reject' : body?.decision === 'accept' ? 'accept' : null;
      if (!decision) return json({ success: false, error: 'القرار يجب أن يكون accept أو reject.' }, 400);
      if (decision === 'accept') {
        const freshness = checkActionFreshness(action, loaded.data);
        if (!freshness.fresh) {
          const stale = setActionStatus(plan, action.id, 'stale', { staleReason: freshness.reason });
          await putRecord(ctx.db, ctx.tenant.id, PLANS, stale.id, stale);
          return json({ success: false, code: 'stale_action', error: freshness.reason, plan: stale }, 409);
        }
      }
      const result = decideAction(plan, action.id, decision, actorOf(ctx), typeof body?.note === 'string' ? body.note : undefined);
      if (!result.action) return json({ success: false, error: 'لا يمكن تغيير حالة هذا الإجراء.' }, 409);
      await putRecord(ctx.db, ctx.tenant.id, PLANS, result.plan.id, result.plan);
      return json({ success: true, plan: result.plan, action: result.action });
    }

    // ---- execution ---------------------------------------------------------
    if (!canManage(ctx.role)) {
      return json({ success: false, error: 'تنفيذ الإجراءات متاح للمالك والمدير فقط.' }, 403);
    }
    if (!['accepted', 'approved'].includes(action.status)) {
      return json({ success: false, error: 'يجب قبول الإجراء أولاً قبل تنفيذه.' }, 409);
    }
    const freshness = checkActionFreshness(action, loaded.data);
    if (!freshness.fresh) {
      const stale = setActionStatus(plan, action.id, 'stale', { staleReason: freshness.reason });
      await putRecord(ctx.db, ctx.tenant.id, PLANS, stale.id, stale);
      return json({ success: false, code: 'stale_action', error: freshness.reason, plan: stale }, 409);
    }
    if (!action.executionSupported) {
      return json({ success: false, error: action.executionNote }, 409);
    }

    const operationKey = ctx.request.headers.get('Idempotency-Key');
    if (!operationKey) return json({ success: false, error: 'معرف العملية مطلوب.' }, 400);
    const fingerprint = fingerprintOf(`${ctx.user.id}:execute:${plan.id}:${action.id}`);

    let execution: any;
    let executionError: string | null = null;
    let planResponse = plan;

    if (action.actionType === 'hold_review') {
      execution = { success: true, message: 'تم اعتماد المراجعة دون تغيير المخزون.' };
    } else if (action.actionType === 'price_reduction') {
      const payload = action.executionPayload as { productId?: string; salePrice?: number } | undefined;
      if (!payload?.productId || typeof payload.salePrice !== 'number') {
        return json({ success: false, error: 'بيانات تنفيذ السعر غير مكتملة.' }, 409);
      }
      const result = await executeMutation(ctx, operationKey, fingerprint, repo =>
        repo.updateProduct(payload.productId!, { salePrice: payload.salePrice }),
      );
      execution = result;
      if (!result.success) executionError = String(result.error || 'فشل تنفيذ تعديل السعر.');
    } else if (action.actionType === 'supplier_return') {
      if (!plan.config.supplierReturns.enabled) {
        return json({ success: false, error: 'مرتجعات الموردين غير مفعّلة في إعدادات القواعد.' }, 409);
      }
      const payload = action.executionPayload as Record<string, any> | undefined;
      if (!payload?.productId || !Number.isSafeInteger(payload.quantity) || payload.quantity <= 0) {
        return json({ success: false, error: 'بيانات تنفيذ المرتجع غير مكتملة.' }, 409);
      }
      const result = await executeMutation(ctx, operationKey, fingerprint, repo =>
        repo.recordSupplierReturn({
          ...payload,
          performedBy: actorOf(ctx),
          operationId: operationKey,
        } as any),
      );
      execution = result;
      if (!result.success) executionError = String(result.error || 'فشل تنفيذ مرتجع المورد.');
    } else {
      return json({ success: false, error: 'نوع الإجراء غير مدعوم للتنفيذ الآلي.' }, 409);
    }

    const executedAt = new Date().toISOString();
    planResponse = setActionStatus(plan, action.id, executionError ? 'failed' : 'executed', {
      executedAt,
      executedBy: actorOf(ctx),
      executionResult: executionError || 'executed',
    });
    await putRecord(ctx.db, ctx.tenant.id, PLANS, planResponse.id, planResponse);
    if (executionError) {
      return json({ success: false, error: executionError, plan: planResponse, action: planResponse.actions.find(a => a.id === action.id) }, 400);
    }
    return json({ success: true, plan: planResponse, action: planResponse.actions.find(a => a.id === action.id), result: execution });
  }

  if (segments[0] === 'scenarios' && method === 'POST') {
    const request = sanitizeScenario(body);
    if (!canWrite(ctx.role)) return json({ success: false, error: 'غير مصرح بتشغيل سيناريو.' }, 403);
    const loaded = await loadStore(ctx.db, ctx.tenant);
    let basePlan: InventoryPlan | null = null;
    if (request.base && request.base !== 'latest') {
      basePlan = await loadPlan(ctx, request.base);
      if (!basePlan) return json({ success: false, error: 'الخطة الأساسية غير موجودة.' }, 404);
    } else {
      const records = (await listRecords(ctx.db, ctx.tenant.id, PLANS)) as InventoryPlan[];
      basePlan = records
        .filter(record => record && record.tenantId === ctx.tenant.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null;
    }
    const analysisDate = basePlan?.analysisDate || planDate();
    const build = buildInput(loaded.data, ctx.tenant.id, actorOf(ctx), crypto.randomUUID(), analysisDate);
    const result = runScenario(request, build, basePlan, crypto.randomUUID());
    return json({ success: true, ...result });
  }

  return json({ success: false, error: 'المسار غير موجود.' }, 404);
}

/**
 * Runs an action through the same repository + store commit path used by the
 * rest of the inventory API. The action is never executed twice for one
 * Idempotency-Key (runMutation returns the prior result).
 */
async function executeMutation(
  ctx: AuthedCtx,
  operationKey: string,
  fingerprint: string,
  mutate: (repo: ReturnType<typeof createInventoryRepository>) => any,
): Promise<any> {
  const existing = await getRecord(ctx.db, ctx.tenant.id, OPERATIONS, operationKey);
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      return { success: false, error: 'معرف العملية مستخدم لطلب مختلف.' };
    }
    return existing.result;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const repo = createInventoryRepository(loaded.data);
    let result: any;
    try {
      result = mutate(repo);
    } catch (error: any) {
      return { success: false, error: error?.message || 'فشل التنفيذ.' };
    }
    if (!result?.success) return result || { success: false, error: 'فشل التنفيذ.' };
    const before = repo.getFullData().auditLogs?.length || 0;
    if (before === (loaded.data.auditLogs?.length || 0)) {
      repo.recordAuditLog('intelligence_execute', 'InventoryPlan', String(result.product?.id || ''), actorOf(ctx), 'تنفيذ إجراء من خطة المخزون الذكية');
    }
    const next = repo.getFullData();
    const { upserts, deletes } = diffStore(loaded, next);
    upserts.push({
      collection: OPERATIONS,
      record_id: operationKey,
      data: { fingerprint, result, createdAt: new Date().toISOString() },
      sort_key: Date.now(),
    });
    try {
      await commitStore(ctx.db, ctx.tenant.id, loaded.version, upserts, deletes);
      return result;
    } catch (error) {
      if (error instanceof VersionConflictError && attempt < 3) continue;
      if (error instanceof VersionConflictError) {
        return { success: false, error: 'تم تعديل البيانات من مستخدم آخر. أعد المحاولة.' };
      }
      throw error;
    }
  }
  return { success: false, error: 'تعذر حفظ العملية.' };
}
