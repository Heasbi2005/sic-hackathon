import { createInventoryRepository, emptyDatabase, INITIAL_COMPANIES, INITIAL_DELEGATES } from './inventoryRepository';
import type { DatabaseSchema } from './inventoryRepository';
export type { AuditLogRecord } from './inventoryRepository';
export { INITIAL_COMPANIES, INITIAL_DELEGATES } from './inventoryRepository';
import { isBatchSellable } from '../src/utils/financialEngine';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  Product,
  StockMovement,
  Supplier,
  InventoryReturn,
  InventoryStats,
  CompanyRecord,
  SalesDelegate,
  PurchaseInvoice,
  PurchaseInvoiceItem,
  StockOutInvoice,
  StockOutInvoiceItem,
  InventoryAuditRecord,
  InventoryAuditItem,
  AuditPeriodType,
} from '../src/types/inventory';
import {
  INITIAL_PRODUCTS,
  INITIAL_MOVEMENTS,
  INITIAL_SUPPLIERS,
  INITIAL_RETURNS,
} from '../src/data/initialData';
import {
  determineStockStatus,
  calculateCustomerReturn,
  validateStockOut,
} from '../src/utils/inventory';
import {
  calculateInvoiceTotals,
  calculateLineItem,
  calculatePreservedReturn,
  round2,
  generateInvoiceNumber,
} from '../src/utils/invoice';
import {
  calculatePackagePurchase,
  calculateDiscountCents,
  decimalToCents,
  centsToMoney,
} from '../src/utils/financialEngine';

// Directory and file paths
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'inventory-database.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const ADMIN_CONFIG_FILE = path.join(DATA_DIR, 'admin-auth.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Generate guaranteed unique IDs with timestamp and crypto entropy
export function generateUniqueEntityId(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex');
  return `${prefix}-${Date.now().toString().slice(-6)}-${rand}`;
}

// -------------------------------------------------------------
// SECURE AUTHENTICATION & PASSWORD HASHING (PBKDF2/scrypt)
// -------------------------------------------------------------
interface AdminCredentialRecord {
  username: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const computedHash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(
      Buffer.from(computedHash, 'hex'),
      Buffer.from(storedHash, 'hex')
    );
  } catch {
    return false;
  }
}

// Initialize Admin Credentials from ENV or default
export function initAdminCredentials(): AdminCredentialRecord {
  const envUsername = process.env.ADMIN_USERNAME || 'admin';
  const envPassword = process.env.ADMIN_PASSWORD || 'Admin@FMCG2026!';

  if (fs.existsSync(ADMIN_CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(ADMIN_CONFIG_FILE, 'utf-8'));
      if (data.username && data.hash && data.salt) {
        // If ENV password explicitly changed and doesn't match default, we can update or keep
        return data;
      }
    } catch {
      // fallback to re-init
    }
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(envPassword, salt);
  const record: AdminCredentialRecord = {
    username: envUsername,
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(ADMIN_CONFIG_FILE, JSON.stringify(record, null, 2), 'utf-8');
  return record;
}

// Brute-force rate limiting
const loginAttempts = new Map<string, { attempts: number; lockUntil: number }>();

export function checkRateLimit(ip: string): { allowed: boolean; remainingMinutes?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };

  if (entry.lockUntil > now) {
    const remainingMinutes = Math.ceil((entry.lockUntil - now) / 60000);
    return { allowed: false, remainingMinutes };
  }

  if (entry.lockUntil <= now && entry.attempts >= 5) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }

  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip) || { attempts: 0, lockUntil: 0 };
  entry.attempts += 1;
  if (entry.attempts >= 5) {
    entry.lockUntil = now + 15 * 60 * 1000; // Lock for 15 minutes
  }
  loginAttempts.set(ip, entry);
}

export function recordSuccessfulLogin(ip: string): void {
  loginAttempts.delete(ip);
}

// -------------------------------------------------------------
// SESSIONS MANAGEMENT (HttpOnly Cookie Sessions)
// -------------------------------------------------------------
interface SessionRecord {
  token: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

let activeSessions: Map<string, SessionRecord> = new Map();

function loadSessions(): void {
  if (fs.existsSync(SESSIONS_FILE)) {
    try {
      const list: SessionRecord[] = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8'));
      const now = Date.now();
      activeSessions = new Map(
        list.filter(s => s.expiresAt > now).map(s => [s.token, s])
      );
    } catch {
      activeSessions = new Map();
    }
  }
}

function atomicWriteFileSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const tempFile = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tempFile, content, 'utf-8');

  const maxAttempts = 10;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      fs.renameSync(tempFile, targetPath);
      return;
    } catch (err: any) {
      const isLockError = err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES');
      if (isLockError) {
        try {
          fs.copyFileSync(tempFile, targetPath);
          try { fs.unlinkSync(tempFile); } catch {}
          return;
        } catch {}
        if (attempt < maxAttempts - 1) {
          const pauseUntil = Date.now() + 10 * (attempt + 1);
          while (Date.now() < pauseUntil) {}
          continue;
        }
      }
      if (fs.existsSync(tempFile)) {
        try { fs.unlinkSync(tempFile); } catch {}
      }
      throw err;
    }
  }
}

