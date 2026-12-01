/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  initUsers,
  checkRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
  createSession,
  validateSession,
  invalidateSession,
  UserService,
} from './userService';
import { InventoryRepository } from './storage';
import { checkGoogleSheetsHealth, testSheetsSync } from './sheetsService';
import { workspaceService } from './workspaceService';
import { AppUser } from '../src/types/inventory';

const projectRoot = process.cwd();
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Initialize Users and Admin credentials
initUsers();

// Security Headers & Guardrails (Phase 3 Production Readiness)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

// Graceful JSON parse error handler (prevents unhandled crash or stack leak)
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'صيغة البيانات المرسلة غير صحيحة (Malformed JSON)' });
  }
  next(err);
});

// Helper to extract and register client-provided Google OAuth token
function captureGoogleToken(req: Request): void {
  const gToken = (req.headers['x-google-token'] as string) || (typeof req.query.googleToken === 'string' ? req.query.googleToken : undefined);
  if (gToken) {
    workspaceService.setActiveToken(gToken);
  }
}

// -------------------------------------------------------------
// AUTHENTICATION & RBAC MIDDLEWARES
// -------------------------------------------------------------
export interface AuthenticatedRequest extends Request {
  user?: AppUser;
}

export function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies?.inventory_session) {
    return req.cookies.inventory_session;
  }
  if (typeof req.query?.token === 'string') {
    return req.query.token;
  }
  return undefined;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);

  if (!token) {
    return res.status(401).json({
      error: 'غير مصرح بالدخول. من فضلك سجل الدخول أولاً.',
      authenticated: false,
    });
  }

  const validation = validateSession(token);
  if (!validation.valid || !validation.user) {
    return res.status(401).json({
      error: 'انتهت صلاحية الجلسة. من فضلك سجل الدخول مجدداً.',
      authenticated: false,
    });
  }

  req.user = validation.user;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'غير مصرح بتنفيذ هذه العملية. هذه العملية مخصصة لمدير النظام (Admin) فقط، وحسابك بصلاحية مشاهد (Viewer) للقراءة فقط.',
    });
  }
  next();
}

// -------------------------------------------------------------
// SYSTEM HEALTH & READINESS PROBES (Liveness & Readiness)
// -------------------------------------------------------------
app.get(['/health', '/api/health'], (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.get(['/ready', '/api/ready'], (_req: Request, res: Response) => {
  try {
    const data = InventoryRepository.getFullData();
    const users = UserService.getAllUsers();
    res.json({
      ready: true,
      status: 'ready',
      timestamp: new Date().toISOString(),
      storeName: data.storeName,
      productsCount: data.products?.length || 0,
      usersCount: users?.length || 0,
    });
  } catch (err: any) {
    res.status(503).json({
      ready: false,
      status: 'error',
      error: err?.message || 'Database unavailable',
    });
  }
});

// -------------------------------------------------------------
// PUBLIC AUTH ENDPOINTS
// -------------------------------------------------------------

// POST /api/auth/login
app.post('/api/auth/login', (req: Request, res: Response) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({
      error: 'يرجى إدخال اسم المستخدم (أو البريد الإلكتروني) وكلمة المرور.',
    });
  }

  const rateLimit = checkRateLimit(ip);
  const authResult = UserService.authenticate(username, password);

  // If credentials are not valid
  if (!authResult.success || !authResult.user) {
    if (!rateLimit.allowed) {
      return res.status(429).json({
        error: `تم تجاوز عدد محاولات الدخول الخاطئة. الحساب مغلق مؤقتاً لمدة ${rateLimit.remainingMinutes} دقيقة لحماية النظام من التخمين والاختراق.`,
      });
    }
    recordFailedLogin(ip);
    return res.status(401).json({
      success: false,
      error: authResult.error || 'اسم المستخدم أو كلمة المرور غير صحيحة.',
    });
  }

  // Successful login - clear rate limit
  recordSuccessfulLogin(ip);
  const sessionToken = createSession(authResult.user);

  // Set HttpOnly, SameSite=None, Secure cookie for cross-site iFrame compatibility
  res.cookie('inventory_session', sessionToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    path: '/',
  });

  return res.json({
    success: true,
    token: sessionToken,
    user: {
      id: authResult.user.id,
      username: authResult.user.username,
      email: authResult.user.email,
      fullName: authResult.user.fullName,
      role: authResult.user.role,
      status: authResult.user.status,
    },
  });
});

