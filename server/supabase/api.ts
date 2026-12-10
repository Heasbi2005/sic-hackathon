/**
 * The whole /api for the Supabase version of the platform.
 *
 * Web-standard handler: (Request) => Response. Used by
 *   - server/vercel-handler.ts  (production on Vercel)
 *   - server/dev.ts             (local development)
 *
 * Security model:
 *   - Login is Supabase Auth (email + password). The access/refresh tokens are
 *     kept in HttpOnly cookies, never readable by page JavaScript.
 *   - Every database call uses the signed-in user's own JWT, so Row Level
 *     Security in Postgres decides what the user may read/write.
 *   - The secret key is only used to mark AI pending actions as executed,
 *     always filtered by the tenant the user belongs to.
 */
import { createInventoryRepository, emptyDatabase } from '../inventoryRepository';
import type { DatabaseSchema } from '../inventoryRepository';
import {
  COLLECTIONS, FILES, OPERATIONS, PLANS, VersionConflictError, commitStore, diffStore, fingerprintOf,
  getRecord, listRecords, loadStore, putRecord,
} from './store';
import {
  type ApiEnv, type AuthedCtx, type Ctx,
  authErrorResponse, authenticate, backendClient, canManage, canWrite, handleAuth, json, readBody, toAppRole,
} from './auth';
// AI agent surface (Stage-3 port). Static import on purpose: the Vercel build
// esbuilds server/vercel-handler.ts into ONE file, so dynamic chunks would not
// ship. routes.ts imports nothing from server/ — no cycle.
import { handleAgentRoute } from '../../src/api/agent/routes';
import { configureAgentBackend } from '../../src/api/agent/db';
import { handlePublicAssistant } from '../../src/api/agent/publicAssistant';
import { computeDashboardAnalytics } from '../analytics/dashboard';
import {
  countInvoicesInMonth,
  decideLimit,
  isPlanEnforcementEnabled,
  monthKey,
  planLimitMessage,
} from '../entitlements/entitlements';
import { acceptInvitation, handleSaaS } from '../team/http';
import { handleIntelligence } from './intelligence';
import { handleIntake } from '../intake/http';
import { handleRecipes } from '../recipes/http';

export type { ApiEnv };

const BUCKET = 'documents';

// ---------------------------------------------------------------------------
// Inventory engine bridge (load -> run -> save diff, with retry on conflict)
// ---------------------------------------------------------------------------

type Mutation = (repo: ReturnType<typeof createInventoryRepository>, data: DatabaseSchema) => any | Response | Promise<any | Response>;

async function runMutation(ctx: AuthedCtx, operationKey: string, fingerprint: string, mutate: Mutation): Promise<Response> {
  const existing = await getRecord(ctx.db, ctx.tenant.id, OPERATIONS, operationKey);
  if (existing) return existing.fingerprint === fingerprint ? json(existing.result) : json({ error: 'معرف العملية مستخدم لطلب مختلف.' }, 409);

  for (let attempt = 0; attempt < 4; attempt++) {
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const repo = createInventoryRepository(loaded.data);
    const before = (loaded.data.auditLogs || []).length;
    const result = await mutate(repo, loaded.data);
    if (result instanceof Response) return result;
    if (!result) return json({ error: 'المسار غير موجود.' }, 404);
    if (!result.success) return json(result, 400);
    const actor = String(ctx.appUser.fullName || ctx.user.email);
    if ((repo.getFullData().auditLogs?.length || 0) === before) {
      repo.recordAuditLog(`${ctx.method}_${ctx.path.replace('/api/inventory/', '').split('/')[0]}`, 'Inventory', String(result.product?.id || result.supplier?.id || ''), actor, 'تم حفظ العملية');
    }
    const next = repo.getFullData();
    const { upserts, deletes } = diffStore(loaded, next);
    upserts.push({ collection: OPERATIONS, record_id: operationKey, data: { fingerprint, result, createdAt: new Date().toISOString() }, sort_key: Date.now() });
    try {
      await commitStore(ctx.db, ctx.tenant.id, loaded.version, upserts, deletes);
      return json(result);
    } catch (error) {
      if (error instanceof VersionConflictError && attempt < 3) continue;
      if (error instanceof VersionConflictError) return json({ error: 'تم تعديل البيانات من مستخدم آخر في نفس اللحظة. أعد المحاولة.' }, 409);
      throw error;
    }
  }
  return json({ error: 'تعذر حفظ العملية. أعد المحاولة.' }, 409);
}

