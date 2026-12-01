/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppUser, UserRole, UserStatus } from '../src/types/inventory';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  salt: string;
  hash: string;
  invitationToken?: string;
  invitationExpiresAt?: number;
  createdAt: string;
  lastLoginAt?: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  createdAt: number;
  expiresAt: number;
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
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

// -------------------------------------------------------------
// USER STORE
// -------------------------------------------------------------
let usersCache: Map<string, UserRecord> = new Map();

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

function saveUsers(): void {
  try {
    const list = Array.from(usersCache.values());
    atomicWriteFileSync(USERS_FILE, JSON.stringify(list, null, 2));
  } catch (err) {
    console.error('Failed to save users:', err);
  }
}

export function resetUsersToDefault(): void {
  usersCache.clear();
  activeSessions.clear();
  loginAttempts.clear();
  if (fs.existsSync(USERS_FILE)) {
    try {
      fs.unlinkSync(USERS_FILE);
    } catch {
      // ignore
    }
  }
  if (fs.existsSync(SESSIONS_FILE)) {
    try {
      atomicWriteFileSync(SESSIONS_FILE, JSON.stringify([], null, 2));
    } catch {
      // ignore
    }
  }
  initUsers();
}

export function initUsers(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(USERS_FILE)) {
    try {
      const data: UserRecord[] = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
      usersCache = new Map(data.map(u => [u.id, u]));
      if (usersCache.size > 0) return;
    } catch (err) {
      console.warn('Error reading users file, re-initializing defaults:', err);
    }
  }

  // Initial Seed
  const envAdminUser = process.env.ADMIN_USERNAME || 'admin';
  if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) throw new Error('ADMIN_PASSWORD is required when initializing a production installation');
  const envAdminPass = process.env.ADMIN_PASSWORD || 'Admin@FMCG2026!';

  const adminSalt = crypto.randomBytes(16).toString('hex');
  const adminHash = hashPassword(envAdminPass, adminSalt);

  const viewerSalt = crypto.randomBytes(16).toString('hex');
  const viewerHash = hashPassword(process.env.VIEWER_PASSWORD || (process.env.NODE_ENV === 'production' ? crypto.randomBytes(24).toString('base64url') : 'Viewer@2026!'), viewerSalt);

  const defaultAdmin: UserRecord = {
    id: 'USR-ADMIN-01',
    username: envAdminUser,
    email: 'admin@vinventory.eg',
    fullName: 'المهندس وائل بهنسي',
    role: 'admin',
    status: 'active',
    salt: adminSalt,
    hash: adminHash,
    createdAt: new Date().toISOString(),
  };

  const defaultViewer: UserRecord = {
    id: 'USR-VIEWER-01',
    username: 'viewer',
    email: 'viewer@vinventory.eg',
    fullName: 'المشاهد الموظف',
    role: 'viewer',
    status: 'active',
    salt: viewerSalt,
    hash: viewerHash,
    createdAt: new Date().toISOString(),
  };

  usersCache.set(defaultAdmin.id, defaultAdmin);
  usersCache.set(defaultViewer.id, defaultViewer);
  saveUsers();
  console.log(`[AUTH] Seeded users: Admin (${defaultAdmin.username}) and Viewer (${defaultViewer.username})`);
}

// -------------------------------------------------------------
// SESSIONS MANAGEMENT
// -------------------------------------------------------------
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

function persistSessions(): void {
  try {
    const list = Array.from(activeSessions.values());
    atomicWriteFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2));
  } catch (err) {
    console.error('Failed to persist sessions:', err);
  }
}

loadSessions();

export function createSession(user: UserRecord): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days

  const session: SessionRecord = {
    token,
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    createdAt: now,
    expiresAt,
  };

  activeSessions.set(token, session);
  persistSessions();
  return token;
}

export function validateSession(token: string): { valid: boolean; user?: AppUser } {
  if (!token) return { valid: false };
  const session = activeSessions.get(token);
  if (!session) return { valid: false };

  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    persistSessions();
    return { valid: false };
  }

  // Cross-reference with current user record to verify account is still active and exists
  const user = usersCache.get(session.userId);
  if (!user || user.status !== 'active') {
    activeSessions.delete(token);
    persistSessions();
    return { valid: false };
  }

  return {
    valid: true,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
  };
}

export function invalidateSession(token: string): void {
  if (token && activeSessions.has(token)) {
    activeSessions.delete(token);
    persistSessions();
  }
}

export function invalidateUserSessions(userId: string): void {
  let changed = false;
  for (const [token, s] of activeSessions.entries()) {
    if (s.userId === userId) {
      activeSessions.delete(token);
      changed = true;
    }
  }
  if (changed) persistSessions();
}