// POST /api/auth/logout
app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractToken(req);
  if (token) {
    invalidateSession(token);
  }
  res.clearCookie('inventory_session', { path: '/', sameSite: 'none', secure: true });
  return res.json({ success: true, message: 'تم تسجيل الخروج بنجاح' });
});

// GET /api/auth/me
app.get('/api/auth/me', (req: Request, res: Response) => {
  const token = extractToken(req);
  if (!token) {
    return res.json({ authenticated: false });
  }

  const validation = validateSession(token);
  if (!validation.valid || !validation.user) {
    return res.json({ authenticated: false });
  }

  return res.json({
    authenticated: true,
    user: validation.user,
  });
});

// -------------------------------------------------------------
// USER MANAGEMENT ENDPOINTS (Admin Only)
// -------------------------------------------------------------

// GET /api/admin/users
app.get('/api/admin/users', requireAuth, requireAdmin, (_req: Request, res: Response) => {
  const users = UserService.getAllUsers();
  res.json({ success: true, users });
});

// POST /api/admin/users/invite
app.post('/api/admin/users/invite', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const result = UserService.inviteViewer(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json(result);
});

// POST /api/admin/users/:id/status
app.post('/api/admin/users/:id/status', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const { status } = req.body;
  const result = UserService.setUserStatus(req.params.id, status);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});

// POST /api/admin/users/:id/reset-password
app.post('/api/admin/users/:id/reset-password', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const { password } = req.body;
  const result = UserService.resetPassword(req.params.id, password);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});