function persistSessions(): void {
  try {
    const list = Array.from(activeSessions.values());
    atomicWriteFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2));
  } catch (err) {
    console.error('Failed to persist sessions:', err);
  }
}

loadSessions();

export function createSession(username: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days
  const session: SessionRecord = {
    token,
    username,
    createdAt: now,
    expiresAt,
  };
  activeSessions.set(token, session);
  persistSessions();
  return token;
}

export function validateSession(token: string): { valid: boolean; username?: string } {
  if (!token) return { valid: false };
  const session = activeSessions.get(token);
  if (!session) return { valid: false };

  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    persistSessions();
    return { valid: false };
  }

  return { valid: true, username: session.username };
}

export function invalidateSession(token: string): void {
  if (token && activeSessions.has(token)) {
    activeSessions.delete(token);
    persistSessions();
  }
}

// -------------------------------------------------------------
// REPOSITORY & DATA PERSISTENCE
// -------------------------------------------------------------
let dbCache: DatabaseSchema | null = null;
let writeQueue = Promise.resolve();

function loadDatabase(): DatabaseSchema {
  if (dbCache) return dbCache;

  if (fs.existsSync(DB_FILE)) {
    try {
      const content = fs.readFileSync(DB_FILE, 'utf-8');
      dbCache = JSON.parse(content);
      if (!dbCache || !['products','movements','returns','suppliers'].every(key => Array.isArray((dbCache as any)[key]))) throw new Error('Invalid inventory database structure');
      if (!Array.isArray(dbCache!.companies)) {
        dbCache!.companies = [];
      }
      if (!Array.isArray(dbCache!.delegates)) {
        dbCache!.delegates = [];
      }
      if (!Array.isArray(dbCache!.purchaseInvoices)) {
        dbCache!.purchaseInvoices = [];
      }
      if (!Array.isArray(dbCache!.stockOutInvoices)) {
        dbCache!.stockOutInvoices = [];
      }
      if (!Array.isArray(dbCache!.paymentVouchers)) {
        dbCache!.paymentVouchers = [];
      }
      if (!Array.isArray(dbCache!.inventoryAudits)) {
        dbCache!.inventoryAudits = [];
      }
      return dbCache!;
    } catch (err) {
      dbCache = null;
      console.error('Error reading database file:', err);
      throw new Error('تعذّر قراءة قاعدة البيانات. لم يتم استبدال بياناتك. تواصل مع مسؤول النظام لاستعادة نسخة احتياطية.');
    }
  }

  // Initial Seed
  dbCache = {
    products: INITIAL_PRODUCTS,
    movements: INITIAL_MOVEMENTS,
    returns: INITIAL_RETURNS,
    suppliers: INITIAL_SUPPLIERS,
    companies: INITIAL_COMPANIES,
    delegates: INITIAL_DELEGATES,
    purchaseInvoices: [],
    stockOutInvoices: [],
    paymentVouchers: [],
    inventoryAudits: [],
    storeName: 'مخازن V-Inventory — إدارة م/ وائل بهنسي',
    currency: 'ج.م',
    updatedAt: new Date().toISOString(),
  };

  saveDatabaseSync(dbCache);
  return dbCache;
}

function saveDatabaseSync(data: DatabaseSchema): void {
  try {
    atomicWriteFileSync(DB_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error('Failed saving database:', err);
    dbCache = null;
    throw new Error('تعذّر حفظ البيانات على الخادم. تحقق من مساحة التخزين وصلاحيات الكتابة ثم أعد المحاولة.');
  }
}

// Repository mutations are synchronous. Persist before returning success so
// API acknowledgements cannot outrun the durable JSON snapshot.
export function persistDatabaseAsync(): Promise<void> {
  if (dbCache) saveDatabaseSync(dbCache);
  return Promise.resolve();
}

// -------------------------------------------------------------
// PURCHASE UNIT RESOLUTION & TRANSACTION HELPERS
// -------------------------------------------------------------

let localRepository: ReturnType<typeof createInventoryRepository> | undefined;
const methodNames = Object.keys(createInventoryRepository(emptyDatabase()));
export const InventoryRepository = Object.fromEntries(methodNames.map(key=>[key, (...args: unknown[])=>{
  localRepository ??= createInventoryRepository(loadDatabase(), data=>{
    try { dbCache=data; saveDatabaseSync(data); }
    catch (error) { localRepository=undefined; throw error; }
  });
  return Reflect.apply(Reflect.get(localRepository,key),localRepository,args);
}])) as ReturnType<typeof createInventoryRepository>;