// -------------------------------------------------------------
// RATE LIMITING
// -------------------------------------------------------------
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
// USER SERVICE OPERATIONS
// -------------------------------------------------------------
export const UserService = {
  authenticate(loginId: string, password: string): { success: boolean; user?: UserRecord; error?: string } {
    initUsers();
    const cleanId = loginId.trim().toLowerCase();

    // Match by username or email
    const user = Array.from(usersCache.values()).find(
      u => u.username.toLowerCase() === cleanId || u.email.toLowerCase() === cleanId
    );

    if (!user) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' };
    }

    if (user.status === 'deactivated') {
      return { success: false, error: 'تم تعطيل هذا الحساب. يرجى التواصل مع مدير النظام.' };
    }

    let isMatch = verifyPassword(password, user.salt, user.hash);
    if (!isMatch && typeof password === 'string' && password !== password.trim()) {
      isMatch = verifyPassword(password.trim(), user.salt, user.hash);
    }
    if (!isMatch) {
      return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' };
    }

    // Update last login
    user.lastLoginAt = new Date().toISOString();
    saveUsers();

    return { success: true, user };
  },

  getAllUsers(): AppUser[] {
    initUsers();
    return Array.from(usersCache.values()).map(u => ({
      id: u.id,
      username: u.username,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      status: u.status,
      invitationToken: u.invitationToken,
      invitationExpiresAt: u.invitationExpiresAt,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
    }));
  },

  inviteViewer(params: {
    fullName: string;
    email: string;
    username: string;
    temporaryPassword?: string;
  }): { success: boolean; user?: AppUser; invitationLink?: string; error?: string } {
    initUsers();
    const { fullName, email, username, temporaryPassword } = params;

    if (!fullName?.trim() || !email?.trim() || !username?.trim()) {
      return { success: false, error: 'جميع الحقول مطلوبة (الاسم الكامل، البريد الإلكتروني، واسم المستخدم)' };
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();

    // Check duplicate
    const existing = Array.from(usersCache.values()).find(
      u => u.username.toLowerCase() === cleanUsername || u.email.toLowerCase() === cleanEmail
    );
    if (existing) {
      return { success: false, error: 'اسم المستخدم أو البريد الإلكتروني مسجل بالفعل لمستخدم آخر' };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const initialPass = temporaryPassword?.trim() || crypto.randomBytes(18).toString('base64url');
    const hash = hashPassword(initialPass, salt);

    const invitationToken = crypto.randomBytes(24).toString('hex');
    const invitationExpiresAt = Date.now() + 48 * 60 * 60 * 1000; // 48 hours

    const newUser: UserRecord = {
      id: `USR-${Date.now().toString().slice(-6)}`,
      username: cleanUsername,
      email: cleanEmail,
      fullName: fullName.trim(),
      role: 'viewer',
      status: 'active',
      salt,
      hash,
      invitationToken,
      invitationExpiresAt,
      createdAt: new Date().toISOString(),
    };

    usersCache.set(newUser.id, newUser);
    saveUsers();

    const invitationLink = `/login?invite=${invitationToken}&user=${encodeURIComponent(newUser.username)}`;

    return {
      success: true,
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        fullName: newUser.fullName,
        role: newUser.role,
        status: newUser.status,
        invitationToken: newUser.invitationToken,
        invitationExpiresAt: newUser.invitationExpiresAt,
        createdAt: newUser.createdAt,
      },
      invitationLink,
    };
  },

  setUserStatus(userId: string, status: UserStatus): { success: boolean; error?: string } {
    initUsers();
    const user = usersCache.get(userId);
    if (!user) return { success: false, error: 'المستخدم غير موجود' };

    // Prevent deactivating the main admin
    if (user.role === 'admin' && status === 'deactivated') {
      const activeAdmins = Array.from(usersCache.values()).filter(
        u => u.role === 'admin' && u.status === 'active' && u.id !== userId
      );
      if (activeAdmins.length === 0) {
        return { success: false, error: 'لا يمكن تعطيل حساب مدير النظام الوحيد' };
      }
    }

    user.status = status;
    saveUsers();

    if (status === 'deactivated') {
      invalidateUserSessions(userId);
    }

    return { success: true };
  },

  resetPassword(userId: string, newPassword: string): { success: boolean; error?: string } {
    initUsers();
    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: 'كلمة المرور يجب ألا تقل عن 6 أحرف' };
    }

    const user = usersCache.get(userId);
    if (!user) return { success: false, error: 'المستخدم غير موجود' };

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(newPassword, salt);
    user.salt = salt;
    user.hash = hash;
    saveUsers();

    // Revoke previous sessions to force re-login with new password
    invalidateUserSessions(userId);

    return { success: true };
  },

  deleteUser(userId: string): { success: boolean; error?: string } {
    initUsers();
    const user = usersCache.get(userId);
    if (!user) return { success: false, error: 'المستخدم غير موجود' };

    if (user.role === 'admin') {
      return { success: false, error: 'لا يمكن حذف حساب مدير النظام الرئيسي' };
    }

    usersCache.delete(userId);
    saveUsers();
    invalidateUserSessions(userId);

    return { success: true };
  },
};
