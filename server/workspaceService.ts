/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  Product,
  StockMovement,
  Supplier,
  InventoryReturn,
  CompanyRecord,
  AppUser,
  GoogleWorkspaceStatus,
  WorkspaceFolderInfo,
  WorkspaceSheetInfo,
} from '../src/types/inventory';
import { InventoryRepository } from './storage';
import { UserService } from './userService';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKSPACE_CONFIG_FILE = path.join(DATA_DIR, 'workspace-config.json');

export function getColumnLetter(colIndex: number): string {
  let letter = '';
  let curr = colIndex;
  while (curr > 0) {
    const remainder = (curr - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    curr = Math.floor((curr - 1) / 26);
  }
  return letter || 'A';
}

// Required worksheets with professional Arabic column headers
export const REQUIRED_SHEETS = [
  {
    name: 'Products',
    headers: [
      'معرف الصنف (ID)',
      'كود الصنف',
      'الباركود الدولي',
      'اسم الصنف',
      'الماركة / الشركة المصنعة',
      'القسم والتصنيف',
      'الوحدة',
      'عدد القطع بالكرتونة',
      'الرصيد المتاح (قطع)',
      'رصيد التوالف (قطع)',
      'حد إعادة الطلب (قطع)',
      'سعر التكلفة (ج.م)',
      'سعر بيع التجزئة (ج.م)',
      'سعر بيع الجملة (ج.م)',
      'موقع التخزين والرف',
      'كود المورد',
      'اسم المورد / الشركة',
      'تاريخ الصلاحية',
      'رقم التشغيلة (الباتش)',
      'حالة الصنف',
      'تاريخ الإنشاء',
      'تاريخ آخر تحديث',
      'موقوف عن الاستخدام',
      'تاريخ الإيقاف'
    ]
  },
  {
    name: 'Categories',
    headers: ['معرف القسم', 'اسم القسم', 'الوصف', 'تاريخ الإنشاء']
  },
  {
    name: 'Companies',
    headers: ['معرف الشركة', 'اسم الشركة / المصنع', 'كود الشركة', 'نوع النشاط', 'دولة المنشأ', 'ملاحظات', 'حالة النشاط', 'تاريخ التسجيل']
  },
  {
    name: 'Suppliers',
    headers: ['معرف المورد', 'اسم المورد / الشركة', 'مسؤول الاتصال', 'رقم الهاتف', 'المدينة / المحافظة', 'أقسام التوريد', 'إجمالي التوريدات', 'ملاحظات', 'تاريخ الإضافة']
  },
  {
    name: 'Customers',
    headers: ['معرف العميل', 'اسم العميل / الهايبرماركت', 'رقم الهاتف', 'المدينة / المنطقة', 'نوع العميل', 'ملاحظات التعامل', 'تاريخ التسجيل']
  },
  {
    name: 'Purchases',
    headers: ['معرف أمر التوريد', 'رقم إذن الاستلام', 'كود المورد', 'اسم المورد', 'تاريخ الاستلام', 'إجمالي المبلغ (ج.م)', 'حالة الإذن', 'ملاحظات', 'المسؤول المستلم', 'تاريخ التسجيل']
  },
  {
    name: 'Sales',
    headers: ['معرف الفاتورة', 'رقم إذن الصرف', 'اسم العميل / الماركت', 'تاريخ الصرف', 'إجمالي الفاتورة (ج.م)', 'حالة السداد', 'طريقة الدفع', 'المسؤول المنفذ', 'تاريخ الإصدار']
  },
  {
    name: 'PaymentVouchers',
    headers: ['معرف الحركة', 'رقم فاتورة السداد', 'الاتجاه IN/OUT', 'تصنيف الطرف', 'كود الطرف', 'اسم الطرف', 'الفاتورة الأصلية', 'المبلغ', 'المبلغ الموزع', 'الرصيد غير الموزع', 'الرصيد قبل', 'الرصيد بعد', 'طريقة الدفع', 'المسؤول', 'التاريخ']
  },
  {
    name: 'SaleItems',
    headers: ['معرف البند', 'معرف الفاتورة', 'كود الصنف', 'اسم الصنف', 'الكمية المصروفة', 'سعر بيع الوحدة (ج.م)', 'الإجمالي الفرعي (ج.م)', 'تاريخ الصرف']
  },
  {
    name: 'Returns',
    headers: ['معرف إذن المرتجع', 'نوع المرتجع', 'كود الصنف', 'اسم الصنف', 'الباركود', 'الكمية المرتجعة', 'الوحدة', 'سبب الارتجاع', 'توجيه البضاعة (سليم/تالف)', 'الجهة (عميل/مورد)', 'رقم الإذن المرجعي', 'المسؤول المستلم', 'تاريخ ووقت المرتجع', 'حالة المرتجع']
  },
  {
    name: 'ReturnItems',
    headers: ['معرف البند', 'معرف إذن المرتجع', 'كود الصنف', 'اسم الصنف', 'الكمية المرتجعة', 'تكلفة الوحدة (ج.م)', 'الإجمالي الفرعي (ج.م)', 'حالة البضاعة', 'سبب الإرجاع', 'تاريخ التسجيل']
  },
  {
    name: 'StockMovements',
    headers: ['معرف الحركة', 'نوع الحركة المخزنية', 'معرف الصنف', 'كود الصنف', 'اسم الصنف', 'الباركود', 'الكمية المحركة', 'الرصيد السابق', 'الرصيد الجديد', 'تكلفة الوحدة (ج.م)', 'رقم المستند / الإذن', 'الطرف المتعامل', 'ملاحظات الحركة', 'المسؤول المنفذ', 'تاريخ ووقت الحركة']
  },
  {
    name: 'Users',
    headers: ['معرف المستخدم', 'اسم المستخدم', 'البريد الإلكتروني', 'الاسم بالكامل', 'الدور والصلاحية', 'حالة الحساب', 'تاريخ الإنشاء', 'آخر تسجيل دخول']
  },
  {
    name: 'Settings',
    headers: ['مفتاح الإعداد', 'القيمة', 'تاريخ التحديث']
  },
  {
    name: 'AuditLogs',
    headers: ['معرف السجل', 'نوع العملية', 'العنصر المستهدف', 'معرف العنصر', 'القائم بالعملية', 'تاريخ ووقت العملية', 'تفاصيل وبيانات العملية']
  }
];

export interface WorkspaceConfig {
  spreadsheetId?: string;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  rootFolderId?: string;
  rootFolderUrl?: string;
  subfolders?: Record<string, WorkspaceFolderInfo>;
  userEmail?: string;
  userName?: string;
  lastSyncTimestamp?: string;
  lastBackupTimestamp?: string;
  lastBackupId?: string;
  lastBackupName?: string;
  lastBackupUrl?: string;
}

export class WorkspaceService {
  private config: WorkspaceConfig = {};
  private activeToken: string | null = null;
  private tokenSetAt: number | null = null;
  private isSyncing = false;
  private syncQueue: Promise<any> = Promise.resolve();
  private syncRequested = false;
  private syncScheduled = false;
  private cloudWriteQueue: Promise<unknown> = Promise.resolve();
  private lastSyncError: string | undefined;

  /**
   * Google OAuth access tokens are short-lived (roughly one hour). Treat a token
   * as stale slightly earlier so the UI can ask the admin to reconnect before an
   * upload or backup fails halfway through.
   */
  private static readonly TOKEN_TTL_MS = 55 * 60 * 1000;

  constructor() {
    this.loadConfig();
  }

  private loadConfig(): void {
    if (fs.existsSync(WORKSPACE_CONFIG_FILE)) {
      try {
        const raw = fs.readFileSync(WORKSPACE_CONFIG_FILE, 'utf-8');
        this.config = JSON.parse(raw);
      } catch (e) {
        console.error('Failed to read workspace-config.json:', e);
        this.config = {};
      }
    }
  }

  private saveConfig(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(WORKSPACE_CONFIG_FILE, JSON.stringify(this.config, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to save workspace config:', e);
      throw new Error('تعذّر حفظ إعدادات Google Drive على الخادم. تحقق من مساحة التخزين وصلاحيات الكتابة ثم أعد المحاولة.');
    }
  }

  public setActiveToken(token: string, userEmail?: string, userName?: string): void {
    if (token) {
      if (token !== this.activeToken) this.tokenSetAt = Date.now();
      this.activeToken = token;
      if (userEmail) this.config.userEmail = userEmail;
      if (userName) this.config.userName = userName;
      this.saveConfig();
    }
  }

  public getActiveToken(): string | null {
    return this.hasFreshToken() ? this.activeToken : null;
  }

  /** Drop the in-memory OAuth token without deleting the persisted Drive configuration. */
  public clearActiveToken(): void {
    this.activeToken = null;
    this.tokenSetAt = null;
  }

  private hasFreshToken(): boolean {
    if (!this.activeToken || !this.tokenSetAt) return false;
    return Date.now() - this.tokenSetAt < WorkspaceService.TOKEN_TTL_MS;
  }

  /**
   * Helper to perform authenticated Google API fetch
   */
  private async apiFetch(url: string, options: RequestInit = {}, token?: string): Promise<any> {
    const bearer = token || this.getActiveToken();
    if (!bearer) {
      throw new Error('Google OAuth access token is required. Please authenticate with Google first.');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${bearer}`,
      Accept: 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      if (res.status === 401) this.clearActiveToken();
      const errorText = await res.text();
      let parsedMessage = errorText;
      try {
        const errJson = JSON.parse(errorText);
        parsedMessage = errJson.error?.message || errorText;
      } catch {}
      throw Object.assign(new Error(`Google API Error (${res.status}): ${parsedMessage}`), { status: res.status });
    }

    if (res.status === 204) return null;
    return res.json();
  }

  /**
   * Find or create folder in Google Drive
   */
  private async getOrCreateFolder(name: string, parentId?: string, token?: string): Promise<{ id: string; url: string }> {
    let q = `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    if (parentId) {
      q += ` and '${parentId}' in parents`;
    }

    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)`;
    const searchRes = await this.apiFetch(searchUrl, {}, token);

    if (searchRes.files && searchRes.files.length > 0) {
      const folder = searchRes.files[0];
      return { id: folder.id, url: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}` };
    }

    // Create folder
    const createBody: any = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentId) {
      createBody.parents = [parentId];
    }

    const createRes = await this.apiFetch(
      'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
      {
        method: 'POST',
        body: JSON.stringify(createBody),
      },
      token
    );

    return {
      id: createRes.id,
      url: createRes.webViewLink || `https://drive.google.com/drive/folders/${createRes.id}`,
    };
  }

  /**
   * Confirm a persisted folder still exists before reusing it.
   */
  private async getExistingFolder(folderId: string, token: string, parentId?: string): Promise<{ id: string; url: string } | null> {
    try {
      const folder = await this.apiFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,parents,webViewLink,trashed`,
        {},
        token
      );
      if (!folder || folder.trashed || folder.mimeType !== 'application/vnd.google-apps.folder') return null;
      if (parentId && !folder.parents?.includes(parentId)) return null;
      return {
        id: folder.id,
        url: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
      };
    } catch (error: any) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Initialize Drive Folder structure and Google Spreadsheet database
   */
  public async initializeWorkspace(token: string, userEmail?: string, userName?: string): Promise<GoogleWorkspaceStatus> {
    this.setActiveToken(token, userEmail, userName);

    // 1. Root Folder: reuse the persisted folder when possible so repeated
    //    connections never create duplicate "Inventory Management System" folders.
    const existingRoot = this.config.rootFolderId
      ? await this.getExistingFolder(this.config.rootFolderId, token)
      : null;
    const rootFolder = existingRoot || await this.getOrCreateFolder('Inventory Management System', undefined, token);
    this.config.rootFolderId = rootFolder.id;
    this.config.rootFolderUrl = rootFolder.url;

    // 2. Subfolders: Database, Backups, Exports, Reports, Attachments
    const subfolderNames = ['Database', 'Backups', 'Exports', 'Reports', 'Attachments'];
    const subfolders: Record<string, WorkspaceFolderInfo> = {};

    for (const subName of subfolderNames) {
      const persisted = this.config.subfolders?.[subName]?.id;
      const existing = persisted ? await this.getExistingFolder(persisted, token, rootFolder.id) : null;
      const folder = existing || await this.getOrCreateFolder(subName, rootFolder.id, token);
      subfolders[subName] = {
        id: folder.id,
        name: subName,
        url: folder.url,
      };
    }
    this.config.subfolders = subfolders;

    // 3. Google Spreadsheet: "Inventory Management System - Database"
    const databaseFolderId = subfolders['Database'].id;
    let spreadsheetId = this.config.spreadsheetId;
    let spreadsheetUrl = this.config.spreadsheetUrl;

    if (spreadsheetId) {
      // Verify existing spreadsheet
      try {
        const check = await this.apiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title`,
          {},
          token
        );
        spreadsheetUrl = check.spreadsheetUrl;
      } catch (error: any) {
        if (error.status !== 404) throw error;
        spreadsheetId = undefined;
      }
    }

    if (!spreadsheetId) {
      // Search inside Database folder
      const q = `name='Inventory Management System - Database' and '${databaseFolderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
      const searchRes = await this.apiFetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)`,
        {},
        token
      );

      if (searchRes.files && searchRes.files.length > 0) {
        spreadsheetId = searchRes.files[0].id;
        spreadsheetUrl = searchRes.files[0].webViewLink;
      } else {
        // Create new spreadsheet
        const newSheet = await this.apiFetch(
          'https://sheets.googleapis.com/v4/spreadsheets',
          {
            method: 'POST',
            body: JSON.stringify({
              properties: {
                title: 'Inventory Management System - Database',
                locale: 'ar_EG',
              },
              sheets: REQUIRED_SHEETS.map(s => ({
                properties: {
                  title: s.name,
                  gridProperties: {
                    rowCount: 1000,
                    columnCount: s.headers.length + 2,
                    frozenRowCount: 1,
                  },
                },
              })),
            }),
          },
          token
        );

        spreadsheetId = newSheet.spreadsheetId;
        spreadsheetUrl = newSheet.spreadsheetUrl;

        // Move into Database folder
        try {
          await this.apiFetch(
            `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?addParents=${databaseFolderId}&enforceSingleParent=true`,
            { method: 'PATCH' },
            token
          );
        } catch (err) {
          console.warn('Could not move spreadsheet to Database folder:', err);
        }

        if (!spreadsheetId) {
          throw new Error('فشل إنشاء جدول بيانات Google Sheets');
        }

        // Initialize header rows with styling
        await this.initializeSheetHeaders(spreadsheetId, token);

        // Sync initial data into sheets
        await this.pushLocalDataToSheets(spreadsheetId, token);
      }
    } else {
      // Ensure all 14 worksheets and headers exist in the existing spreadsheet
      await this.ensureAllSheetsExist(spreadsheetId, token);
    }

    this.config.spreadsheetId = spreadsheetId;
    this.config.spreadsheetName = 'Inventory Management System - Database';
    this.config.spreadsheetUrl = spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
    this.config.lastSyncTimestamp = new Date().toISOString();
    this.saveConfig();

    return this.getStatus();
  }

  /**
   * Ensure all 14 required worksheets exist without overwriting user data
   */
  private async ensureAllSheetsExist(spreadsheetId: string, token: string): Promise<void> {
    const meta = await this.apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
      {},
      token
    );

    const existingNames = new Set((meta.sheets || []).map((s: any) => s.properties.title));
    const requests: any[] = [];

    for (const reqSheet of REQUIRED_SHEETS) {
      if (!existingNames.has(reqSheet.name)) {
        requests.push({
          addSheet: {
            properties: {
              title: reqSheet.name,
              gridProperties: {
                rowCount: 1000,
                columnCount: reqSheet.headers.length + 2,
                frozenRowCount: 1,
              },
            },
          },
        });
      }
    }

    if (requests.length > 0) {
      await this.apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({ requests }),
        },
        token
      );
    }

    // Set headers for all sheets if row 1 is empty
    await this.initializeSheetHeaders(spreadsheetId, token);
  }

  /**
   * Write header rows to all 14 sheets
   */
  private async initializeSheetHeaders(spreadsheetId: string, token: string): Promise<void> {
    const dataUpdates = REQUIRED_SHEETS.map(s => ({
      range: `${s.name}!A1:${getColumnLetter(s.headers.length)}1`,
      values: [s.headers],
    }));

    await this.apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataUpdates,
        }),
      },
      token
    );
  }

  /**
   * Push current repository data into the Google Sheets database
   */
  public async pushLocalDataToSheets(spreadsheetId?: string, token?: string): Promise<{ success: boolean; error?: string }> {
    const run = async () => {
      this.isSyncing = true;
      try {
        const result = await this.performSheetSync(spreadsheetId, token);
        this.lastSyncError = result.success ? undefined : result.error;
        return result;
      } finally { this.isSyncing = false; }
    };
    const operation = this.cloudWriteQueue.then(run, run);
    this.cloudWriteQueue = operation;
    return operation;
  }

  private async performSheetSync(spreadsheetId?: string, token?: string): Promise<{ success: boolean; error?: string }> {
    const sheetId = spreadsheetId || this.config.spreadsheetId;
    const bearer = token || this.getActiveToken();
    if (!sheetId || !bearer) {
      return { success: false, error: 'لم يتم ربط Google Sheets بعد' };
    }

    try {
      const fullData = InventoryRepository.getFullData();
      const users = UserService.getAllUsers();

      // 1. Products
      const productRows = fullData.products.map(p => [
        p.id, p.code, p.barcode, p.name, p.brand, p.category, p.unit, p.piecesPerCarton || 1,
        p.quantity, p.damagedQuantity || 0, p.minStockLimit, p.costPrice, p.salePrice, p.wholesalePrice || p.salePrice,
        p.location || '', p.supplierId || '', p.supplierName || '', p.expiryDate || '', p.batchNumber || '',
        p.status, p.createdAt || '', p.updatedAt || '', p.isArchived === true, p.archivedAt || ''
      ]);

      // 2. Categories
      const categories = Array.from(new Set(fullData.products.map(p => p.category))).map((cat, i) => [
        `CAT-${String(i + 1).padStart(3, '0')}`, cat, `قسم ${cat}`, new Date().toISOString()
      ]);

      // 3. Companies
      const companyRows = (fullData.companies || []).map(c => [
        c.id, c.name, c.code || '', c.type || '', c.country || '', c.notes || '', c.active !== false, c.createdAt || ''
      ]);

      // 4. Suppliers
      const supplierRows = fullData.suppliers.map(s => [
        s.id, s.name, s.contactPerson || '', s.phone || '', s.city || '', (s.categories || []).join('، '),
        s.totalSuppliedCount || 0, s.notes || '', new Date().toISOString()
      ]);

      // 5. Customers (Seed prominent retail / hypermarket customers)
      const customerRows = [
        ['CUST-01', 'هايبر وان الشيخ زايد', '0100000001', 'الجيزة', 'سوبرماركت / هايبر', 'عميل جملة رئيسي', '2026-01-01T00:00:00.000Z'],
        ['CUST-02', 'سعودي ماركت المهندسين', '0100000002', 'القاهرة', 'سوبرماركت', 'حساب آجل 30 يوم', '2026-01-01T00:00:00.000Z'],
        ['CUST-03', 'كارفور المعادي سيتي سنتر', '0100000003', 'القاهرة', 'هايبرماركت', 'طلبيات أسبوعية', '2026-01-01T00:00:00.000Z'],
        ['CUST-04', 'أولاد رجب مدينة نصر', '0100000004', 'القاهرة', 'سلسلة تجزئة', 'عميل منتظم', '2026-01-01T00:00:00.000Z'],
        ['CUST-05', 'خير زمان الدقي', '0100000005', 'الجيزة', 'سوبرماركت', 'تسليم مباشر', '2026-01-01T00:00:00.000Z'],
      ];

      // 6. Purchases (Derived from stock_in movements)
      const stockInMovements = fullData.movements.filter(m => m.type === 'stock_in');
      const purchaseRows = stockInMovements.map(m => [
        `PO-${m.id.slice(-6)}`, m.reference || m.id, '', m.party || 'مورد عام', m.timestamp,
        (m.quantity * (m.unitCost || 0)), 'مكتمل', m.notes || '', m.performedBy, m.timestamp
      ]);

      // 7. Sales (Derived from stock_out movements)
      const stockOutMovements = fullData.movements.filter(m => m.type === 'stock_out');
      const salesRows = stockOutMovements.map(m => [
        `INV-${m.id.slice(-6)}`, m.reference || m.id, m.party || 'عميل نقدي', m.timestamp,
        (m.quantity * (m.unitCost || 0)), 'مدفوع', 'آجل / نقدي', m.performedBy, m.timestamp
      ]);

      const paymentRows = (fullData.paymentVouchers || []).map(v => [
        v.id, v.voucherNumber, v.direction, v.partyType, v.partyId || '', v.partyName,
        v.linkedInvoiceNumber || 'FIFO عام', v.amount, v.allocatedAmount, v.unallocatedAmount,
        v.balanceBefore, v.balanceAfter, v.paymentMethod, v.performedBy, v.date,
      ]);

      // 8. SaleItems
      const saleItemRows = stockOutMovements.map(m => [
        `ITEM-${m.id.slice(-6)}`, `INV-${m.id.slice(-6)}`, m.productId, m.productName,
        m.quantity, m.unitCost || 0, (m.quantity * (m.unitCost || 0)), m.timestamp
      ]);

      // 9. Returns
      const returnRows = fullData.returns.map(r => [
        r.id, r.direction, r.productId, r.productName, r.barcode || '', r.quantity, r.unit,
        r.reason, r.disposition || 'resaleable', r.party, r.originalReference || '', r.performedBy, r.timestamp, r.status
      ]);

      // 10. ReturnItems
      const returnItemRows = fullData.returns.map(r => [
        `RET-ITEM-${r.id.slice(-6)}`, r.id, r.productId, r.productName, r.quantity, 0, 0,
        r.disposition || 'resaleable', r.reason, r.timestamp
      ]);

      // 11. StockMovements
      const movementRows = fullData.movements.map(m => [
        m.id, m.type, m.productId, m.productCode, m.productName, m.barcode || '',
        m.quantity, m.previousStock, m.newStock, m.unitCost || 0, m.reference, m.party,
        m.notes || '', m.performedBy, m.timestamp
      ]);

      // 12. Users
      const userRows = users.map(u => [
        u.id, u.username, u.email, u.fullName, u.role, u.status, u.createdAt, u.lastLoginAt || ''
      ]);

      // 13. Settings
      const settingsRows = [
        ['storeName', fullData.storeName || 'مخازن V-Inventory', new Date().toISOString()],
        ['currency', fullData.currency || 'ج.م', new Date().toISOString()],
        ['storageMode', 'Google Workspace (Drive + Sheets)', new Date().toISOString()],
        ['version', '2.0.0-fmcg', new Date().toISOString()],
      ];

      // 14. AuditLogs
      const auditRows = [
        ['LOG-001', 'SYSTEM_INIT', 'DATABASE', sheetId, 'SYSTEM', new Date().toISOString(), `تم تهيئة جداول البيانات السحابية (${REQUIRED_SHEETS.length}) ورقة عمل بنجاح`]
      ];

      // Ensure row 1 in each worksheet has the Arabic column headers
      const headerUpdates = REQUIRED_SHEETS.map(s => ({
        range: `${s.name}!A1:${getColumnLetter(s.headers.length)}1`,
        values: [s.headers],
      }));

      // Batch update data
      const dataUpdates = [
        ...headerUpdates,
        { range: 'Products!A2', values: productRows },
        { range: 'Categories!A2', values: categories },
        { range: 'Companies!A2', values: companyRows },
        { range: 'Suppliers!A2', values: supplierRows },
        { range: 'Customers!A2', values: customerRows },
        { range: 'Purchases!A2', values: purchaseRows },
        { range: 'Sales!A2', values: salesRows },
        { range: 'PaymentVouchers!A2', values: paymentRows },
        { range: 'SaleItems!A2', values: saleItemRows },
        { range: 'Returns!A2', values: returnRows },
        { range: 'ReturnItems!A2', values: returnItemRows },
        { range: 'StockMovements!A2', values: movementRows },
        { range: 'Users!A2', values: userRows },
        { range: 'Settings!A2', values: settingsRows },
        { range: 'AuditLogs!A2', values: auditRows },
      ].filter(d => d.values.length > 0);

      // Resolve worksheet IDs, then replace values atomically. Google validates
      // every request before applying this batch, so failures retain old data.
      const metadata = await this.apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties`, {}, bearer
      );
      const requests: any[] = [];
      for (const sheet of REQUIRED_SHEETS) {
        const properties = metadata.sheets?.find((entry: any) => entry.properties.title === sheet.name)?.properties;
        if (!properties) throw new Error(`ورقة البيانات مفقودة: ${sheet.name}`);
        const body = dataUpdates.find(update => update.range === `${sheet.name}!A2`);
        const values = [sheet.headers, ...(body?.values || [])];
        const rowCount = properties.gridProperties?.rowCount || 1000;
        if (values.length > rowCount) requests.push({ appendDimension: {
          sheetId: properties.sheetId, dimension: 'ROWS', length: values.length - rowCount,
        }});
        requests.push({ updateCells: {
          range: { sheetId: properties.sheetId, startRowIndex: 0, startColumnIndex: 0 },
          rows: values.map(row => ({ values: row.map(value => ({ userEnteredValue:
            typeof value === 'number' && Number.isFinite(value) ? { numberValue: value }
              : typeof value === 'boolean' ? { boolValue: value }
              : { stringValue: value == null ? '' : String(value) },
          })) })),
          fields: 'userEnteredValue',
        }});
      }
      await this.apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,
        { method: 'POST', body: JSON.stringify({ requests }) }, bearer
      );

      this.config.lastSyncTimestamp = new Date().toISOString();
      this.saveConfig();

      return { success: true };
    } catch (err: any) {
      console.error('Failed to push local data to Google Sheets:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Safe asynchronous sync to Google Sheets (debounced write queue)
   */
  public triggerAsyncSync(): void {
    if (!this.config.spreadsheetId || !this.getActiveToken()) return;
    this.syncRequested = true;
    if (this.syncScheduled) return;
    this.syncScheduled = true;
    this.syncQueue = this.syncQueue.then(async () => {
      try {
        while (this.syncRequested) {
          this.syncRequested = false;
          const result = await this.pushLocalDataToSheets();
          if (!result.success) console.error('Background Google Sheets sync failed:', result.error);
        }
      } catch (error) {
        this.lastSyncError = 'تعذّر مزامنة البيانات مع Google Drive';
        console.error('Background Google Sheets sync failed:', error);
      } finally { this.syncScheduled = false; }
    });
  }

  /**
   * Create snapshot backup on Google Drive
   */
  public async createDriveBackup(token?: string, notes?: string): Promise<{ success: boolean; backupUrl?: string; backupName?: string; error?: string }> {
    const bearer = token || this.getActiveToken();
    const spreadsheetId = this.config.spreadsheetId;
    const backupsFolderId = this.config.subfolders?.['Backups']?.id;

    if (!bearer || !spreadsheetId || !backupsFolderId) {
      return { success: false, error: 'لا يمكن عمل النسخة الاحتياطية. يرجى التأكد من ربط Google Sheets و Drive أولاً.' };
    }

    try {
      const timestamp = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
      const backupTitle = `نسخة احتياطية - مخازن V-Inventory - ${timestamp}`;

      // 1. Copy the spreadsheet directly into the Backups folder
      const copyRes = await this.apiFetch(
        `https://www.googleapis.com/drive/v3/files/${spreadsheetId}/copy?fields=id,name,webViewLink`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: backupTitle,
            parents: [backupsFolderId],
          }),
        },
        bearer
      );

      // 2. Also save a formatted JSON snapshot file in Backups
      try {
        const fullData = InventoryRepository.getFullData();
        const jsonContent = JSON.stringify(fullData, null, 2);
        await this.uploadFileToDrive(
          `${backupTitle}.json`,
          'application/json',
          jsonContent,
          backupsFolderId,
          bearer
        );
      } catch (jsonErr) {
        throw new Error(`تعذّر حفظ ملف بيانات النسخة الاحتياطية: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`);
      }

      this.config.lastBackupTimestamp = new Date().toISOString();
      this.config.lastBackupId = copyRes.id;
      this.config.lastBackupName = backupTitle;
      this.config.lastBackupUrl = copyRes.webViewLink;
      this.saveConfig();

      // Record Audit Log in memory
      InventoryRepository.recordAuditLog(
        'CREATE_BACKUP',
        'GOOGLE_DRIVE',
        copyRes.id,
        this.config.userEmail || 'Admin',
        `تم إنشاء نسخة احتياطية سحابية على Google Drive: ${backupTitle}`
      );

      return {
        success: true,
        backupUrl: copyRes.webViewLink,
        backupName: backupTitle,
      };
    } catch (err: any) {
      console.error('Drive backup failed:', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Upload file to a specific Drive folder
   */
  public async uploadFileToDrive(
    fileName: string,
    mimeType: string,
    content: string,
    targetFolderId?: string,
    token?: string
  ): Promise<{ id: string; url: string }> {
    const bearer = token || this.getActiveToken();
    if (!bearer) throw new Error('Missing OAuth token');

    const folderId = targetFolderId || this.config.subfolders?.['Exports']?.id || this.config.rootFolderId;

    const boundary = '-------314159265358979323846';
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const metadata: any = {
      name: fileName,
      mimeType,
    };
    if (folderId) {
      metadata.parents = [folderId];
    }

    const multipartRequestBody =
      delimiter +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) +
      delimiter +
      `Content-Type: ${mimeType}\r\n\r\n` +
      content +
      closeDelimiter;

    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartRequestBody,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Upload error: ${err}`);
    }

    const file = await res.json();
    return {
      id: file.id,
      url: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    };
  }

  /**
   * Get current Workspace status
   */
  public async getStatus(): Promise<GoogleWorkspaceStatus> {
    const isConfigured = Boolean(this.config.spreadsheetId && this.config.rootFolderId);
    let tokenIsFresh = this.hasFreshToken();
    let backupsFolderReady = Boolean(this.config.subfolders?.['Backups']?.id);
    let attachmentsFolderReady = Boolean(this.config.subfolders?.['Attachments']?.id);
    let sheetsInfo: WorkspaceSheetInfo[] = [];

    if (this.config.spreadsheetId && tokenIsFresh) {
      try {
        const meta = await this.apiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${this.config.spreadsheetId}?fields=sheets.properties`,
          {},
          this.activeToken || undefined
        );

        sheetsInfo = (meta.sheets || []).map((s: any) => ({
          name: s.properties.title,
          rowCount: s.properties.gridProperties?.rowCount || 0,
          columnsCount: s.properties.gridProperties?.columnCount || 0,
          status: 'synced',
          lastUpdated: this.config.lastSyncTimestamp,
        }));
      } catch {
        tokenIsFresh = false;
        sheetsInfo = REQUIRED_SHEETS.map(s => ({
          name: s.name,
          rowCount: 0,
          status: 'pending',
        }));
      }
    } else {
      sheetsInfo = REQUIRED_SHEETS.map(s => ({
        name: s.name,
        rowCount: 0,
        status: isConfigured ? 'synced' : 'pending',
      }));
    }

    if (tokenIsFresh) {
      try {
        const token = this.getActiveToken()!;
        const [backups, attachments] = await Promise.all([
          this.config.subfolders?.['Backups']?.id
            ? this.getExistingFolder(this.config.subfolders.Backups.id, token, this.config.rootFolderId)
            : null,
          this.config.subfolders?.['Attachments']?.id
            ? this.getExistingFolder(this.config.subfolders.Attachments.id, token, this.config.rootFolderId)
            : null,
        ]);
        backupsFolderReady = Boolean(backups);
        attachmentsFolderReady = Boolean(attachments);
      } catch {
        tokenIsFresh = false;
        backupsFolderReady = false;
        attachmentsFolderReady = false;
      }
    }

    return {
      connected: isConfigured && tokenIsFresh,
      lastSyncError: this.lastSyncError,
      syncInProgress: this.isSyncing,
      configured: isConfigured,
      needsReauth: isConfigured && !tokenIsFresh,
      backupsFolderReady,
      attachmentsFolderReady,
      authenticatedWithGoogle: tokenIsFresh,
      userEmail: this.config.userEmail,
      userName: this.config.userName,
      spreadsheetId: this.config.spreadsheetId,
      spreadsheetName: this.config.spreadsheetName || 'Inventory Management System - Database',
      spreadsheetUrl: this.config.spreadsheetUrl,
      driveFolderId: this.config.rootFolderId,
      driveFolderUrl: this.config.rootFolderUrl,
      subfolders: this.config.subfolders,
      sheets: sheetsInfo,
      lastSyncTimestamp: this.config.lastSyncTimestamp,
      lastBackupTimestamp: this.config.lastBackupTimestamp,
      lastBackupId: this.config.lastBackupId,
      lastBackupName: this.config.lastBackupName,
      lastBackupUrl: this.config.lastBackupUrl,
      storageMode: isConfigured ? 'google_workspace' : 'local_json',
      message: isConfigured && tokenIsFresh
        ? 'Google Drive و Google Sheets متصلان وجاهزان للمزامنة والنسخ الاحتياطي.'
        : isConfigured
          ? 'إعدادات Google Drive محفوظة، لكن جلسة Google تحتاج إلى إعادة ربط لتتمكن من المزامنة والنسخ الاحتياطي.'
          : 'يعمل النظام حالياً بقاعدة البيانات المحلية. اربط Google Drive لتفعيل المزامنة والنسخ الاحتياطي.',
      details: [
        isConfigured ? 'مجلدات Drive محفوظة ولا تُنشأ نسخ مكررة عند إعادة الربط.' : 'لم يتم تهيئة مجلدات Drive بعد.',
        this.config.subfolders?.['Backups']?.id ? 'مجلد النسخ الاحتياطي جاهز.' : 'مجلد النسخ الاحتياطي غير مهيأ.',
        this.config.subfolders?.['Attachments']?.id ? 'مجلد المرفقات جاهز.' : 'مجلد المرفقات غير مهيأ.',
      ],
    };
  }
}

export const workspaceService = new WorkspaceService();