// DELETE /api/admin/users/:id
app.delete('/api/admin/users/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const result = UserService.deleteUser(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});

// -------------------------------------------------------------
// VISUAL ANALYTICS ENDPOINT (Phase 8 - Accessible to Admin & Viewer)
// -------------------------------------------------------------
app.get('/api/inventory/analytics', requireAuth, (req: Request, res: Response) => {
  const period = (req.query.period as string) || (req.query.dateRange as string) || 'month';
  const category = (req.query.category as string) || undefined;
  const productId = (req.query.productId as string) || undefined;
  const startDate = (req.query.startDate as string) || undefined;
  const endDate = (req.query.endDate as string) || undefined;

  const analytics = InventoryRepository.getAnalytics({
    period,
    dateRange: period,
    category,
    productId,
    startDate,
    endDate,
  });

  res.json({ success: true, ...analytics, analytics });
});

// -------------------------------------------------------------
// GOOGLE WORKSPACE (DRIVE & SHEETS) ENDPOINTS
// -------------------------------------------------------------

// GET /api/workspace/status (Accessible to Admin & Viewer)
app.get('/api/workspace/status', requireAuth, async (req: Request, res: Response) => {
  captureGoogleToken(req);
  try {
    const status = await workspaceService.getStatus();
    res.json({ success: true, status });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/workspace/init (Admin Only)
app.post('/api/workspace/init', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const { googleToken, userEmail, userName } = req.body;
  if (!googleToken) {
    return res.status(400).json({ success: false, error: 'رمز وصول Google (OAuth Token) مطلوب' });
  }
  try {
    const status = await workspaceService.initializeWorkspace(googleToken, userEmail, userName);
    InventoryRepository.recordAuditLog(
      'WORKSPACE_INIT',
      'GOOGLE_DRIVE_SHEETS',
      status.spreadsheetId || '',
      userEmail || 'Admin',
      'تم إعداد وتوصيل مجلدات Google Drive وجدول بيانات Google Sheets بنجاح'
    );
    res.json({ success: true, status, message: 'تم تهيئة Google Drive و Google Sheets بنجاح' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/workspace/disconnect (Admin Only)
// Clears the short-lived Google token while keeping the persisted Drive folder
// configuration, so reconnecting reuses the same folders instead of duplicating them.
app.post('/api/workspace/disconnect', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
  workspaceService.clearActiveToken();
  const status = await workspaceService.getStatus();
  res.json({ success: true, status, message: 'تم فصل حساب Google. مجلدات Drive وإعداداتها محفوظة.' });
});

// POST /api/workspace/sync (Admin Only)
app.post('/api/workspace/sync', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { googleToken } = req.body;
  if (googleToken) {
    workspaceService.setActiveToken(googleToken);
  }
  try {
    const result = await workspaceService.pushLocalDataToSheets(undefined, googleToken);
    if (!result.success) {
      return res.status(500).json(result);
    }
    const status = await workspaceService.getStatus();
    InventoryRepository.recordAuditLog(
      'WORKSPACE_SYNC',
      'GOOGLE_SHEETS',
      status.spreadsheetId || '',
      req.user?.fullName || 'Admin',
      'تمت مزامنة كافة جداول البيانات مع Google Sheets بنجاح'
    );
    res.json({ success: true, status, message: 'تمت مزامنة كافة البيانات مع Google Sheets بنجاح' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/workspace/backup (Admin Only)
app.post('/api/workspace/backup', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const { googleToken, notes } = req.body;
  if (googleToken) {
    workspaceService.setActiveToken(googleToken);
  }
  try {
    const result = await workspaceService.createDriveBackup(googleToken, notes);
    if (!result.success) {
      return res.status(500).json(result);
    }
    const status = await workspaceService.getStatus();
    res.json({ ...result, status });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/workspace/upload-report (Admin Only)
app.post('/api/workspace/upload-report', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { googleToken, fileName, mimeType, content, folderName } = req.body;
  if (googleToken) {
    workspaceService.setActiveToken(googleToken);
  }
  if (!fileName || !content) {
    return res.status(400).json({ success: false, error: 'اسم الملف ومحتواه مطلوبان' });
  }
  try {
    const status = await workspaceService.getStatus();
    const targetFolderId = folderName && status.subfolders?.[folderName]?.id
      ? status.subfolders[folderName].id
      : status.subfolders?.['Reports']?.id || status.driveFolderId;

    const result = await workspaceService.uploadFileToDrive(
      fileName,
      mimeType || 'text/csv; charset=UTF-8',
      content,
      targetFolderId,
      googleToken
    );
    InventoryRepository.recordAuditLog(
      'UPLOAD_REPORT',
      'GOOGLE_DRIVE',
      result.id,
      req.user?.fullName || 'Admin',
      `تم حفظ التقرير في Google Drive: ${fileName}`
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/inventory/audit-logs
app.get('/api/inventory/audit-logs', requireAuth, (_req: Request, res: Response) => {
  const logs = InventoryRepository.getAuditLogs();
  res.json({ success: true, logs });
});

// -------------------------------------------------------------
// GOOGLE SHEETS INTEGRATION DIAGNOSTICS (Phase 4)
// -------------------------------------------------------------

// GET /api/integrations/sheets/health (Accessible to Admin & Viewer)
app.get('/api/integrations/sheets/health', requireAuth, async (_req: Request, res: Response) => {
  const health = await checkGoogleSheetsHealth();
  res.json({ success: true, health });
});

// POST /api/integrations/sheets/test-sync (Admin Only)
app.post('/api/integrations/sheets/test-sync', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
  const result = await testSheetsSync();
  res.json(result);
});

// -------------------------------------------------------------
// INVENTORY DATA READ ENDPOINTS (Accessible to Admin & Viewer)
// -------------------------------------------------------------

// GET /api/inventory/products
app.get('/api/inventory/products', requireAuth, (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
  const limit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : undefined;
  if (q !== undefined || companyId !== undefined) {
    const products = InventoryRepository.searchProducts(q || '', { companyId, limit });
    return res.json({ success: true, products });
  }
  const data = InventoryRepository.getFullData();
  res.json({ success: true, products: data.products });
});

// GET /api/inventory/data
app.get('/api/inventory/data', requireAuth, (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const data = InventoryRepository.getFullData();
  res.json(data);
});

// GET /api/inventory/barcode/:code
app.get('/api/inventory/barcode/:code', requireAuth, (req: Request, res: Response) => {
  const product = InventoryRepository.getProductByBarcode(req.params.code);
  if (!product) {
    return res.status(404).json({ found: false, message: 'الصنف غير مسجل في المخزن' });
  }
  return res.json({ found: true, product });
});

// GET /api/inventory/products/:id
app.get('/api/inventory/products/:id', requireAuth, (req: Request, res: Response) => {
  const product = InventoryRepository.getProductById(req.params.id);
  if (!product) {
    return res.status(404).json({ error: 'الصنف غير موجود' });
  }
  return res.json({ product });
});

// -------------------------------------------------------------
// INVENTORY MUTATION ENDPOINTS (Admin Only)
// -------------------------------------------------------------

// POST /api/inventory/products
app.post('/api/inventory/products', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const result = InventoryRepository.createProduct(req.body, operator);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// DELETE /api/inventory/stock-out-invoices/:id
app.delete('/api/inventory/stock-out-invoices/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteStockOutInvoice(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// PUT /api/inventory/products/:id
app.put('/api/inventory/products/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const result = InventoryRepository.updateProduct(req.params.id, req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/products/:id/barcodes (Link additional barcode)
app.post('/api/inventory/products/:id/barcodes', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const { barcode } = req.body;
  if (!barcode || !String(barcode).trim()) {
    return res.status(400).json({ error: 'رقم الباركود مطلوب' });
  }
  const product = InventoryRepository.getProductById(req.params.id);
  if (!product) {
    return res.status(404).json({ error: 'الصنف غير موجود' });
  }
  const cleanBar = String(barcode).trim();
  const existingAdd = product.additionalBarcodes || [];
  if (product.barcode === cleanBar || existingAdd.includes(cleanBar)) {
    return res.json({ success: true, message: 'الباركود مسجل بالفعل لهذا الصنف', product });
  }
  const updatedBarcodes = [...existingAdd, cleanBar];
  const updateRes = InventoryRepository.updateProduct(product.id, { additionalBarcodes: updatedBarcodes });
  workspaceService.triggerAsyncSync();
  return res.json({ success: true, message: 'تم ربط الباركود الإضافي بالصنف بنجاح', product: updateRes.product });
});

// DELETE /api/inventory/products/:id
app.delete('/api/inventory/products/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteProduct(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/stock-in
app.post('/api/inventory/stock-in', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const result = InventoryRepository.stockIn({
    ...req.body,
    performedBy: operator,
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/stock-out
app.post('/api/inventory/stock-out', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const result = InventoryRepository.stockOut({
    ...req.body,
    performedBy: operator,
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/returns/customer
app.post('/api/inventory/returns/customer', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const result = InventoryRepository.recordCustomerReturn({
    ...req.body,
    operationId: req.header('Idempotency-Key'),
    performedBy: operator,
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/returns/supplier
app.post('/api/inventory/returns/supplier', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const result = InventoryRepository.recordSupplierReturn({
    ...req.body,
    operationId: req.header('Idempotency-Key'),
    performedBy: operator,
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// GET /api/inventory/returns/eligible-invoices
app.get('/api/inventory/returns/eligible-invoices', requireAuth, (req: Request, res: Response) => {
  const direction = req.query.direction === 'supplier' ? 'supplier' : 'customer';
  const q = (req.query.q || req.query.search) as string | undefined;
  const invoices = direction === 'customer'
    ? InventoryRepository.getEligibleCustomerReturnInvoices(q)
    : InventoryRepository.getEligibleSupplierReturnInvoices(q);
  return res.json({ success: true, invoices });
});

// GET /api/inventory/returns/check-eligibility
app.get('/api/inventory/returns/check-eligibility', requireAuth, (req: Request, res: Response) => {
  const direction = req.query.direction === 'supplier' ? 'supplier' : 'customer';
  const invoiceId = (req.query.invoiceId || req.query.invoiceNumber || req.query.id) as string;
  if (!invoiceId) {
    return res.status(400).json({ error: 'معرف الفاتورة أو رقمها مطلوب' });
  }
  const result = InventoryRepository.checkInvoiceReturnEligibility(invoiceId, direction);
  return res.json(result);
});

// DELETE /api/inventory/returns/:id
app.delete('/api/inventory/returns/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteReturn(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/adjustment
app.post('/api/inventory/adjustment', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || 'مدير المخزن';
  const { productId, newQuantity, reason } = req.body;
  const result = InventoryRepository.stockAdjustment(productId, newQuantity, reason, operator);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/suppliers
app.post('/api/inventory/suppliers', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const result = InventoryRepository.createSupplier(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// PUT /api/inventory/suppliers/:id
app.put('/api/inventory/suppliers/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.updateSupplier(req.params.id, req.body, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// DELETE /api/inventory/suppliers/:id
app.delete('/api/inventory/suppliers/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteSupplier(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// GET /api/inventory/delegates
app.get('/api/inventory/delegates', requireAuth, (_req: Request, res: Response) => {
  return res.json({ delegates: InventoryRepository.getDelegates() });
});

// POST /api/inventory/delegates
app.post('/api/inventory/delegates', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const result = InventoryRepository.createDelegate(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// PUT /api/inventory/delegates/:id
app.put('/api/inventory/delegates/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const result = InventoryRepository.updateDelegate(req.params.id, req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// DELETE /api/inventory/delegates/:id
app.delete('/api/inventory/delegates/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const result = InventoryRepository.deleteDelegate(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// GET /api/inventory/invoices & /api/inventory/purchase-invoices
app.get(['/api/inventory/invoices', '/api/inventory/purchase-invoices'], requireAuth, (req: Request, res: Response) => {
  const returnableOnly = req.query.returnable === 'true' || req.query.eligible === 'true';
  if (returnableOnly) {
    const q = (req.query.q || req.query.search) as string | undefined;
    return res.json({ invoices: InventoryRepository.getEligibleSupplierReturnInvoices(q) });
  }
  return res.json({ invoices: InventoryRepository.getPurchaseInvoices() });
});

// GET /api/inventory/invoices/:id & /api/inventory/purchase-invoices/:id
app.get(['/api/inventory/invoices/:id', '/api/inventory/purchase-invoices/:id'], requireAuth, (req: Request, res: Response) => {
  const invoice = InventoryRepository.getPurchaseInvoiceById(req.params.id);
  if (!invoice) {
    return res.status(404).json({ error: 'الفاتورة غير موجودة' });
  }
  return res.json({ invoice });
});

app.put('/api/inventory/settings', requireAuth, requireAdmin,(req:Request,res:Response)=>{
 const result=InventoryRepository.updateSettings(req.body);if(!result.success)return res.status(400).json(result);workspaceService.triggerAsyncSync();return res.json(result);
});
app.get('/api/inventory/financial-summary', requireAuth, (_req:Request,res:Response) => res.json({summary:InventoryRepository.getAccountingSummary(),entries:InventoryRepository.getFullData().financialEntries || []}));
app.post('/api/inventory/financial-entries', requireAuth, requireAdmin, (req:AuthenticatedRequest,res:Response) => {
  const operationId = req.header('Idempotency-Key');
  if (!operationId) return res.status(400).json({error:'معرف العملية مطلوب'});
  const result = InventoryRepository.recordFinancialEntry({...req.body,operationId,performedBy:req.user?.fullName || req.user?.username || 'admin'});
  if (!result.success) return res.status(400).json(result);
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// POST /api/inventory/invoices & /api/inventory/purchase-invoices
app.post(['/api/inventory/invoices', '/api/inventory/purchase-invoices'], requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.createPurchaseInvoice({
    ...req.body,
    operationId: req.header('Idempotency-Key'),
    performedBy,
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// PUT /api/inventory/invoices/:id
app.put(['/api/inventory/invoices/:id', '/api/inventory/purchase-invoices/:id'], requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.updatePurchaseInvoice(req.params.id, req.body, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// DELETE /api/inventory/invoices/:id
app.delete(['/api/inventory/invoices/:id', '/api/inventory/purchase-invoices/:id'], requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deletePurchaseInvoice(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// -------------------------------------------------------------
// COMPANIES MANAGEMENT (CRUD)
// -------------------------------------------------------------

// GET /api/inventory/companies
app.get('/api/inventory/companies', requireAuth, (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ companies: InventoryRepository.getCompanies() });
});

// POST /api/inventory/companies
app.post('/api/inventory/companies', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.createCompany(req.body, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// PUT /api/inventory/companies/:id
app.put('/api/inventory/companies/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.updateCompany(req.params.id, req.body, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// DELETE /api/inventory/companies/:id
app.delete('/api/inventory/companies/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteCompany(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// GET /api/inventory/stock-out-invoices
app.get('/api/inventory/stock-out-invoices', requireAuth, (req: Request, res: Response) => {
  const returnableOnly = req.query.returnable === 'true' || req.query.eligible === 'true';
  if (returnableOnly) {
    const q = (req.query.q || req.query.search) as string | undefined;
    return res.json({ invoices: InventoryRepository.getEligibleCustomerReturnInvoices(q) });
  }
  return res.json({ invoices: InventoryRepository.getStockOutInvoices() });
});

// GET /api/inventory/stock-out-invoices/:id
app.get('/api/inventory/stock-out-invoices/:id', requireAuth, (req: Request, res: Response) => {
  const invoice = InventoryRepository.getStockOutInvoiceById(req.params.id);
  if (!invoice) {
    return res.status(404).json({ error: 'فاتورة الصرف والتوزيع غير موجودة' });
  }
  return res.json({ invoice });
});

// POST /api/inventory/stock-out-invoices (Multi-Product Stock Issuing Invoice)
app.post('/api/inventory/stock-out-invoices', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.createStockOutInvoice({
    ...req.body,
    operationId: req.header('Idempotency-Key'),
    performedBy,
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

app.put('/api/inventory/legacy-payment/:type/:id',requireAuth,requireAdmin,(req:AuthenticatedRequest,res:Response)=>{
 const result=InventoryRepository.repairLegacyPayment(req.params.type,req.params.id,req.body.paidAmount,req.body.paymentMethod,req.user?.fullName || 'النظام');if(!result.success)return res.status(400).json(result);workspaceService.triggerAsyncSync();return res.json(result);
});
app.put('/api/inventory/document-notes/:type/:id',requireAuth,requireAdmin,(req:AuthenticatedRequest,res:Response)=>{
 const result=InventoryRepository.updateDocumentNotes(req.params.type,req.params.id,req.body.notes,req.user?.fullName || 'النظام');if(!result.success)return res.status(400).json(result);workspaceService.triggerAsyncSync();return res.json(result);
});
app.post('/api/inventory/payment-vouchers/:id/void',requireAuth,requireAdmin,(req:AuthenticatedRequest,res:Response)=>{
 const result=InventoryRepository.cancelPaymentVoucher(req.params.id,req.body.reason,req.user?.fullName || 'النظام');if(!result.success)return res.status(400).json(result);workspaceService.triggerAsyncSync();return res.json(result);
});
// GET /api/inventory/payment-vouchers (Independent PAY-IN / PAY-OUT ledger)
app.get('/api/inventory/payment-vouchers', requireAuth, (_req: Request, res: Response) => {
  return res.json({ vouchers: InventoryRepository.getPaymentVouchers() });
});

// POST /api/inventory/payment-vouchers
app.post('/api/inventory/payment-vouchers', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.createPaymentVoucher({
    ...req.body,
    operationId:req.header('Idempotency-Key'),
    performedBy,
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// DELETE /api/inventory/stock-out-invoices/:id
app.delete('/api/inventory/stock-out-invoices/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteStockOutInvoice(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// -------------------------------------------------------------
// INVENTORY AUDITS (Stocktaking / المطابقة والجرد الفعلي)
// -------------------------------------------------------------

// GET /api/inventory/audits
app.get('/api/inventory/audits', requireAuth, (_req: Request, res: Response) => {
  const audits = InventoryRepository.getInventoryAudits();
  return res.json({ success: true, audits });
});

// GET /api/inventory/audits/:id
app.get('/api/inventory/audits/:id', requireAuth, (req: Request, res: Response) => {
  const audit = InventoryRepository.getInventoryAuditById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, error: 'محضر الجرد غير موجود' });
  }
  return res.json({ success: true, audit });
});

// POST /api/inventory/audits (Create Draft Audit)
app.post('/api/inventory/audits', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.createInventoryAudit({
    ...req.body,
    performedBy,
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});

// POST /api/inventory/audits/:id/confirm (Confirm and apply stock adjustments)
app.post('/api/inventory/audits/:id/confirm', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.confirmInventoryAudit(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// DELETE /api/inventory/audits/:id (Delete Draft Audit)
app.delete('/api/inventory/audits/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || 'مدير النظام';
  const result = InventoryRepository.deleteInventoryAudit(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});

// POST /api/inventory/reset
app.post('/api/inventory/reset', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  InventoryRepository.resetToInitialData();
  workspaceService.triggerAsyncSync();
  return res.json({ success: true, message: 'تم استعادة البيانات الافتراضية بنجاح' });
});

// POST /api/inventory/import
app.post('/api/inventory/import', requireAuth, requireAdmin, (req: Request, res: Response) => {
  captureGoogleToken(req);
  const success = InventoryRepository.importBackup(req.body);
  if (!success) {
    return res.status(400).json({ error: 'صيغة ملف النسخة الاحتياطية غير صالحة' });
  }
  workspaceService.triggerAsyncSync();
  return res.json({ success: true });
});

// -------------------------------------------------------------
// VITE DEV SERVER / PRODUCTION STATIC SERVING
// -------------------------------------------------------------
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('API operation failed:', error);
  if (!res.headersSent) res.status(500).json({ success: false, error: 'تعذّر إتمام العملية وحفظ البيانات. أعد المحاولة أو تواصل مع مسؤول النظام.' });
});

async function bootstrapServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(projectRoot, 'dist');
    const publicPath = path.resolve(projectRoot, 'public');
    app.use(express.static(publicPath));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] V-Inventory FMCG Distribution Server running on http://0.0.0.0:${PORT}`);
  });
}

export { app, bootstrapServer };

const isTest =
  process.env.NODE_ENV === 'test' ||
  process.argv.some(arg => arg.includes('--test') || arg.includes('test')) ||
  process.env.VITEST === 'true';

if (!isTest) {
  bootstrapServer().catch(err => {
    console.error('[SERVER] Fatal server error:', err);
    process.exit(1);
  });
}