const NUMERIC_FIELDS = ['quantity', 'newQuantity', 'costPrice', 'salePrice', 'catalogSalePrice', 'wholesalePrice', 'unitCost', 'minStockLimit', 'piecesPerCarton', 'damagedQuantity', 'cartons', 'loosePieces', 'pieces', 'originalUnitPrice', 'discountValue', 'discountPercentage', 'invoiceDiscountValue', 'additionalCharges', 'initialPaidAmount', 'countedQuantity', 'paidAmount', 'amountPaid', 'amount'];
const validPayload = (value: any): boolean => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const field of NUMERIC_FIELDS) if (value[field] !== undefined && (typeof value[field] !== 'number' || !Number.isFinite(value[field]) || value[field] < 0)) return false;
  if (value.items !== undefined && (!Array.isArray(value.items) || value.items.length > 200 || !value.items.every(validPayload))) return false;
  return true;
};

async function handleInventory(ctx: AuthedCtx, body: any): Promise<Response> {
  const { url, method } = ctx;
  const sub = ctx.path.replace('/api/inventory/', '');
  const [resource, id, action] = sub.split('/').map(decodeURIComponent);
  const actor = String(ctx.appUser.fullName || ctx.user.email);

  if (method === 'GET') {
    const { data } = await loadStore(ctx.db, ctx.tenant);
    const repo = createInventoryRepository(data);
    if (resource === 'data') return json(repo.getFullData());
    if (resource === 'analytics') return json(repo.getAnalytics(Object.fromEntries(url.searchParams) as any));
    if (resource === 'financial-summary') return json({ summary: repo.getAccountingSummary(), entries: repo.getFullData().financialEntries || [] });
    if (resource === 'audit-logs') return json({ logs: repo.getAuditLogs() });
    if (resource === 'reconciliation') return json(repo.getReconciliationReport());
    if (resource === 'barcode') { const product = repo.getProductByBarcode(id); return json({ found: !!product, product }, product ? 200 : 404); }
    if (resource === 'returns' && id === 'eligible-invoices') {
      const direction = url.searchParams.get('direction') === 'supplier' ? 'supplier' : 'customer';
      const q = url.searchParams.get('q') || undefined;
      return json({ success: true, invoices: direction === 'customer' ? repo.getEligibleCustomerReturnInvoices(q) : repo.getEligibleSupplierReturnInvoices(q) });
    }
    if (resource === 'returns' && id === 'check-eligibility') {
      const direction = url.searchParams.get('direction') === 'supplier' ? 'supplier' : 'customer';
      const invoiceId = url.searchParams.get('invoiceId') || url.searchParams.get('invoiceNumber') || url.searchParams.get('id') || '';
      return json(repo.checkInvoiceReturnEligibility(invoiceId, direction));
    }
    if (resource === 'stock-out-invoices' && url.searchParams.get('returnable') === 'true') return json({ invoices: repo.getEligibleCustomerReturnInvoices(url.searchParams.get('q') || undefined) });
    if ((resource === 'invoices' || resource === 'purchase-invoices') && url.searchParams.get('returnable') === 'true') return json({ invoices: repo.getEligibleSupplierReturnInvoices(url.searchParams.get('q') || undefined) });
    if (resource === 'products' && !id) {
      const q = url.searchParams.get('q');
      const companyId = url.searchParams.get('companyId') || undefined;
      const limit = url.searchParams.get('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined;
      if (q !== null || companyId !== undefined) return json({ success: true, products: repo.searchProducts(q || '', { companyId, limit }) });
    }
    const mapping: Record<string, [string, string]> = { products: ['products', 'product'], suppliers: ['suppliers', 'supplier'], companies: ['companies', 'company'], delegates: ['delegates', 'delegate'], invoices: ['purchaseInvoices', 'invoice'], 'purchase-invoices': ['purchaseInvoices', 'invoice'], 'stock-out-invoices': ['stockOutInvoices', 'invoice'], 'payment-vouchers': ['paymentVouchers', 'voucher'], audits: ['inventoryAudits', 'audit'], returns: ['returns', 'return'], movements: ['movements', 'movement'], expenses: ['expenses', 'expense'], 'expense-categories': ['expenseCategories', 'category'] };
    const entry = mapping[resource];
    if (entry) {
      const rows = (repo.getFullData() as any)[entry[0]] || [];
      const row = id ? rows.find((r: any) => r.id === id) : null;
      const listKey = resource === 'purchase-invoices' || resource === 'stock-out-invoices' ? 'invoices' : resource === 'payment-vouchers' ? 'vouchers' : resource === 'expense-categories' ? 'categories' : resource;
      return id ? json({ [entry[1]]: row }, row ? 200 : 404) : json({ [listKey]: rows });
    }
    return json({ error: 'المسار غير موجود.' }, 404);
  }

  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
  if (method === 'DELETE' && !canManage(ctx.role)) return json({ error: 'الحذف متاح للمالك والمدير فقط.' }, 403);
  const key = ctx.request.headers.get('Idempotency-Key');
  if (!key || key.length > 150) return json({ error: 'معرف العملية مطلوب.' }, 400);
  if (!validPayload(body)) return json({ error: 'الكميات والأسعار يجب أن تكون أرقاماً صحيحة وغير سالبة.' }, 400);
  if (resource === 'products' && method === 'PUT' && ((body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) || (body.code !== undefined && (typeof body.code !== 'string' || !body.code.trim())))) return json({ error: 'اسم الصنف وكوده مطلوبان.' }, 400);

  if (resource === 'settings' && method === 'PUT') {
    if (!canManage(ctx.role)) return json({ error: 'تعديل الإعدادات متاح للمالك والمدير فقط.' }, 403);
    if (body.expiryAlertDays !== undefined && (!Number.isSafeInteger(body.expiryAlertDays) || body.expiryAlertDays < 60 || body.expiryAlertDays > 3650)) return json({ error: 'مدة تنبيه الصلاحية يجب ألا تقل عن 60 يوماً' }, 400);
    const patch: Record<string, unknown> = {};
    if (body.expiryAlertDays !== undefined) patch.expiry_alert_days = body.expiryAlertDays;
    if (typeof body.storeName === 'string' && body.storeName.trim()) patch.name = body.storeName.trim().slice(0, 150);
    if (typeof body.currency === 'string' && body.currency.trim()) patch.currency = body.currency.trim().slice(0, 20);
    if (Object.keys(patch).length) {
      const { error } = await ctx.db.from('tenants').update(patch).eq('id', ctx.tenant.id);
      if (error) throw error;
    }
    const hasMetaChanges =
      body.openingBalance !== undefined ||
      body.productCategories !== undefined ||
      body.productUnits !== undefined ||
      body.appSettings !== undefined;
    if (hasMetaChanges) {
      const metaFingerprint = fingerprintOf(`${ctx.user.id}:${method}:${ctx.path}:${JSON.stringify(body)}`);
      return runMutation(ctx, key, metaFingerprint, repo =>
        repo.updateSettings({
          storeName: body.storeName,
          currency: body.currency,
          expiryAlertDays: body.expiryAlertDays,
          openingBalance: body.openingBalance,
          productCategories: body.productCategories,
          productUnits: body.productUnits,
          appSettings: body.appSettings,
          performedBy: actor,
        })
      );
    }
    return json({ success: true });
  }

  const fingerprint = fingerprintOf(`${ctx.user.id}:${method}:${ctx.path}:${JSON.stringify(body)}`);
  const params = { ...body, performedBy: actor, operationId: key };
  const creatingInvoice =
    method === 'POST' &&
    !id &&
    (resource === 'invoices' || resource === 'purchase-invoices' || resource === 'stock-out-invoices');
  return runMutation(ctx, key, fingerprint, async (repo, data) => {
    if (creatingInvoice && isPlanEnforcementEnabled(ctx.env)) {
      const { data: tenantRow } = await ctx.db.from('tenants').select('plan, timezone').eq('id', ctx.tenant.id).maybeSingle();
      const timeZone = String(tenantRow?.timezone || 'Africa/Cairo');
      const used = countInvoicesInMonth(data, monthKey(new Date(), timeZone), timeZone);
      const decision = decideLimit(tenantRow?.plan, 'invoices', used);
      if (!decision.allowed) {
        const locale = ctx.user.user_metadata?.locale === 'en' ? 'en' : 'ar';
        return json({ success: false, code: 'plan_limit_reached', resource: 'invoices', error: planLimitMessage(locale, 'invoices') }, 403);
      }
    }
    if (resource === 'legacy-payment' && method === 'PUT') return repo.repairLegacyPayment(id, action, body.paidAmount, body.paymentMethod, actor);
    if (resource === 'document-notes' && method === 'PUT') return repo.updateDocumentNotes(id, action as any, body.notes, actor);
    if (resource === 'financial-entries' && method === 'POST') return repo.recordFinancialEntry({ ...params, operationId: key });
    if (resource === 'products') {
      if (method === 'POST' && !id) return repo.createProduct(body, actor);
      if (method === 'PUT' && id) return repo.updateProduct(id, body, actor);
      if (method === 'DELETE' && id) return repo.deleteProduct(id, actor);
      if (method === 'POST' && action === 'barcodes') {
        const product = repo.getProductById(id);
        if (!product) return json({ error: 'الصنف غير موجود.' }, 404);
        const barcode = String(body.barcode || '').trim();
        if (!barcode) return json({ error: 'الباركود مطلوب.' }, 400);
        return repo.updateProduct(id, { additionalBarcodes: [...new Set([...(product.additionalBarcodes || []), barcode])] });
      }
    }
    if (resource === 'stock-in' && method === 'POST') return repo.stockIn(params);
    if (resource === 'stock-out' && method === 'POST') return repo.stockOut(params);
    if (resource === 'adjustment' && method === 'POST') return repo.stockAdjustment(body.productId, body.newQuantity, body.reason, actor);
    if (resource === 'returns') {
      if (method === 'DELETE') return repo.deleteReturn(id, actor);
      if (method === 'POST' && id === 'customer') return repo.recordCustomerReturn(params);
      if (method === 'POST' && id === 'supplier') return repo.recordSupplierReturn(params);
    }
    if (resource === 'suppliers') {
      if (method === 'POST') return repo.createSupplier(body);
      if (method === 'PUT') return repo.updateSupplier(id, body, actor);
      if (method === 'DELETE') return repo.deleteSupplier(id, actor);
    }
    if (resource === 'companies') {
      if (method === 'POST') return repo.createCompany(body, actor);
      if (method === 'PUT') return repo.updateCompany(id, body, actor);
      if (method === 'DELETE') return repo.deleteCompany(id, actor);
    }
    if (resource === 'delegates') {
      if (method === 'POST') return repo.createDelegate(body);
      if (method === 'PUT') return repo.updateDelegate(id, body);
      if (method === 'DELETE') return repo.deleteDelegate(id);
    }
    if (resource === 'invoices' || resource === 'purchase-invoices') {
      if (method === 'POST') return repo.createPurchaseInvoice(params);
      if (method === 'PUT') return repo.updatePurchaseInvoice(id, body, actor);
      if (method === 'DELETE') return repo.deletePurchaseInvoice(id, actor);
    }
    if (resource === 'stock-out-invoices') {
      if (method === 'POST') return repo.createStockOutInvoice(params);
      if (method === 'DELETE') return repo.deleteStockOutInvoice(id, actor);
    }
    if (resource === 'payment-vouchers') {
      if (method === 'POST' && !id) return repo.createPaymentVoucher(params);
      if (method === 'POST' && id && action === 'void') return repo.cancelPaymentVoucher(id, body.reason, actor);
    }
    if (resource === 'expenses') {
      if (method === 'POST' && !id) return repo.createExpense(params);
      if (method === 'DELETE' && id) return repo.deleteExpense(id, actor);
    }
    if (resource === 'expense-categories') {
      if (method === 'POST' && !id) return repo.createExpenseCategory({ ...body, performedBy: actor });
      if (method === 'PUT' && id) return repo.updateExpenseCategory(id, { ...body, performedBy: actor });
    }
    if (resource === 'audits') {
      if (method === 'POST' && action === 'confirm') return repo.confirmInventoryAudit(id, actor);
      if (method === 'POST' && !id) return repo.createInventoryAudit(params);
      if (method === 'DELETE') return repo.deleteInventoryAudit(id, actor);
    }
    if (resource === 'import' && method === 'POST') {
      if (data.products.length || data.movements.length || data.purchaseInvoices.length || data.stockOutInvoices.length) return json({ error: 'الاستيراد الأولي متاح فقط قبل تسجيل بيانات الإنتاج.' }, 409);
      return { success: repo.importBackup(body) };
    }
    return null;
  });
}

// ---------------------------------------------------------------------------
// AI pending actions (prepared by AI, executed only after a person approves)
// ---------------------------------------------------------------------------

const AI_ACTION_TYPES = ['record_sale', 'record_purchase', 'record_return', 'record_payment', 'record_expense', 'create_product', 'update_product', 'update_price', 'stock_adjustment', 'create_customer', 'create_supplier', 'other'];
const AI_SOURCES = ['manual', 'chat', 'voice', 'ocr', 'import'];

/** Runs an approved action through the same deterministic engine the screens use. */
function executeAiAction(repo: ReturnType<typeof createInventoryRepository>, type: string, payload: any, actor: string, operationId: string) {
  const params = { ...payload, performedBy: actor, operationId };
  switch (type) {
    case 'record_sale': return payload.items ? repo.createStockOutInvoice(params) : repo.stockOut(params);
    case 'record_purchase': return payload.items ? repo.createPurchaseInvoice(params) : repo.stockIn(params);
    case 'record_return': return payload.direction === 'supplier' ? repo.recordSupplierReturn(params) : repo.recordCustomerReturn(params);
    case 'record_payment': return repo.createPaymentVoucher(params);
    case 'record_expense': return repo.recordFinancialEntry(params);
    case 'create_product': return repo.createProduct(payload, actor);
    case 'update_product':
    case 'update_price': return repo.updateProduct(String(payload.productId || payload.id || ''), payload.changes || payload, actor);
    case 'stock_adjustment': return repo.stockAdjustment(payload.productId, payload.newQuantity, payload.reason || 'AI', actor);
    case 'create_supplier': return repo.createSupplier(payload);
    case 'create_customer': return repo.createCompany(payload, actor);
    default: return { success: false, error: 'نوع العملية غير مدعوم للتنفيذ التلقائي بعد.' };
  }
}

async function handlePendingActions(ctx: AuthedCtx, body: any): Promise<Response | null> {
  const { path, method } = ctx;
  if (path === '/api/ai/pending-actions' && method === 'GET') {
    const status = ctx.url.searchParams.get('status');
    let query = ctx.db.from('pending_actions').select('*').eq('tenant_id', ctx.tenant.id).order('created_at', { ascending: false }).limit(200);
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw error;
    return json({ success: true, actions: data || [] });
  }
  if (path === '/api/ai/pending-actions' && method === 'POST') {
    if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
    if (!AI_ACTION_TYPES.includes(body.action_type)) return json({ error: 'نوع العملية غير معروف.' }, 400);
    if (!body.summary || typeof body.payload !== 'object' || body.payload === null) return json({ error: 'الملخص وبيانات العملية مطلوبة.' }, 400);
    const { data, error } = await ctx.db.from('pending_actions').insert({
      tenant_id: ctx.tenant.id,
      action_type: body.action_type,
      source: AI_SOURCES.includes(body.source) ? body.source : 'chat',
      summary: String(body.summary).slice(0, 1000),
      payload: body.payload,
      raw_input: body.raw_input ? String(body.raw_input).slice(0, 20000) : null,
      ai_model: body.ai_model ? String(body.ai_model).slice(0, 100) : null,
      confidence: typeof body.confidence === 'number' ? body.confidence : null,
    }).select('*').single();
    if (error) throw error;
    return json({ success: true, action: data });
  }
  const match = path.match(/^\/api\/ai\/pending-actions\/([0-9a-f-]{36})\/(approve|reject)$/i);
  if (!match || method !== 'POST') return null;
  if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
  const [, actionId, decision] = match;
  const { data: action, error: readError } = await ctx.db.from('pending_actions').select('*').eq('tenant_id', ctx.tenant.id).eq('id', actionId).maybeSingle();
  if (readError) throw readError;
  if (!action) return json({ error: 'العملية غير موجودة.' }, 404);
  if (action.status !== 'pending') return json({ error: `تمت مراجعة هذه العملية بالفعل (${action.status}).` }, 409);
  const { error: reviewError } = await ctx.db.from('pending_actions')
    .update({ status: decision === 'approve' ? 'approved' : 'rejected', review_note: body.note ? String(body.note).slice(0, 1000) : null })
    .eq('tenant_id', ctx.tenant.id).eq('id', actionId);
  if (reviewError) return json({ error: reviewError.message }, 400);
  if (decision === 'reject') return json({ success: true, status: 'rejected' });

  const actor = String(ctx.appUser.fullName || ctx.user.email);
  const operationKey = `ai-${actionId}`;
  const response = await runMutation(ctx, operationKey, fingerprintOf(operationKey), repo => executeAiAction(repo, action.action_type, action.payload, actor, operationKey));
  const result = await response.clone().json().catch(() => ({}));
  const backend = backendClient(ctx.env);
  if (backend) {
    // Only the backend may mark an action executed/failed (see guard_pending_action in schema.sql).
    await backend.from('pending_actions').update(response.ok
      ? { status: 'executed', result_table: 'app_records' }
      : { status: 'failed', error_message: String(result.error || 'فشل التنفيذ').slice(0, 1000) })
      .eq('tenant_id', ctx.tenant.id).eq('id', actionId);
  }
  return json({ ...result, status: response.ok ? (backend ? 'executed' : 'approved') : 'failed' }, response.status);
}

// ---------------------------------------------------------------------------
// Files, backups, workspace status (Supabase Storage replaces Google Drive)
// ---------------------------------------------------------------------------

const ALLOWED_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

async function signedUrl(ctx: AuthedCtx, path: string) {
  const { data } = await ctx.db.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return data?.signedUrl || '';
}

async function uploadFile(ctx: AuthedCtx, folder: string, name: string, type: string, bytes: Uint8Array, extra: Record<string, unknown> = {}) {
  const id = crypto.randomUUID();
  const safeName = name.replace(/[\r\n/\\]/g, '_').slice(0, 180);
  const storagePath = `${ctx.tenant.id}/${folder}/${id}-${safeName.replace(/[^\w.\-]+/g, '_')}`;
  const { error } = await ctx.db.storage.from(BUCKET).upload(storagePath, bytes, { contentType: type, upsert: false });
  if (error) throw error;
  const url = await signedUrl(ctx, storagePath);
  const record = { id, name: safeName, mimeType: type, path: storagePath, size: bytes.length, folder, uploadedBy: ctx.user.id, createdAt: new Date().toISOString(), webViewLink: url, webContentLink: url, ...extra };
  await putRecord(ctx.db, ctx.tenant.id, FILES, id, record);
  return record;
}

async function handleWorkspace(ctx: AuthedCtx, body: any): Promise<Response | null> {
  const { path, method } = ctx;
  const status = () => ({
    connected: true, configured: true, authenticatedWithGoogle: false, storageMode: 'supabase',
    userEmail: ctx.user.email, userName: ctx.appUser.fullName, lastSyncTimestamp: new Date().toISOString(),
    spreadsheetId: '', spreadsheetUrl: '', driveFolderId: '', driveFolderUrl: '',
    backupsFolderReady: true, attachmentsFolderReady: true, tenantId: ctx.tenant.id, tenantName: ctx.tenant.name,
  });
  if (path === '/api/workspace/status' || path === '/api/workspace/init') return json({ success: true, status: status() });
  if (path === '/api/workspace/sync' && method === 'POST') return json({ success: true, message: 'البيانات محفوظة مباشرة في قاعدة بيانات Supabase', repairedTables: 0 });
  if (path === '/api/admin/users' && method === 'GET') {
    const { data, error } = await ctx.db.rpc('list_tenant_members', { p_tenant_id: ctx.tenant.id });
    if (error) throw error;
    return json({ users: (data || []).map((m: any) => ({ id: m.user_id, email: m.email, username: m.email, fullName: m.email, role: toAppRole(m.role), tenantRole: m.role, status: 'active', createdAt: m.joined_at })) });
  }
  if (/^\/api\/admin\/users(?:\/|$)/.test(path)) return json({ error: 'إدارة أعضاء المتجر ستتوفر قريباً.' }, 403);

  if (path === '/api/maintenance/summary' && method === 'GET') {
    if (!canManage(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
    const { data } = await loadStore(ctx.db, ctx.tenant);
    return json({ success: true, counts: Object.fromEntries(COLLECTIONS.map(c => [c, ((data as any)[c] || []).length])), storeName: data.storeName, userCount: 1 });
  }
  if (path === '/api/maintenance/clean-slate' && method === 'POST') {
    if (!canManage(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
    if (body.confirmation !== 'تصفير النظام') return json({ success: false, error: 'عبارة التأكيد غير صحيحة.' }, 400);
    const loaded = await loadStore(ctx.db, ctx.tenant);
    const backupName = `backup-before-clean-slate-${new Date().toISOString().replace(/:/g, '-')}.json`;
    const backup = await uploadFile(ctx, 'backups', backupName, 'application/json', new TextEncoder().encode(JSON.stringify(loaded.data)));
    const empty = { ...emptyDatabase(), storeName: loaded.data.storeName, currency: loaded.data.currency };
    const { upserts, deletes } = diffStore(loaded, empty);
    await commitStore(ctx.db, ctx.tenant.id, loaded.version, upserts, deletes);
    const counts = (d: any) => Object.fromEntries(COLLECTIONS.map(c => [c, (d[c] || []).length]));
    return json({ success: true, message: 'تم إنشاء النسخة الاحتياطية وتصفير بيانات التشغيل.', backupName: backup.name, backupUrl: backup.webViewLink, before: counts(loaded.data), after: counts(empty), preservedUsers: 1 });
  }

  const externalKey = ctx.request.headers.get('Idempotency-Key') || '';
  if (method === 'POST' && ['/api/files', '/api/workspace/backup', '/api/workspace/upload-report'].includes(path)) {
    if (!canWrite(ctx.role)) return json({ error: 'غير مصرح بتنفيذ هذه العملية.' }, 403);
    if (!/^[a-zA-Z0-9_-]{1,150}$/.test(externalKey)) return json({ error: 'معرف العملية مطلوب.' }, 400);
    const fingerprint = fingerprintOf(`${ctx.user.id}:${method}:${path}:${JSON.stringify(body)}`);
    const prior = await getRecord(ctx.db, ctx.tenant.id, OPERATIONS, externalKey);
    if (prior) return prior.fingerprint === fingerprint ? json(prior.result) : json({ error: 'معرف العملية مستخدم لطلب مختلف.' }, 409);
    let result: any;
    if (path === '/api/workspace/backup') {
      const { data } = await loadStore(ctx.db, ctx.tenant);
      const file = await uploadFile(ctx, 'backups', `backup-${new Date().toISOString().replace(/:/g, '-')}.json`, 'application/json', new TextEncoder().encode(JSON.stringify(data)));
      result = { success: true, file, backupUrl: file.webViewLink, backupName: file.name };
    } else {
      if ((typeof body.fileData !== 'string' && typeof body.content !== 'string') || !body.fileName) return json({ error: 'بيانات الملف غير صالحة.' }, 400);
      const match = (body.fileData || '').match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
      const type = String(match?.[1] || body.mimeType || '').split(';')[0];
      if (!ALLOWED_FILE_TYPES.includes(type)) return json({ error: 'نوع الملف غير مدعوم.' }, 400);
      let bytes: Uint8Array;
      try { bytes = typeof body.content === 'string' ? new TextEncoder().encode(body.content) : Uint8Array.from(Buffer.from(match?.[2] || body.fileData, 'base64')); } catch { return json({ error: 'بيانات الملف غير صالحة.' }, 400); }
      if (bytes.length > 5 * 1024 * 1024) return json({ error: 'الحد الأقصى للملف ٥ ميجابايت.' }, 413);
      const folder = path === '/api/workspace/upload-report' || body.folderName === 'Reports' ? 'reports' : 'attachments';
      const file = await uploadFile(ctx, folder, String(body.fileName), type, bytes, { entityType: body.entityType || '', entityId: body.entityId || '' });
      result = { success: true, file, fileUrl: file.webViewLink, url: file.webViewLink };
    }
    await putRecord(ctx.db, ctx.tenant.id, OPERATIONS, externalKey, { fingerprint, result, createdAt: new Date().toISOString() });
    return json(result);
  }
  if (path === '/api/files' && method === 'GET') {
    const files = (await listRecords(ctx.db, ctx.tenant.id, FILES)).filter((f: any) => !f.deletedAt && f.folder !== 'backups');
    const withLinks = await Promise.all(files.map(async (f: any) => { const link = await signedUrl(ctx, f.path); return { ...f, webViewLink: link, webContentLink: link }; }));
    return json({ files: withLinks.reverse() });
  }
  const deleteFile = path.match(/^\/api\/files\/([^/]+)$/);
  if (deleteFile && method === 'DELETE') {
    if (!canManage(ctx.role)) return json({ error: 'الحذف متاح للمالك والمدير فقط.' }, 403);
    const file = await getRecord(ctx.db, ctx.tenant.id, FILES, decodeURIComponent(deleteFile[1]));
    if (!file) return json({ error: 'الملف غير موجود.' }, 404);
    if (!file.deletedAt && file.path) await ctx.db.storage.from(BUCKET).remove([file.path]);
    await putRecord(ctx.db, ctx.tenant.id, FILES, file.id, { ...file, deletedAt: file.deletedAt || new Date().toISOString() });
    return json({ success: true });
  }
  return null;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function handleApi(request: Request, env: ApiEnv, pathOverride?: string): Promise<Response> {
  const url = new URL(request.url);
  const path = pathOverride || url.pathname;
  const forwardedProto = String(request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const ctx: Ctx = {
    request, url, path, method: request.method.toUpperCase(), env,
    secure: (forwardedProto || url.protocol.replace(':', '').toLowerCase()) === 'https',
    setCookies: [],
  };
  let response: Response;
  try {
    response = await route(ctx);
  } catch (error: any) {
    console.error('API error', path, error?.code || '', error?.message || error);
    const missingTable = /app_records|app_state|app_commit/.test(String(error?.message || '')) && /does not exist|schema cache|Could not find/i.test(String(error?.message || ''));
    response = json({
      success: false,
      error: missingTable
        ? 'قاعدة البيانات غير مهيأة: راجع prisma/README.md ثم شغّل npm run db:migrate من مجلد المشروع.'
        : 'تعذر إتمام العملية. يرجى المحاولة مرة أخرى.',
    }, missingTable ? 503 : 500);
  }
  if (!ctx.setCookies.length) return response;
  const headers = new Headers(response.headers);
  for (const value of ctx.setCookies) headers.append('Set-Cookie', value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function route(ctx: Ctx): Promise<Response> {
  const { path, method, request, env } = ctx;
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  if (path === '/api/health' || path === '/health') return json({ status: 'ok', runtime: 'supabase' });

  // Same-origin check for anything that changes data (cookies are SameSite=Lax as well).
  if (!['GET', 'HEAD'].includes(method)) {
    const origin = request.headers.get('Origin');
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || ctx.url.host;
    if (origin) {
      try {
        if (new URL(origin).host !== host) return authErrorResponse('csrf_failed', 403);
      } catch {
        return authErrorResponse('csrf_failed', 403);
      }
    }
  }

  // Public homepage AI concierge (no login or Supabase tenant context required).
  if (path === '/api/public/assistant') {
    return handlePublicAssistant(request, env);
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    return json({ error: 'الخادم غير مهيأ: أضف SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY إلى متغيرات البيئة.' }, 503);
  }
  if (path === '/api/ready' || path === '/ready') return json({ ready: true, storage: 'supabase' });

  const authResponse = await handleAuth(ctx);
  if (authResponse) return authResponse;

  if (path === '/api/invitations/accept' && method === 'POST') {
    return acceptInvitation(ctx);
  }

  const authed = await authenticate(ctx);
  if (authed instanceof Response) return authed;

  // ---- AI agent surface (web-standard dispatch; parses its own body) ------
  if (path.startsWith('/api/agent/')) {
    if (!env.SUPABASE_SECRET_KEY) {
      return json(
        { success: false, error: { code: 'backend_not_configured', message: 'واجهة الوكيل تتطلب SUPABASE_SECRET_KEY في متغيرات البيئة.' } },
        503,
      );
    }
    configureAgentBackend({ url: env.SUPABASE_URL!, secretKey: env.SUPABASE_SECRET_KEY });
    const response = await handleAgentRoute(request, ctx.url, path, {
      userId: authed.user.id,
      tenantId: authed.tenant.id,
      role: authed.role,
      isAdmin: canManage(authed.role),
    });
    return response ?? json({ error: 'المسار غير موجود.' }, 404);
  }

  const body: any = method === 'GET' || method === 'DELETE' || method === 'HEAD' ? {} : await readBody(request);
  if (body instanceof Response) return body;

  if (path === '/api/analytics/dashboard' && method === 'GET') {
    const loaded = await loadStore(authed.db, authed.tenant);
    let pendingIntelligenceCount = 0;
    try {
      const plans = await listRecords(authed.db, authed.tenant.id, PLANS);
      const latestPlan = (plans || [])
        .filter((p: any) => p && p.tenantId === authed.tenant.id && p.status !== 'superseded')
        .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
      if (latestPlan && Array.isArray(latestPlan.actions)) {
        pendingIntelligenceCount = latestPlan.actions.filter((a: any) =>
          ['proposed', 'accepted', 'awaiting_approval'].includes(a.status)
        ).length;
      }
    } catch {
      // Optional intelligence count
    }
    const params = ctx.url.searchParams;
    const topLimitRaw = params.get('topLimit');
    const topLimit = topLimitRaw ? Number.parseInt(topLimitRaw, 10) : undefined;
    const payload = computeDashboardAnalytics({
      data: loaded.data,
      dataVersion: loaded.version,
      role: toAppRole(authed.role),
      range: params.get('range'),
      from: params.get('from'),
      to: params.get('to'),
      comparison: params.get('comparison'),
      topLimit: Number.isFinite(topLimit) ? topLimit : undefined,
      timeZone: (authed.tenant as any).timezone || undefined,
      pendingIntelligenceCount,
    });
    return json(payload);
  }
  if (path.startsWith('/api/ai/')) {
    const response = await handlePendingActions(authed, body);
    if (response) return response;
  }
  if (path.startsWith('/api/intelligence/')) {
    const intelligence = await handleIntelligence(authed, body);
    if (intelligence) return intelligence;
  }
  if (path.startsWith('/api/intake')) {
    const intake = await handleIntake(authed, body);
    if (intake) return intake;
  }
  if (path.startsWith('/api/recipes')) {
    const recipes = await handleRecipes(authed, body);
    if (recipes) return recipes;
  }
  if (path.startsWith('/api/inventory/')) return handleInventory(authed, body);
  const saas = await handleSaaS(authed, body);
  if (saas) return saas;
  const workspace = await handleWorkspace(authed, body);
  if (workspace) return workspace;
  return json({ error: 'المسار غير موجود.' }, 404);
}
