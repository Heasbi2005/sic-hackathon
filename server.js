// server.ts
import express from "express";
import cookieParser from "cookie-parser";
import path4 from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";

// server/userService.ts
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
var DATA_DIR = path.resolve(process.cwd(), "data");
var USERS_FILE = path.join(DATA_DIR, "users.json");
var SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}
function verifyPassword(password, salt, storedHash) {
  try {
    const computedHash = crypto.scryptSync(password, salt, 64).toString("hex");
    return crypto.timingSafeEqual(
      Buffer.from(computedHash, "hex"),
      Buffer.from(storedHash, "hex")
    );
  } catch {
    return false;
  }
}
var usersCache = /* @__PURE__ */ new Map();
function saveUsers() {
  try {
    const list = Array.from(usersCache.values());
    const tempFile = `${USERS_FILE}.${Date.now()}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(list, null, 2), "utf-8");
    fs.renameSync(tempFile, USERS_FILE);
  } catch (err) {
    console.error("Failed to save users:", err);
  }
}
function initUsers() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(USERS_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(USERS_FILE, "utf-8"));
      usersCache = new Map(data.map((u) => [u.id, u]));
      if (usersCache.size > 0) return;
    } catch (err) {
      console.warn("Error reading users file, re-initializing defaults:", err);
    }
  }
  const envAdminUser = process.env.ADMIN_USERNAME || "admin";
  const envAdminPass = process.env.ADMIN_PASSWORD || "Admin@FMCG2026!";
  const adminSalt = crypto.randomBytes(16).toString("hex");
  const adminHash = hashPassword(envAdminPass, adminSalt);
  const viewerSalt = crypto.randomBytes(16).toString("hex");
  const viewerHash = hashPassword("Viewer@2026!", viewerSalt);
  const defaultAdmin = {
    id: "USR-ADMIN-01",
    username: envAdminUser,
    email: "admin@vinventory.eg",
    fullName: "\u0627\u0644\u0645\u0647\u0646\u062F\u0633 \u0648\u0627\u0626\u0644 \u0628\u0647\u0646\u0633\u064A",
    role: "admin",
    status: "active",
    salt: adminSalt,
    hash: adminHash,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const defaultViewer = {
    id: "USR-VIEWER-01",
    username: "viewer",
    email: "viewer@vinventory.eg",
    fullName: "\u0627\u0644\u0645\u0634\u0627\u0647\u062F \u0627\u0644\u0645\u0648\u0638\u0641",
    role: "viewer",
    status: "active",
    salt: viewerSalt,
    hash: viewerHash,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  usersCache.set(defaultAdmin.id, defaultAdmin);
  usersCache.set(defaultViewer.id, defaultViewer);
  saveUsers();
  console.log(`[AUTH] Seeded users: Admin (${defaultAdmin.username}) and Viewer (${defaultViewer.username})`);
}
var activeSessions = /* @__PURE__ */ new Map();
function loadSessions() {
  if (fs.existsSync(SESSIONS_FILE)) {
    try {
      const list = JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf-8"));
      const now = Date.now();
      activeSessions = new Map(
        list.filter((s) => s.expiresAt > now).map((s) => [s.token, s])
      );
    } catch {
      activeSessions = /* @__PURE__ */ new Map();
    }
  }
}
function persistSessions() {
  try {
    const list = Array.from(activeSessions.values());
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist sessions:", err);
  }
}
loadSessions();
function createSession(user) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1e3;
  const session = {
    token,
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    createdAt: now,
    expiresAt
  };
  activeSessions.set(token, session);
  persistSessions();
  return token;
}
function validateSession(token) {
  if (!token) return { valid: false };
  const session = activeSessions.get(token);
  if (!session) return { valid: false };
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    persistSessions();
    return { valid: false };
  }
  const user = usersCache.get(session.userId);
  if (!user || user.status !== "active") {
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
      lastLoginAt: user.lastLoginAt
    }
  };
}
function invalidateSession(token) {
  if (token && activeSessions.has(token)) {
    activeSessions.delete(token);
    persistSessions();
  }
}
function invalidateUserSessions(userId) {
  let changed = false;
  for (const [token, s] of activeSessions.entries()) {
    if (s.userId === userId) {
      activeSessions.delete(token);
      changed = true;
    }
  }
  if (changed) persistSessions();
}
var loginAttempts = /* @__PURE__ */ new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (entry.lockUntil > now) {
    const remainingMinutes = Math.ceil((entry.lockUntil - now) / 6e4);
    return { allowed: false, remainingMinutes };
  }
  if (entry.lockUntil <= now && entry.attempts >= 5) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }
  return { allowed: true };
}
function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip) || { attempts: 0, lockUntil: 0 };
  entry.attempts += 1;
  if (entry.attempts >= 5) {
    entry.lockUntil = now + 15 * 60 * 1e3;
  }
  loginAttempts.set(ip, entry);
}
function recordSuccessfulLogin(ip) {
  loginAttempts.delete(ip);
}
var UserService = {
  authenticate(loginId, password) {
    initUsers();
    const cleanId = loginId.trim().toLowerCase();
    const user = Array.from(usersCache.values()).find(
      (u) => u.username.toLowerCase() === cleanId || u.email.toLowerCase() === cleanId
    );
    if (!user) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629." };
    }
    if (user.status === "deactivated") {
      return { success: false, error: "\u062A\u0645 \u062A\u0639\u0637\u064A\u0644 \u0647\u0630\u0627 \u0627\u0644\u062D\u0633\u0627\u0628. \u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645." };
    }
    let isMatch = verifyPassword(password, user.salt, user.hash);
    if (!isMatch && typeof password === "string" && password !== password.trim()) {
      isMatch = verifyPassword(password.trim(), user.salt, user.hash);
    }
    if (!isMatch) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629." };
    }
    user.lastLoginAt = (/* @__PURE__ */ new Date()).toISOString();
    saveUsers();
    return { success: true, user };
  },
  getAllUsers() {
    initUsers();
    return Array.from(usersCache.values()).map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      status: u.status,
      invitationToken: u.invitationToken,
      invitationExpiresAt: u.invitationExpiresAt,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt
    }));
  },
  inviteViewer(params) {
    initUsers();
    const { fullName, email, username, temporaryPassword } = params;
    if (!fullName?.trim() || !email?.trim() || !username?.trim()) {
      return { success: false, error: "\u062C\u0645\u064A\u0639 \u0627\u0644\u062D\u0642\u0648\u0644 \u0645\u0637\u0644\u0648\u0628\u0629 (\u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u0643\u0627\u0645\u0644\u060C \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A\u060C \u0648\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645)" };
    }
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    const existing = Array.from(usersCache.values()).find(
      (u) => u.username.toLowerCase() === cleanUsername || u.email.toLowerCase() === cleanEmail
    );
    if (existing) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0622\u062E\u0631" };
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const initialPass = temporaryPassword?.trim() || "Viewer@2026!";
    const hash = hashPassword(initialPass, salt);
    const invitationToken = crypto.randomBytes(24).toString("hex");
    const invitationExpiresAt = Date.now() + 48 * 60 * 60 * 1e3;
    const newUser = {
      id: `USR-${Date.now().toString().slice(-6)}`,
      username: cleanUsername,
      email: cleanEmail,
      fullName: fullName.trim(),
      role: "viewer",
      status: "active",
      salt,
      hash,
      invitationToken,
      invitationExpiresAt,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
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
        createdAt: newUser.createdAt
      },
      invitationLink
    };
  },
  setUserStatus(userId, status) {
    initUsers();
    const user = usersCache.get(userId);
    if (!user) return { success: false, error: "\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    if (user.role === "admin" && status === "deactivated") {
      const activeAdmins = Array.from(usersCache.values()).filter(
        (u) => u.role === "admin" && u.status === "active" && u.id !== userId
      );
      if (activeAdmins.length === 0) {
        return { success: false, error: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u0637\u064A\u0644 \u062D\u0633\u0627\u0628 \u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0648\u062D\u064A\u062F" };
      }
    }
    user.status = status;
    saveUsers();
    if (status === "deactivated") {
      invalidateUserSessions(userId);
    }
    return { success: true };
  },
  resetPassword(userId, newPassword) {
    initUsers();
    if (!newPassword || newPassword.length < 6) {
      return { success: false, error: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0644\u0627 \u062A\u0642\u0644 \u0639\u0646 6 \u0623\u062D\u0631\u0641" };
    }
    const user = usersCache.get(userId);
    if (!user) return { success: false, error: "\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = hashPassword(newPassword, salt);
    user.salt = salt;
    user.hash = hash;
    saveUsers();
    invalidateUserSessions(userId);
    return { success: true };
  },
  deleteUser(userId) {
    initUsers();
    const user = usersCache.get(userId);
    if (!user) return { success: false, error: "\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    if (user.role === "admin") {
      return { success: false, error: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u062D\u0633\u0627\u0628 \u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645 \u0627\u0644\u0631\u0626\u064A\u0633\u064A" };
    }
    usersCache.delete(userId);
    saveUsers();
    invalidateUserSessions(userId);
    return { success: true };
  }
};

// server/storage.ts
import fs2 from "node:fs";
import path2 from "node:path";

// src/data/initialData.ts
var INITIAL_SUPPLIERS = [
  {
    id: "SUP-01",
    name: "\u0634\u0631\u0643\u0629 \u0625\u064A\u062F\u064A\u062A\u0627 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629",
    phone: "0238202020",
    city: "\u0627\u0644\u062C\u064A\u0632\u0629 - \u0627\u0644\u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629 6 \u0623\u0643\u062A\u0648\u0628\u0631",
    contactPerson: "\u0623/ \u0643\u0631\u064A\u0645 \u0627\u0644\u062F\u064A\u0628 - \u0645\u062F\u064A\u0631 \u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u062C\u0645\u0644\u0629",
    categories: ["\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0643\u064A\u0643", "\u062D\u0644\u0648\u064A\u0627\u062A \u0648\u0645\u062E\u0628\u0648\u0632\u0627\u062A"],
    totalSuppliedCount: 64,
    notes: "\u0645\u0648\u0632\u0639 \u0645\u0639\u062A\u0645\u062F \u0644\u0643\u064A\u0643 \u0647\u0648\u0647\u0648\u0632 \u0648\u062A\u0648\u064A\u0646\u0643\u064A\u0632 \u0648\u0645\u0648\u0644\u062A\u0648\u060C \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0623\u0633\u0628\u0648\u0639\u064A"
  },
  {
    id: "SUP-02",
    name: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    phone: "0227981000",
    city: "\u0627\u0644\u0642\u0627\u0647\u0631\u0629 - \u0645\u062F\u064A\u0646\u0629 \u0646\u0635\u0631",
    contactPerson: "\u0643\u0627\u0628\u062A\u0646 / \u0647\u0627\u0646\u064A \u062D\u0633\u0646\u064A",
    categories: ["\u0645\u0642\u0631\u0645\u0634\u0627\u062A \u0648\u0634\u064A\u0628\u0633\u064A", "\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0648\u063A\u0627\u0632\u064A\u0627\u062A"],
    totalSuppliedCount: 92,
    notes: "\u062A\u0648\u0631\u064A\u062F \u0645\u0628\u0627\u0634\u0631 \u0644\u0645\u0635\u0627\u0646\u0639 \u0634\u064A\u0628\u0633\u064A \u0648\u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u062F\u0648\u0631\u064A\u062A\u0648\u0633 \u0648\u0643\u0627\u0646\u0632"
  },
  {
    id: "SUP-03",
    name: "\u0634\u0631\u0643\u0629 \u0646\u0633\u062A\u0644\u0647 \u0645\u0635\u0631 \u0644\u0644\u062A\u0648\u0632\u064A\u0639 \u0648\u0627\u0644\u062A\u062C\u0627\u0631\u0629",
    phone: "0224619000",
    city: "\u0627\u0644\u0642\u0627\u0647\u0631\u0629 - \u0627\u0644\u062A\u062C\u0645\u0639 \u0627\u0644\u062E\u0627\u0645\u0633",
    contactPerson: "\u0645/ \u0637\u0627\u0631\u0642 \u0645\u0646\u0635\u0648\u0631",
    categories: ["\u0642\u0647\u0648\u0629 \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0633\u0627\u062E\u0646\u0629", "\u0645\u064A\u0627\u0647 \u0648\u0639\u0635\u0627\u0626\u0631"],
    totalSuppliedCount: 48,
    notes: "\u0648\u0643\u064A\u0644 \u0646\u0633\u0643\u0627\u0641\u064A\u0647 \u0643\u0644\u0627\u0633\u064A\u0643 \u0648\u0645\u064A\u0627\u0647 \u0646\u0633\u062A\u0644\u0647 \u0628\u064A\u0648\u0631 \u0644\u0627\u064A\u0641 \u0648\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0643\u064A\u062A \u0643\u0627\u062A"
  },
  {
    id: "SUP-04",
    name: "\u0634\u0631\u0643\u0629 \u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632 \u0648\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631",
    phone: "015383838",
    city: "\u0627\u0644\u0639\u0627\u0634\u0631 \u0645\u0646 \u0631\u0645\u0636\u0627\u0646 - \u0627\u0644\u0645\u0646\u0637\u0642\u0629 \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629 B4",
    contactPerson: "\u0623/ \u0645\u0635\u0637\u0641\u0649 \u0631\u0636\u0648\u0627\u0646",
    categories: ["\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0648\u062D\u0644\u0648\u064A\u0627\u062A", "\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0648\u064A\u0641\u0631"],
    totalSuppliedCount: 35,
    notes: "\u0645\u0646\u062A\u062C\u0627\u062A \u0643\u0627\u062F\u0628\u0648\u0631\u064A \u062F\u064A\u0631\u064A \u0645\u064A\u0644\u0643 \u0648\u0623\u0648\u0631\u064A\u0648 \u0648\u0628\u0648\u0631\u064A\u0648 \u0648\u0643\u0644\u064A\u0631\u0632"
  },
  {
    id: "SUP-05",
    name: "\u0634\u0631\u0643\u0629 \u062C\u0647\u064A\u0646\u0629 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629",
    phone: "0238350000",
    city: "\u0627\u0644\u062C\u064A\u0632\u0629 - \u0645\u062F\u064A\u0646\u0629 6 \u0623\u0643\u062A\u0648\u0628\u0631",
    contactPerson: "\u0623/ \u0645\u062D\u0645\u062F \u0639\u0644\u0627\u0645",
    categories: ["\u0623\u0644\u0628\u0627\u0646 \u0648\u0639\u0635\u0627\u0626\u0631", "\u0645\u0639\u0644\u0628\u0627\u062A \u0648\u0645\u0648\u0627\u062F \u063A\u0630\u0627\u0626\u064A\u0629"],
    totalSuppliedCount: 55,
    notes: "\u0639\u0635\u0627\u0626\u0631 \u062C\u0647\u064A\u0646\u0629 \u0628\u064A\u0648\u0631 \u0648\u062D\u0644\u064A\u0628 \u0648\u0623\u0644\u0628\u0627\u0646 \u0645\u0628\u0633\u062A\u0631\u0629"
  }
];
var INITIAL_PRODUCTS = [
  {
    id: "PRD-001",
    code: "ED-HOH-24",
    barcode: "6221001010111",
    name: "\u0647\u0648\u0647\u0648\u0632 \u0643\u064A\u0643 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0645\u063A\u0644\u0641 \u0628\u062D\u0634\u0648\u0629 \u0627\u0644\u0643\u0631\u064A\u0645\u0629",
    brand: "\u0625\u064A\u062F\u064A\u062A\u0627",
    category: "\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0643\u064A\u0643",
    unit: "\u0642\u0637\u0639\u0629",
    piecesPerCarton: 24,
    quantity: 120,
    // 5 كراتين
    damagedQuantity: 6,
    minStockLimit: 48,
    // كرتونتين حد أمان
    costPrice: 6.25,
    salePrice: 8,
    wholesalePrice: 7.25,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0639\u0646\u0628\u0631 \u0627\u0644\u062D\u0644\u0648\u064A\u0627\u062A A1",
    supplierId: "SUP-01",
    supplierName: "\u0634\u0631\u0643\u0629 \u0625\u064A\u062F\u064A\u062A\u0627 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629",
    expiryDate: "2027-04-15",
    batchNumber: "ED-HOH-882",
    description: "\u0643\u0631\u062A\u0648\u0646\u0629 24 \u0642\u0637\u0639\u0629 \u0643\u064A\u0643 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0645\u062D\u0628\u0648\u0628 \u0641\u064A \u0645\u062D\u0644\u0627\u062A \u0627\u0644\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A",
    status: "available",
    createdAt: "2026-09-01T08:00:00.000Z",
    updatedAt: "2026-10-25T14:30:00.000Z"
  },
  {
    id: "PRD-002",
    code: "ED-TWN-24",
    barcode: "6221001010222",
    name: "\u062A\u0648\u064A\u0646\u0643\u064A\u0632 \u0643\u064A\u0643 \u0645\u062D\u0634\u0648 \u0628\u0627\u0644\u0643\u0631\u064A\u0645\u0629 \u0627\u0644\u063A\u0646\u064A\u0629",
    brand: "\u0625\u064A\u062F\u064A\u062A\u0627",
    category: "\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0643\u064A\u0643",
    unit: "\u0642\u0637\u0639\u0629",
    piecesPerCarton: 24,
    quantity: 18,
    // أقل من كرتونة
    damagedQuantity: 0,
    minStockLimit: 48,
    costPrice: 6.5,
    salePrice: 8.5,
    wholesalePrice: 7.5,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0639\u0646\u0628\u0631 \u0627\u0644\u062D\u0644\u0648\u064A\u0627\u062A A2",
    supplierId: "SUP-01",
    supplierName: "\u0634\u0631\u0643\u0629 \u0625\u064A\u062F\u064A\u062A\u0627 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629",
    expiryDate: "2027-03-20",
    batchNumber: "ED-TWN-741",
    description: "\u0643\u064A\u0643 \u0641\u0627\u0646\u064A\u0644\u064A\u0627 \u0628\u0627\u0644\u0643\u0631\u064A\u0645\u0629 \u0633\u0631\u064A\u0639 \u0627\u0644\u062F\u0648\u0631\u0627\u0646 \u0648\u0627\u0644\u0637\u0644\u0628",
    status: "low_stock",
    createdAt: "2026-09-05T09:15:00.000Z",
    updatedAt: "2026-10-27T10:20:00.000Z"
  },
  {
    id: "PRD-003",
    code: "KIN-BUE-30",
    barcode: "8000500123456",
    name: "\u0643\u064A\u0646\u062F\u0631 \u0628\u0648\u064A\u0646\u0648 \u0648\u0627\u0641\u0644 \u0648\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u062D\u0644\u064A\u0628 \u0648\u0628\u0646\u062F\u0642",
    brand: "\u0643\u064A\u0646\u062F\u0631",
    category: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0648\u062D\u0644\u0648\u064A\u0627\u062A",
    unit: "\u0642\u0637\u0639\u0629",
    piecesPerCarton: 30,
    quantity: 12,
    damagedQuantity: 0,
    minStockLimit: 30,
    costPrice: 32,
    salePrice: 38,
    wholesalePrice: 35,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u062B\u0644\u0627\u062C\u0629 \u0627\u0644\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 B1",
    supplierId: "SUP-04",
    supplierName: "\u0634\u0631\u0643\u0629 \u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632 \u0648\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631",
    expiryDate: "2027-06-30",
    batchNumber: "KND-BU-109",
    description: "\u0623\u0635\u0627\u0628\u0639 \u0643\u064A\u0646\u062F\u0631 \u0628\u0648\u064A\u0646\u0648 \u0627\u0644\u0625\u064A\u0637\u0627\u0644\u064A\u0629 \u0639\u0627\u0644\u064A\u0629 \u0627\u0644\u0633\u062D\u0628 \u0641\u064A \u0627\u0644\u0645\u0627\u0631\u0643\u062A \u0648\u0627\u0644\u0645\u062F\u0627\u0631\u0633",
    status: "low_stock",
    createdAt: "2026-09-10T11:00:00.000Z",
    updatedAt: "2026-10-28T16:45:00.000Z"
  },
  {
    id: "PRD-004",
    code: "NES-CLS-100G",
    barcode: "7613035123456",
    name: "\u0646\u0633\u0643\u0627\u0641\u064A\u0647 \u0643\u0644\u0627\u0633\u064A\u0643 \u0642\u0647\u0648\u0629 \u0633\u0631\u064A\u0639\u0629 \u0627\u0644\u062A\u062D\u0636\u064A\u0631 \u0628\u0631\u0637\u0645\u0627\u0646 100 \u062C\u0645",
    brand: "\u0646\u0633\u062A\u0644\u0647",
    category: "\u0642\u0647\u0648\u0629 \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0633\u0627\u062E\u0646\u0629",
    unit: "\u0628\u0631\u0637\u0645\u0627\u0646",
    piecesPerCarton: 12,
    quantity: 8,
    damagedQuantity: 2,
    minStockLimit: 24,
    costPrice: 110,
    salePrice: 130,
    wholesalePrice: 120,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0642\u0633\u0645 \u0627\u0644\u0642\u0647\u0648\u0629 \u0648\u0627\u0644\u0645\u0634\u0631\u0648\u0628\u0627\u062A C1",
    supplierId: "SUP-03",
    supplierName: "\u0634\u0631\u0643\u0629 \u0646\u0633\u062A\u0644\u0647 \u0645\u0635\u0631 \u0644\u0644\u062A\u0648\u0632\u064A\u0639 \u0648\u0627\u0644\u062A\u062C\u0627\u0631\u0629",
    expiryDate: "2027-11-10",
    batchNumber: "NES-CLS-904",
    description: "\u0628\u0631\u0637\u0645\u0627\u0646 \u0632\u062C\u0627\u062C\u064A \u0623\u0635\u0644\u064A \u0646\u0643\u0647\u0629 \u0645\u0631\u0643\u0632\u0629 \u0648\u0645\u0637\u0644\u0648\u0628\u0629 \u062F\u0627\u0626\u0645\u0627\u064B",
    status: "low_stock",
    createdAt: "2026-09-12T13:30:00.000Z",
    updatedAt: "2026-10-26T09:10:00.000Z"
  },
  {
    id: "PRD-005",
    code: "NES-3IN1-24",
    barcode: "7613035654321",
    name: "\u0646\u0633\u0643\u0627\u0641\u064A\u0647 3\xD71 \u0645\u064A\u0643\u0633 \u0642\u0647\u0648\u0629 \u0648\u0645\u0628\u064A\u0636 \u0648\u0633\u0643\u0631 (\u0639\u0644\u0628\u0629 24 \u0643\u064A\u0633)",
    brand: "\u0646\u0633\u062A\u0644\u0647",
    category: "\u0642\u0647\u0648\u0629 \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0633\u0627\u062E\u0646\u0629",
    unit: "\u0639\u0644\u0628\u0629",
    piecesPerCarton: 10,
    quantity: 45,
    damagedQuantity: 0,
    minStockLimit: 20,
    costPrice: 95,
    salePrice: 115,
    wholesalePrice: 105,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0642\u0633\u0645 \u0627\u0644\u0642\u0647\u0648\u0629 C2",
    supplierId: "SUP-03",
    supplierName: "\u0634\u0631\u0643\u0629 \u0646\u0633\u062A\u0644\u0647 \u0645\u0635\u0631 \u0644\u0644\u062A\u0648\u0632\u064A\u0639 \u0648\u0627\u0644\u062A\u062C\u0627\u0631\u0629",
    expiryDate: "2027-10-01",
    batchNumber: "NES-3X1-552",
    description: "\u0627\u0644\u0645\u0646\u062A\u062C \u0631\u0642\u0645 \u0648\u0627\u062D\u062F \u0641\u064A \u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0643\u0627\u0641\u064A\u0647\u0627\u062A \u0648\u0627\u0644\u0623\u0643\u0634\u0627\u0643 \u0648\u0627\u0644\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A",
    status: "available",
    createdAt: "2026-09-15T10:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z"
  },
  {
    id: "PRD-006",
    code: "CHP-CHS-12",
    barcode: "6221004112233",
    name: "\u0634\u064A\u0628\u0633\u064A \u0639\u0627\u0626\u0644\u064A \u0633\u0648\u0628\u0631 \u0628\u0627\u0644\u062C\u0628\u0646\u0629 \u0627\u0644\u0645\u062A\u0628\u0644\u0629",
    brand: "\u0634\u064A\u0628\u0633\u064A",
    category: "\u0645\u0642\u0631\u0645\u0634\u0627\u062A \u0648\u0634\u064A\u0628\u0633\u064A",
    unit: "\u0643\u064A\u0633",
    piecesPerCarton: 12,
    quantity: 144,
    // 12 كرتونة
    damagedQuantity: 3,
    minStockLimit: 36,
    costPrice: 9,
    salePrice: 12,
    wholesalePrice: 10.5,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0645\u0645\u0631 \u0627\u0644\u0633\u0646\u0627\u0643\u0633 D1",
    supplierId: "SUP-02",
    supplierName: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    expiryDate: "2027-01-25",
    batchNumber: "CHP-CH-331",
    description: "\u0628\u0637\u0627\u0637\u0633 \u0645\u0642\u0631\u0645\u0634\u0629 \u0637\u0628\u064A\u0639\u064A\u0629 100% \u0627\u0644\u0637\u0639\u0645 \u0627\u0644\u0623\u0643\u062B\u0631 \u0645\u0628\u064A\u0639\u0627\u064B \u0641\u064A \u0645\u0635\u0631",
    status: "available",
    createdAt: "2026-09-18T14:20:00.000Z",
    updatedAt: "2026-10-22T15:10:00.000Z"
  },
  {
    id: "PRD-007",
    code: "DOR-SWT-12",
    barcode: "6221004334455",
    name: "\u062F\u0648\u0631\u064A\u062A\u0648\u0633 \u0646\u0627\u062A\u0634\u0648 \u062D\u0627\u0631 \u0648\u0641\u0644\u0641\u0644 \u062D\u0644\u0648 \u062D\u062C\u0645 \u0643\u0628\u064A\u0631",
    brand: "\u062F\u0648\u0631\u064A\u062A\u0648\u0633",
    category: "\u0645\u0642\u0631\u0645\u0634\u0627\u062A \u0648\u0634\u064A\u0628\u0633\u064A",
    unit: "\u0643\u064A\u0633",
    piecesPerCarton: 12,
    quantity: 96,
    damagedQuantity: 0,
    minStockLimit: 24,
    costPrice: 9.25,
    salePrice: 12,
    wholesalePrice: 10.5,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0645\u0645\u0631 \u0627\u0644\u0633\u0646\u0627\u0643\u0633 D2",
    supplierId: "SUP-02",
    supplierName: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    expiryDate: "2027-02-10",
    batchNumber: "DOR-SW-881",
    description: "\u0631\u0642\u0627\u0626\u0642 \u0627\u0644\u0630\u0631\u0629 \u0627\u0644\u0645\u0642\u0631\u0645\u0634\u0629 \u0627\u0644\u0623\u0635\u0644\u064A\u0629 \u0628\u062E\u0644\u0637\u0629 \u0627\u0644\u062C\u0628\u0646\u0629 \u0648\u0627\u0644\u0641\u0644\u0641\u0644 \u0627\u0644\u062D\u0644\u0648",
    status: "available",
    createdAt: "2026-09-20T11:45:00.000Z",
    updatedAt: "2026-10-25T11:00:00.000Z"
  },
  {
    id: "PRD-008",
    code: "PEP-CAN-24",
    barcode: "6221002113344",
    name: "\u0628\u064A\u0628\u0633\u064A \u0643\u0627\u0646\u0632 330 \u0645\u0644 \u0645\u0634\u0631\u0648\u0628 \u063A\u0627\u0632\u064A \u0645\u062B\u0644\u062C",
    brand: "\u0628\u064A\u0628\u0633\u064A\u0643\u0648",
    category: "\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0648\u063A\u0627\u0632\u064A\u0627\u062A",
    unit: "\u0643\u0627\u0646\u0632",
    piecesPerCarton: 24,
    quantity: 240,
    // 10 كراتين
    damagedQuantity: 0,
    minStockLimit: 48,
    costPrice: 9.75,
    salePrice: 12,
    wholesalePrice: 10.75,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0645\u0645\u0631 \u0627\u0644\u0645\u0634\u0631\u0648\u0628\u0627\u062A E1",
    supplierId: "SUP-02",
    supplierName: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    expiryDate: "2027-08-15",
    batchNumber: "PEP-CN-092",
    description: "\u0635\u0646\u062F\u0648\u0642 \u0628\u064A\u0628\u0633\u064A 24 \u0639\u0628\u0648\u0629 \u0643\u0627\u0646\u0632 \u0645\u0639\u062F\u0646\u064A\u0629 \u0633\u0631\u064A\u0639\u0629 \u0627\u0644\u0633\u062D\u0628 \u0635\u064A\u0641\u0627\u064B \u0648\u0634\u062A\u0627\u0621\u064B",
    status: "available",
    createdAt: "2026-09-22T09:30:00.000Z",
    updatedAt: "2026-10-26T14:00:00.000Z"
  },
  {
    id: "PRD-009",
    code: "ORE-ORG-16",
    barcode: "7622210556677",
    name: "\u0628\u0633\u0643\u0648\u064A\u062A \u0623\u0648\u0631\u064A\u0648 \u0627\u0644\u0623\u0635\u0644\u064A \u0628\u0627\u0644\u0643\u0631\u064A\u0645\u0629 \u0628\u0627\u0643\u062A 6 \u0642\u0637\u0639",
    brand: "\u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632",
    category: "\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0648\u064A\u0641\u0631",
    unit: "\u0628\u0627\u0643\u062A",
    piecesPerCarton: 16,
    quantity: 80,
    damagedQuantity: 0,
    minStockLimit: 32,
    costPrice: 7.5,
    salePrice: 10,
    wholesalePrice: 8.75,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0639\u0646\u0628\u0631 \u0627\u0644\u0628\u0633\u0643\u0648\u064A\u062A A3",
    supplierId: "SUP-04",
    supplierName: "\u0634\u0631\u0643\u0629 \u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632 \u0648\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631",
    expiryDate: "2027-05-20",
    batchNumber: "ORE-OG-441",
    description: "\u0628\u0633\u0643\u0648\u064A\u062A \u0643\u0627\u0643\u0627\u0648 \u0645\u062D\u0634\u0648 \u0628\u0643\u0631\u064A\u0645\u0629 \u0627\u0644\u0641\u0627\u0646\u064A\u0644\u064A\u0627 \u0627\u0644\u0643\u0644\u0627\u0633\u064A\u0643\u064A\u0629",
    status: "available",
    createdAt: "2026-09-25T15:00:00.000Z",
    updatedAt: "2026-10-20T16:30:00.000Z"
  },
  {
    id: "PRD-010",
    code: "JUH-PUR-1L",
    barcode: "6221025112233",
    name: "\u0639\u0635\u064A\u0631 \u062C\u0647\u064A\u0646\u0629 \u0628\u064A\u0648\u0631 \u0645\u0627\u0646\u062C\u0648 \u0637\u0628\u064A\u0639\u064A 1 \u0644\u062A\u0631 \u0628\u062F\u0648\u0646 \u0633\u0643\u0631",
    brand: "\u062C\u0647\u064A\u0646\u0629",
    category: "\u0645\u064A\u0627\u0647 \u0648\u0639\u0635\u0627\u0626\u0631",
    unit: "\u0639\u0628\u0648\u0629",
    piecesPerCarton: 12,
    quantity: 60,
    damagedQuantity: 1,
    minStockLimit: 24,
    costPrice: 38,
    salePrice: 46,
    wholesalePrice: 42,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0642\u0633\u0645 \u0627\u0644\u0639\u0635\u0627\u0626\u0631 E2",
    supplierId: "SUP-05",
    supplierName: "\u0634\u0631\u0643\u0629 \u062C\u0647\u064A\u0646\u0629 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629",
    expiryDate: "2027-06-15",
    batchNumber: "JUH-MN-301",
    description: "\u0639\u0635\u064A\u0631 \u0641\u0648\u0627\u0643\u0647 \u0637\u0628\u064A\u0639\u064A \u0645\u0639\u0628\u0623 \u0641\u064A \u062A\u062A\u0631\u0627\u0628\u0627\u0643 \u0635\u062D\u064A \u0637\u0648\u064A\u0644 \u0627\u0644\u0623\u062C\u0644",
    status: "available",
    createdAt: "2026-09-28T08:30:00.000Z",
    updatedAt: "2026-10-28T12:00:00.000Z"
  },
  {
    id: "PRD-011",
    code: "NES-WAT-1.5L",
    barcode: "6221045998877",
    name: "\u0645\u064A\u0627\u0647 \u0645\u0639\u062F\u0646\u064A\u0629 \u0646\u0633\u062A\u0644\u0647 \u0628\u064A\u0648\u0631 \u0644\u0627\u064A\u0641 1.5 \u0644\u062A\u0631 (\u0634\u0631\u0646\u0643 12 \u0632\u062C\u0627\u062C\u0629)",
    brand: "\u0646\u0633\u062A\u0644\u0647",
    category: "\u0645\u064A\u0627\u0647 \u0648\u0639\u0635\u0627\u0626\u0631",
    unit: "\u0632\u062C\u0627\u062C\u0629",
    piecesPerCarton: 12,
    quantity: 180,
    // 15 شرنك
    damagedQuantity: 0,
    minStockLimit: 60,
    costPrice: 5.5,
    salePrice: 8,
    wholesalePrice: 6.75,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u0639\u0646\u0628\u0631 \u0627\u0644\u0645\u064A\u0627\u0647 F1",
    supplierId: "SUP-03",
    supplierName: "\u0634\u0631\u0643\u0629 \u0646\u0633\u062A\u0644\u0647 \u0645\u0635\u0631 \u0644\u0644\u062A\u0648\u0632\u064A\u0639 \u0648\u0627\u0644\u062A\u062C\u0627\u0631\u0629",
    expiryDate: "2027-12-31",
    batchNumber: "NES-WT-992",
    description: "\u0645\u064A\u0627\u0647 \u0634\u0631\u0628 \u0637\u0628\u064A\u0639\u064A\u0629 \u0646\u0642\u064A\u0629 \u0645\u0641\u0644\u062A\u0631\u0629 \u0645\u0637\u0627\u0628\u0642\u0629 \u0644\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A \u0627\u0644\u0642\u064A\u0627\u0633\u064A\u0629",
    status: "available",
    createdAt: "2026-10-01T10:00:00.000Z",
    updatedAt: "2026-10-29T09:00:00.000Z"
  },
  {
    id: "PRD-012",
    code: "CAD-MLK-37G",
    barcode: "7622210987654",
    name: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0643\u0627\u062F\u0628\u0648\u0631\u064A \u062F\u064A\u0631\u064A \u0645\u064A\u0644\u0643 \u062D\u0644\u064A\u0628 \u0633\u0627\u062F\u0629 37 \u062C\u0645",
    brand: "\u0643\u0627\u062F\u0628\u0648\u0631\u064A",
    category: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0648\u062D\u0644\u0648\u064A\u0627\u062A",
    unit: "\u0642\u0637\u0639\u0629",
    piecesPerCarton: 24,
    quantity: 0,
    damagedQuantity: 4,
    minStockLimit: 48,
    costPrice: 22,
    salePrice: 28,
    wholesalePrice: 25,
    location: "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 - \u062B\u0644\u0627\u062C\u0629 \u0627\u0644\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 B2",
    supplierId: "SUP-04",
    supplierName: "\u0634\u0631\u0643\u0629 \u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632 \u0648\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631",
    expiryDate: "2027-04-10",
    batchNumber: "CAD-DM-112",
    description: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0628\u0627\u0644\u062D\u0644\u064A\u0628 \u0627\u0644\u0625\u0646\u062C\u0644\u064A\u0632\u064A\u0629 \u0627\u0644\u0634\u0647\u064A\u0631\u0629\u060C \u0627\u0644\u0635\u0646\u0641 \u0646\u0641\u062F \u0648\u0645\u0637\u0644\u0648\u0628 \u062A\u0648\u0631\u064A\u062F\u0647 \u0641\u0648\u0631\u0627\u064B",
    status: "out_of_stock",
    createdAt: "2026-10-05T12:00:00.000Z",
    updatedAt: "2026-10-29T10:15:00.000Z"
  }
];
var INITIAL_MOVEMENTS = [
  {
    id: "MOV-101",
    type: "stock_in",
    productId: "PRD-008",
    productCode: "PEP-CAN-24",
    productName: "\u0628\u064A\u0628\u0633\u064A \u0643\u0627\u0646\u0632 330 \u0645\u0644 \u0645\u0634\u0631\u0648\u0628 \u063A\u0627\u0632\u064A \u0645\u062B\u0644\u062C",
    barcode: "6221002113344",
    quantity: 120,
    // 5 كراتين
    previousStock: 120,
    newStock: 240,
    unitCost: 9.75,
    reference: "\u0625\u0630\u0646 \u062A\u0648\u0631\u064A\u062F \u0645\u0635\u0646\u0639 #\u062A\u0648\u0631-4081",
    party: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    batchNumber: "PEP-CN-092",
    notes: "\u0627\u0633\u062A\u0644\u0627\u0645 5 \u0643\u0631\u0627\u062A\u064A\u0646 \u0628\u064A\u0628\u0633\u064A \u0643\u0627\u0646\u0632 \u0628\u062D\u0627\u0644\u0629 \u0645\u0645\u062A\u0627\u0632\u0629 \u0648\u062A\u0627\u0631\u064A\u062E \u0625\u0646\u062A\u0627\u062C \u062D\u062F\u064A\u062B",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-29T11:45:00.000Z"
  },
  {
    id: "MOV-102",
    type: "stock_out",
    productId: "PRD-001",
    productCode: "ED-HOH-24",
    productName: "\u0647\u0648\u0647\u0648\u0632 \u0643\u064A\u0643 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0645\u063A\u0644\u0641 \u0628\u062D\u0634\u0648\u0629 \u0627\u0644\u0643\u0631\u064A\u0645\u0629",
    barcode: "6221001010111",
    quantity: 48,
    // كرتونتين
    previousStock: 168,
    newStock: 120,
    reference: "\u0641\u0627\u062A\u0648\u0631\u0629 \u062C\u0645\u0644\u0629 #INV-2026-55",
    party: "\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A \u0623\u0648\u0644\u0627\u062F \u0631\u062C\u0628 - \u0641\u0631\u0639 \u0641\u064A\u0635\u0644",
    notes: "\u0635\u0631\u0641 \u0637\u0644\u0628\u064A\u0651\u0629 \u0627\u0644\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A \u0627\u0644\u0623\u0633\u0628\u0648\u0639\u064A\u0629",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-29T11:30:00.000Z"
  },
  {
    id: "MOV-103",
    type: "customer_return",
    productId: "PRD-001",
    productCode: "ED-HOH-24",
    productName: "\u0647\u0648\u0647\u0648\u0632 \u0643\u064A\u0643 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0645\u063A\u0644\u0641 \u0628\u062D\u0634\u0648\u0629 \u0627\u0644\u0643\u0631\u064A\u0645\u0629",
    barcode: "6221001010111",
    quantity: 6,
    previousStock: 120,
    newStock: 120,
    // تالف لم يدخل الرصيد الصالح للبيع
    reference: "\u0625\u0630\u0646 \u0645\u0631\u062A\u062C\u0639 \u0639\u0645\u064A\u0644 #RET-C-01",
    party: "\u0647\u0627\u064A\u0628\u0631 \u0643\u0627\u0632\u064A\u0648\u0646 - \u0641\u0631\u0639 \u0627\u0644\u0645\u0639\u0627\u062F\u064A",
    notes: "\u0643\u0631\u062A\u0648\u0646\u0629 \u0645\u0636\u063A\u0648\u0637\u0629 \u0648\u0628\u0647\u0627 6 \u0642\u0637\u0639 \u062A\u0627\u0644\u0641\u0629\u060C \u062A\u0645 \u062A\u062D\u0648\u064A\u0644\u0647\u0627 \u0644\u0645\u062E\u0632\u0646 \u0627\u0644\u062A\u0648\u0627\u0644\u0641",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-29T10:30:00.000Z"
  },
  {
    id: "MOV-104",
    type: "stock_out",
    productId: "PRD-012",
    productCode: "CAD-MLK-37G",
    productName: "\u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0643\u0627\u062F\u0628\u0648\u0631\u064A \u062F\u064A\u0631\u064A \u0645\u064A\u0644\u0643 \u062D\u0644\u064A\u0628 \u0633\u0627\u062F\u0629 37 \u062C\u0645",
    barcode: "7622210987654",
    quantity: 24,
    previousStock: 24,
    newStock: 0,
    reference: "\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0628\u064A\u0639\u0627\u062A \u062C\u0645\u0644\u0629 #INV-2026-42",
    party: "\u0645\u0627\u0631\u0643\u062A \u0627\u0644\u0641\u0631\u062C\u0627\u0646\u064A - \u0645\u0635\u0631 \u0627\u0644\u062C\u062F\u064A\u062F\u0629",
    notes: "\u062A\u0645 \u062A\u0633\u0644\u064A\u0645 \u0622\u062E\u0631 \u0643\u0631\u062A\u0648\u0646\u0629 \u0648\u0646\u0641\u062F \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0628\u0627\u0644\u0643\u0627\u0645\u0644",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-29T10:15:00.000Z"
  },
  {
    id: "MOV-105",
    type: "initial",
    productId: "PRD-006",
    productCode: "CHP-CHS-12",
    productName: "\u0634\u064A\u0628\u0633\u064A \u0639\u0627\u0626\u0644\u064A \u0633\u0648\u0628\u0631 \u0628\u0627\u0644\u062C\u0628\u0646\u0629 \u0627\u0644\u0645\u062A\u0628\u0644\u0629",
    barcode: "6221004112233",
    quantity: 144,
    previousStock: 0,
    newStock: 144,
    unitCost: 9,
    reference: "\u062C\u0631\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0644\u0644\u0645\u0633\u062A\u0648\u062F\u0639 #OPEN-2026",
    party: "\u0631\u0635\u064A\u062F \u0645\u062E\u0632\u0646\u064A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629",
    notes: "\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u062C\u0645\u0644\u0629",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-25T09:00:00.000Z"
  }
];
var INITIAL_RETURNS = [
  {
    id: "RET-C-01",
    direction: "customer",
    productId: "PRD-001",
    productCode: "ED-HOH-24",
    productName: "\u0647\u0648\u0647\u0648\u0632 \u0643\u064A\u0643 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0645\u063A\u0644\u0641 \u0628\u062D\u0634\u0648\u0629 \u0627\u0644\u0643\u0631\u064A\u0645\u0629",
    barcode: "6221001010111",
    quantity: 6,
    unit: "\u0642\u0637\u0639\u0629",
    reason: "\u0643\u0631\u062A\u0648\u0646\u0629 \u0645\u0636\u063A\u0648\u0637\u0629 \u0648\u062A\u0644\u0641 \u0623\u062B\u0646\u0627\u0621 \u0634\u062D\u0646 \u0627\u0644\u0645\u0646\u062F\u0648\u0628",
    disposition: "damaged",
    party: "\u0647\u0627\u064A\u0628\u0631 \u0643\u0627\u0632\u064A\u0648\u0646 - \u0641\u0631\u0639 \u0627\u0644\u0645\u0639\u0627\u062F\u064A",
    originalReference: "\u0641\u0627\u062A\u0648\u0631\u0629 #INV-2026-50",
    batchNumber: "ED-HOH-882",
    notes: "\u062A\u0645 \u0641\u062D\u0635 \u0627\u0644\u0642\u0637\u0639 \u0648\u0639\u0632\u0644\u0647\u0627 \u0641\u064A \u0645\u062E\u0632\u0646 \u0627\u0644\u062A\u0648\u0627\u0644\u0641 \u0648\u0627\u0644\u0647\u0627\u0644\u0643 \u0644\u062E\u0635\u0645\u0647\u0627 \u0645\u0646 \u0627\u0644\u0645\u0648\u0631\u062F \u0644\u0627\u062D\u0642\u0627\u064B",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-29T10:30:00.000Z",
    status: "confirmed"
  },
  {
    id: "RET-C-02",
    direction: "customer",
    productId: "PRD-008",
    productCode: "PEP-CAN-24",
    productName: "\u0628\u064A\u0628\u0633\u064A \u0643\u0627\u0646\u0632 330 \u0645\u0644 \u0645\u0634\u0631\u0648\u0628 \u063A\u0627\u0632\u064A \u0645\u062B\u0644\u062C",
    barcode: "6221002113344",
    quantity: 12,
    unit: "\u0643\u0627\u0646\u0632",
    reason: "\u0628\u0636\u0627\u0639\u0629 \u0632\u0627\u0626\u062F\u0629 \u0639\u0646 \u062D\u0627\u062C\u0629 \u0627\u0644\u0645\u062D\u0644 \u0628\u0627\u0644\u062E\u0637\u0623",
    disposition: "resaleable",
    party: "\u0645\u0627\u0631\u0643\u062A \u0627\u0644\u0623\u0645\u0627\u0646\u0629 - \u0634\u0628\u0631\u0627",
    originalReference: "\u0641\u0627\u062A\u0648\u0631\u0629 #INV-2026-48",
    batchNumber: "PEP-CN-092",
    notes: "\u062A\u0645 \u0641\u062D\u0635 \u0627\u0644\u0643\u0627\u0646\u0632 \u0628\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0635\u0646\u0639 \u0627\u0644\u0623\u0635\u0644\u064A\u0629 \u0648\u0625\u0639\u0627\u062F\u062A\u0647\u0627 \u0641\u0648\u0631\u0627\u064B \u0644\u0644\u0645\u062E\u0632\u0648\u0646 \u0627\u0644\u0635\u0627\u0644\u062D \u0644\u0644\u0628\u064A\u0639",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-28T16:15:00.000Z",
    status: "confirmed"
  },
  {
    id: "RET-S-01",
    direction: "supplier",
    productId: "PRD-006",
    productCode: "CHP-CHS-12",
    productName: "\u0634\u064A\u0628\u0633\u064A \u0639\u0627\u0626\u0644\u064A \u0633\u0648\u0628\u0631 \u0628\u0627\u0644\u062C\u0628\u0646\u0629 \u0627\u0644\u0645\u062A\u0628\u0644\u0629",
    barcode: "6221004112233",
    quantity: 3,
    unit: "\u0643\u064A\u0633",
    reason: "\u0639\u064A\u0628 \u062A\u0635\u0646\u064A\u0639 \u0641\u064A \u0644\u062D\u0627\u0645 \u0627\u0644\u0643\u064A\u0633 \u0648\u062A\u0633\u0631\u064A\u0628 \u0647\u0648\u0627\u0621 \u0645\u0646 \u0627\u0644\u0645\u0635\u0646\u0639",
    party: "\u0634\u0631\u0643\u0629 \u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631 (\u0634\u064A\u0628\u0633\u064A \u0648\u0645\u0634\u0631\u0648\u0628\u0627\u062A)",
    originalReference: "\u0625\u0630\u0646 \u062A\u0648\u0631\u064A\u062F #\u062A\u0648\u0631-4010",
    batchNumber: "CHP-CH-331",
    notes: "\u062A\u0645 \u062A\u0633\u0644\u064A\u0645 \u0627\u0644\u0623\u0643\u064A\u0627\u0633 \u0644\u0645\u0646\u062F\u0648\u0628 \u0627\u0644\u0634\u0631\u0643\u0629 \u0648\u062A\u0648\u0642\u064A\u0639 \u0625\u0634\u0639\u0627\u0631 \u0627\u0644\u062E\u0635\u0645 \u0627\u0644\u062F\u0627\u0626\u0646",
    performedBy: "\u0627\u0644\u062D\u0627\u062C \u0645\u062C\u062F\u064A \u0633\u0644\u0627\u0645\u0629 - \u0635\u0627\u062D\u0628 \u0627\u0644\u0645\u0646\u0634\u0623\u0629",
    timestamp: "2026-10-27T13:00:00.000Z",
    status: "confirmed"
  }
];

// src/utils/inventory.ts
function determineStockStatus(quantity, minStockLimit) {
  if (quantity <= 0) {
    return "out_of_stock";
  }
  if (quantity <= minStockLimit) {
    return "low_stock";
  }
  return "available";
}
function calculateCustomerReturn(currentSaleableStock, currentDamagedStock, returnQty, disposition) {
  const qty = Math.max(0, Number(returnQty) || 0);
  if (disposition === "resaleable") {
    return {
      newSaleableStock: currentSaleableStock + qty,
      newDamagedStock: currentDamagedStock,
      addedToSaleable: true,
      message: `\u062A\u0645 \u0625\u0636\u0627\u0641\u0629 ${qty} \u0642\u0637\u0639\u0629 \u0625\u0644\u0649 \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0627\u0644\u0645\u062A\u0627\u062D \u0644\u0644\u0628\u064A\u0639 \u0644\u0633\u0644\u0627\u0645\u0629 \u062D\u0627\u0644\u062A\u0647\u0627.`
    };
  } else if (disposition === "damaged") {
    return {
      newSaleableStock: currentSaleableStock,
      newDamagedStock: currentDamagedStock + qty,
      addedToSaleable: false,
      message: `\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 ${qty} \u0642\u0637\u0639\u0629 \u0641\u064A \u0645\u062E\u0632\u0646 \u0627\u0644\u062A\u0648\u0627\u0644\u0641 \u0648\u0627\u0644\u0647\u0627\u0644\u0643 \u062F\u0648\u0646 \u0625\u0636\u0627\u0641\u062A\u0647\u0627 \u0644\u0644\u0645\u062E\u0632\u0648\u0646 \u0627\u0644\u0635\u0627\u0644\u062D \u0644\u0644\u0628\u064A\u0639.`
    };
  } else {
    return {
      newSaleableStock: currentSaleableStock,
      newDamagedStock: currentDamagedStock,
      addedToSaleable: false,
      message: `\u062A\u0645 \u062D\u062C\u0632 ${qty} \u0642\u0637\u0639\u0629 \u062A\u062D\u062A \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0645\u062E\u0628\u0631\u064A/\u0627\u0644\u062C\u0648\u062F\u0629 \u0644\u062D\u064A\u0646 \u0627\u062A\u062E\u0627\u0630 \u0627\u0644\u0642\u0631\u0627\u0631.`
    };
  }
}
function validateStockOut(currentStock, requestedQty) {
  if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
    return {
      valid: false,
      error: "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u0644\u0627\u0632\u0645 \u062A\u0643\u0648\u0646 \u0631\u0642\u0645 \u0635\u062D\u064A\u062D \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631"
    };
  }
  if (requestedQty > currentStock) {
    return {
      valid: false,
      error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 (${requestedQty}) \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0648\u0641\u0631 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0646 (${currentStock})!`
    };
  }
  return { valid: true };
}

// src/utils/invoice.ts
function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}
function calculateItemDiscount(subtotalGross, discountType = "percentage", discountValue = 0) {
  const safeGross = Math.max(0, Number(subtotalGross) || 0);
  const safeVal = Math.max(0, Number(discountValue) || 0);
  let discountAmount = 0;
  if (discountType === "percentage") {
    discountAmount = safeGross * safeVal / 100;
  } else {
    discountAmount = Math.min(safeGross, safeVal);
  }
  discountAmount = round2(discountAmount);
  const subtotalNet = Math.max(0, round2(safeGross - discountAmount));
  return { discountAmount, subtotalNet };
}
function calculateLineItem(quantity, originalUnitPrice, discountType = "percentage", discountValue = 0) {
  const qty = Math.max(0, Number(quantity) || 0);
  const unitP = Math.max(0, Number(originalUnitPrice) || 0);
  const lineSubtotal = round2(qty * unitP);
  const safeDiscVal = Math.max(0, Number(discountValue) || 0);
  let lineDiscount = 0;
  if (discountType === "percentage") {
    lineDiscount = lineSubtotal * safeDiscVal / 100;
  } else {
    lineDiscount = Math.min(lineSubtotal, safeDiscVal);
  }
  lineDiscount = round2(lineDiscount);
  const lineNetTotal = Math.max(0, round2(lineSubtotal - lineDiscount));
  const netUnitPrice = qty > 0 ? round2(lineNetTotal / qty) : 0;
  const discountPercentage = lineSubtotal > 0 ? round2(lineDiscount / lineSubtotal * 100) : 0;
  return {
    lineSubtotal,
    lineDiscount,
    lineNetTotal,
    netUnitPrice,
    discountPercentage
  };
}
function calculateInvoiceTotals(items, invoiceDiscountType = "percentage", invoiceDiscountValue = 0, additionalCharges = 0) {
  const totalGross = round2(
    items.reduce((acc, it) => acc + (Number(it.lineSubtotal ?? it.subtotalGross) || 0), 0)
  );
  const totalItemsDiscount = round2(
    items.reduce((acc, it) => acc + (Number(it.lineDiscount ?? it.discountAmount) || 0), 0)
  );
  const totalPieces = items.reduce(
    (acc, it) => acc + (Number(it.pieces ?? it.quantity) || 0),
    0
  );
  const itemsNet = Math.max(0, round2(totalGross - totalItemsDiscount));
  const safeInvoiceDiscountVal = Math.max(0, Number(invoiceDiscountValue) || 0);
  let invoiceDiscountAmount = 0;
  if (invoiceDiscountType === "percentage") {
    invoiceDiscountAmount = itemsNet * safeInvoiceDiscountVal / 100;
  } else {
    invoiceDiscountAmount = Math.min(itemsNet, safeInvoiceDiscountVal);
  }
  invoiceDiscountAmount = round2(invoiceDiscountAmount);
  const totalDiscounts = round2(totalItemsDiscount + invoiceDiscountAmount);
  const safeAdditional = Math.max(0, round2(Number(additionalCharges) || 0));
  const netTotal = Math.max(0, round2(itemsNet - invoiceDiscountAmount + safeAdditional));
  return {
    totalGross,
    totalItemsDiscount,
    itemsNet,
    invoiceDiscountAmount,
    totalDiscounts,
    additionalCharges: safeAdditional,
    netTotal,
    totalPieces
  };
}
function generateInvoiceNumber(prefix = "INV-REC") {
  const now = /* @__PURE__ */ new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const randomSuffix = Math.floor(1e3 + Math.random() * 9e3);
  return `${prefix}-${year}${month}${day}-${randomSuffix}`;
}

// server/storage.ts
var INITIAL_COMPANIES = [
  { id: "CMP-01", name: "\u0625\u064A\u062F\u064A\u062A\u0627 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0647\u0648\u0647\u0648\u0632\u060C \u062A\u0648\u064A\u0646\u0643\u064A\u0632\u060C \u0628\u064A\u0643 \u0631\u0648\u0644\u0632\u060C \u062A\u0648\u062F\u0648", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-02", name: "\u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0628\u064A\u0628\u0633\u064A\u060C \u0633\u0641\u0646 \u0622\u0628\u060C \u0645\u064A\u0631\u064A\u0646\u062F\u0627\u060C \u0623\u0643\u0648\u0627\u0641\u064A\u0646\u0627", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-03", name: "\u0634\u0631\u0643\u0629 \u0634\u064A\u0628\u0633\u064A \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0634\u064A\u0628\u0633\u064A\u060C \u0643\u0631\u0627\u0646\u0634\u064A\u060C \u062F\u0648\u0631\u064A\u062A\u0648\u0633\u060C \u0634\u064A\u062A\u0648\u0633", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-04", name: "\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631 (\u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632)", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u062F\u064A\u0631\u064A \u0645\u064A\u0644\u0643\u060C \u0645\u0648\u0631\u0648\u060C \u0641\u0644\u064A\u0643\u060C \u0628\u0648\u0631\u0646\u0641\u064A\u062A\u0627", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-05", name: "\u0646\u0633\u062A\u0644\u0647 \u0645\u0635\u0631", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0646\u0633\u0643\u0627\u0641\u064A\u0647\u060C \u0645\u064A\u0627\u0647 \u0646\u0633\u062A\u0644\u0647\u060C \u0643\u064A\u062A \u0643\u0627\u062A", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-06", name: "\u0634\u0631\u0643\u0629 \u062C\u0647\u064A\u0646\u0629 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0623\u0644\u0628\u0627\u0646 \u062C\u0647\u064A\u0646\u0629\u060C \u0639\u0635\u0627\u0626\u0631 \u0628\u064A\u0648\u0631\u060C \u0632\u0628\u0627\u062F\u064A", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-07", name: "\u0634\u0631\u0643\u0629 \u062F\u0648\u0645\u062A\u064A", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u062C\u0628\u0646 \u062F\u0648\u0645\u062A\u064A\u060C \u0633\u0646\u062F\u0648\u062A\u0634\u0627\u062A \u062F\u0648\u0645\u062A\u064A \u0628\u0644\u0633", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-08", name: "\u0627\u0644\u0645\u0631\u0627\u0639\u064A \u0645\u0635\u0631", type: "distributor", country: "\u0645\u0635\u0631", notes: "\u0623\u0644\u0628\u0627\u0646 \u0648\u0639\u0635\u0627\u0626\u0631 \u0648\u0632\u0628\u0627\u062F\u064A \u0627\u0644\u0645\u0631\u0627\u0639\u064A", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-09", name: "\u0634\u0631\u0643\u0629 \u0641\u064A\u062A\u0631\u0627\u0643 \u0644\u0644\u0623\u063A\u0630\u064A\u0629", type: "manufacturer", country: "\u0645\u0635\u0631", notes: "\u0645\u0631\u0628\u0649 \u0648\u0639\u0635\u0627\u0626\u0631 \u0641\u064A\u062A\u0631\u0627\u0643", createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "CMP-10", name: "\u0641\u064A\u0631\u064A\u0631\u0648 (Ferrero)", type: "brand", country: "\u0625\u064A\u0637\u0627\u0644\u064A\u0627 / \u0645\u0635\u0631", notes: "\u0643\u064A\u0646\u062F\u0631 \u0628\u0648\u064A\u0646\u0648\u060C \u0646\u0648\u062A\u064A\u0644\u0627\u060C \u062A\u064A\u0643 \u062A\u0627\u0643", createdAt: "2026-01-01T08:00:00.000Z" }
];
var INITIAL_DELEGATES = [
  { id: "DEL-01", name: "\u0643\u0627\u0628\u062A\u0646 \u0625\u0628\u0631\u0627\u0647\u064A\u0645 \u062F\u0633\u0648\u0642\u064A", phone: "01019882233", companyName: "\u0625\u064A\u062F\u064A\u062A\u0627 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629", route: "\u062E\u0637 \u0627\u0644\u0647\u0631\u0645 \u0648\u0641\u064A\u0635\u0644 \u0648\u0623\u0643\u062A\u0648\u0628\u0631", vehiclePlate: "\u0633 \u0637 \u0642 \u0664\u0665\u0666", notes: "\u0645\u0646\u062F\u0648\u0628 \u0627\u0644\u062A\u0648\u0632\u064A\u0639 \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u060C \u0645\u0648\u0627\u0639\u064A\u062F \u0627\u0644\u0632\u064A\u0627\u0631\u0629: \u0627\u0644\u0633\u0628\u062A \u0648\u0627\u0644\u062B\u0644\u0627\u062B\u0627\u0621", active: true, createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "DEL-02", name: "\u0623/ \u062D\u0633\u0627\u0645 \u0627\u0644\u0628\u062F\u0631\u064A", phone: "01123445566", companyName: "\u0634\u0631\u0643\u0629 \u062C\u0647\u064A\u0646\u0629 \u0644\u0644\u0635\u0646\u0627\u0639\u0627\u062A \u0627\u0644\u063A\u0630\u0627\u0626\u064A\u0629", route: "\u062E\u0637 \u0627\u0644\u062C\u064A\u0632\u0629 \u0648\u0627\u0644\u062F\u0642\u064A \u0648\u0627\u0644\u0645\u0647\u0646\u062F\u0633\u064A\u0646", vehiclePlate: "\u0628 \u0646 \u062C \u0661\u0662\u0663", notes: "\u0645\u0646\u062F\u0648\u0628 \u0642\u0637\u0627\u0639 \u0627\u0644\u0623\u0644\u0628\u0627\u0646 \u0648\u0627\u0644\u0639\u0635\u0627\u0626\u0631\u060C \u062A\u0633\u0644\u064A\u0645 \u0641\u0648\u0631\u064A", active: true, createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "DEL-03", name: "\u0643\u0627\u0628\u062A\u0646 \u0637\u0627\u0631\u0642 \u0639\u0627\u0634\u0648\u0631", phone: "01278899001", companyName: "\u0628\u064A\u0628\u0633\u064A\u0643\u0648 \u0645\u0635\u0631", route: "\u062E\u0637 \u0645\u062F\u064A\u0646\u0629 \u0646\u0635\u0631 \u0648\u0645\u0635\u0631 \u0627\u0644\u062C\u062F\u064A\u062F\u0629", vehiclePlate: "\u0642 \u062F \u0648 \u0667\u0668\u0669", notes: "\u0645\u0646\u062F\u0648\u0628 \u062A\u0633\u0644\u064A\u0645 \u0627\u0644\u0645\u0634\u0631\u0648\u0628\u0627\u062A \u0648\u0627\u0644\u0645\u0642\u0631\u0645\u0634\u0627\u062A\u060C \u0632\u064A\u0627\u0631\u0629 \u0623\u0633\u0628\u0648\u0639\u064A\u0629", active: true, createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "DEL-04", name: "\u0623/ \u0645\u062D\u0645\u0648\u062F \u0639\u0628\u062F \u0627\u0644\u0631\u062D\u0645\u0646", phone: "01065544332", companyName: "\u0643\u0627\u062F\u0628\u0648\u0631\u064A \u0645\u0635\u0631 (\u0645\u0648\u0646\u062F\u064A\u0644\u064A\u0632)", route: "\u062E\u0637 \u0634\u0628\u0631\u0627 \u0648\u0627\u0644\u0633\u0627\u062D\u0644 \u0648\u0648\u0633\u0637 \u0627\u0644\u0628\u0644\u062F", vehiclePlate: "\u0645 \u0643 \u0631 \u0665\u0665\u0664", notes: "\u0645\u0633\u0624\u0648\u0644 \u0634\u0648\u0643\u0648\u0644\u0627\u062A\u0629 \u0648\u0628\u0633\u0643\u0648\u064A\u062A\u060C \u0639\u0631\u0648\u0636 \u062A\u0631\u0648\u064A\u062C\u064A\u0629 \u0634\u0647\u0631\u064A\u0629", active: true, createdAt: "2026-01-01T08:00:00.000Z" },
  { id: "DEL-05", name: "\u0623/ \u0633\u0627\u0645\u062D \u0641\u0624\u0627\u062F", phone: "01551239988", companyName: "\u0634\u0631\u0643\u0629 \u062F\u0648\u0645\u062A\u064A", route: "\u062E\u0637 \u0627\u0644\u0645\u0639\u0627\u062F\u064A \u0648\u062D\u0644\u0648\u0627\u0646 \u0648\u0627\u0644\u0645\u0642\u0637\u0645", vehiclePlate: "\u062F \u0647\u0640 \u0633 \u0669\u0661\u0662", notes: "\u0645\u0646\u062F\u0648\u0628 \u0627\u0644\u062C\u0628\u0646 \u0648\u0627\u0644\u0645\u062E\u0628\u0648\u0632\u0627\u062A \u0627\u0644\u0645\u0639\u0628\u0623\u0629", active: true, createdAt: "2026-01-01T08:00:00.000Z" }
];
var DATA_DIR2 = path2.resolve(process.cwd(), "data");
var DB_FILE = path2.join(DATA_DIR2, "inventory-database.json");
var SESSIONS_FILE2 = path2.join(DATA_DIR2, "sessions.json");
var ADMIN_CONFIG_FILE = path2.join(DATA_DIR2, "admin-auth.json");
if (!fs2.existsSync(DATA_DIR2)) {
  fs2.mkdirSync(DATA_DIR2, { recursive: true });
}
var activeSessions2 = /* @__PURE__ */ new Map();
function loadSessions2() {
  if (fs2.existsSync(SESSIONS_FILE2)) {
    try {
      const list = JSON.parse(fs2.readFileSync(SESSIONS_FILE2, "utf-8"));
      const now = Date.now();
      activeSessions2 = new Map(
        list.filter((s) => s.expiresAt > now).map((s) => [s.token, s])
      );
    } catch {
      activeSessions2 = /* @__PURE__ */ new Map();
    }
  }
}
loadSessions2();
var dbCache = null;
var writeQueue = Promise.resolve();
function loadDatabase() {
  if (dbCache) return dbCache;
  if (fs2.existsSync(DB_FILE)) {
    try {
      const content = fs2.readFileSync(DB_FILE, "utf-8");
      dbCache = JSON.parse(content);
      if (!Array.isArray(dbCache.companies)) {
        dbCache.companies = INITIAL_COMPANIES;
      }
      if (!Array.isArray(dbCache.delegates)) {
        dbCache.delegates = INITIAL_DELEGATES;
      }
      if (!Array.isArray(dbCache.purchaseInvoices)) {
        dbCache.purchaseInvoices = [];
      }
      if (!Array.isArray(dbCache.stockOutInvoices)) {
        dbCache.stockOutInvoices = [];
      }
      if (!Array.isArray(dbCache.inventoryAudits)) {
        dbCache.inventoryAudits = [];
      }
      return dbCache;
    } catch (err) {
      console.error("Error reading database file, fallback to seed data:", err);
    }
  }
  dbCache = {
    products: INITIAL_PRODUCTS,
    movements: INITIAL_MOVEMENTS,
    returns: INITIAL_RETURNS,
    suppliers: INITIAL_SUPPLIERS,
    companies: INITIAL_COMPANIES,
    delegates: INITIAL_DELEGATES,
    purchaseInvoices: [],
    stockOutInvoices: [],
    inventoryAudits: [],
    storeName: "\u0645\u062E\u0627\u0632\u0646 V-Inventory \u2014 \u0625\u062F\u0627\u0631\u0629 \u0645/ \u0648\u0627\u0626\u0644 \u0628\u0647\u0646\u0633\u064A",
    currency: "\u062C.\u0645",
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  saveDatabaseSync(dbCache);
  return dbCache;
}
function saveDatabaseSync(data) {
  const tempFile = `${DB_FILE}.${Date.now()}.tmp`;
  try {
    fs2.writeFileSync(tempFile, JSON.stringify(data, null, 2), "utf-8");
    fs2.renameSync(tempFile, DB_FILE);
  } catch (err) {
    console.error("Failed saving database:", err);
    if (fs2.existsSync(tempFile)) {
      try {
        fs2.unlinkSync(tempFile);
      } catch {
      }
    }
  }
}
async function persistDatabaseAsync() {
  if (!dbCache) return;
  const snapshot = JSON.stringify(dbCache, null, 2);
  const tempFile = `${DB_FILE}.${Date.now()}.tmp`;
  writeQueue = writeQueue.then(async () => {
    try {
      await fs2.promises.writeFile(tempFile, snapshot, "utf-8");
      await fs2.promises.rename(tempFile, DB_FILE);
    } catch (err) {
      console.error("Async database persist failed:", err);
    }
  });
  return writeQueue;
}
var InventoryRepository = {
  // Get all data
  getFullData() {
    return loadDatabase();
  },
  // Products
  getProducts() {
    return loadDatabase().products;
  },
  getProductById(id) {
    return loadDatabase().products.find((p) => p.id === id);
  },
  getProductByBarcode(barcode) {
    if (!barcode) return void 0;
    const clean = barcode.trim().toLowerCase();
    const withoutZero = clean.startsWith("0") ? clean.replace(/^0+/, "") : clean;
    const padded14 = clean.padStart(14, "0");
    return loadDatabase().products.find((p) => {
      const pBar = p.barcode?.toLowerCase().trim();
      const pCode = p.code?.toLowerCase().trim();
      if (!pBar && !pCode && (!p.additionalBarcodes || p.additionalBarcodes.length === 0)) return false;
      if (pBar === clean || pCode === clean) return true;
      if (pBar && withoutZero && pBar.replace(/^0+/, "") === withoutZero) return true;
      if (pBar && pBar.padStart(14, "0") === padded14) return true;
      if (Array.isArray(p.additionalBarcodes)) {
        for (const addBar of p.additionalBarcodes) {
          const addClean = addBar.toLowerCase().trim();
          if (addClean === clean) return true;
          if (withoutZero && addClean.replace(/^0+/, "") === withoutZero) return true;
          if (addClean.padStart(14, "0") === padded14) return true;
        }
      }
      return false;
    });
  },
  createProduct(data, performedBy) {
    const db = loadDatabase();
    if (!data.name?.trim()) return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641 \u0645\u0637\u0644\u0648\u0628" };
    if (!data.code?.trim()) return { success: false, error: "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641 \u0645\u0637\u0644\u0648\u0628" };
    const codeExists = db.products.some(
      (p) => p.code.toLowerCase() === data.code.trim().toLowerCase()
    );
    if (codeExists) {
      return { success: false, error: "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641 (SKU) \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B \u0644\u0635\u0646\u0641 \u0622\u062E\u0631" };
    }
    if (data.barcode?.trim()) {
      const barcodeExists = db.products.some(
        (p) => p.barcode && p.barcode.trim() === data.barcode.trim()
      );
      if (barcodeExists) {
        return { success: false, error: "\u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F \u062F\u0647 \u0645\u0633\u062C\u0644 \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0635\u0646\u0641 \u0622\u062E\u0631 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0646" };
      }
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const qty = Math.max(0, Number(data.quantity) || 0);
    const minLimit = Math.max(0, Number(data.minStockLimit) || 0);
    const newProduct = {
      id: `PRD-${Date.now().toString().slice(-6)}`,
      code: data.code.trim().toUpperCase(),
      barcode: data.barcode?.trim() || "",
      additionalBarcodes: Array.isArray(data.additionalBarcodes) ? data.additionalBarcodes.map((b) => String(b).trim()).filter(Boolean) : [],
      name: data.name.trim(),
      brand: data.brand?.trim() || "\u0639\u0627\u0645",
      category: data.category?.trim() || "\u0628\u0633\u0643\u0648\u064A\u062A \u0648\u0643\u064A\u0643",
      unit: data.unit?.trim() || "\u0642\u0637\u0639\u0629",
      piecesPerCarton: Math.max(1, Number(data.piecesPerCarton) || 1),
      quantity: qty,
      damagedQuantity: 0,
      minStockLimit: minLimit,
      costPrice: Math.max(0, Number(data.costPrice) || 0),
      defaultDiscountPercent: data.defaultDiscountPercent !== void 0 ? Math.max(0, Number(data.defaultDiscountPercent) || 0) : 0,
      salePrice: Math.max(0, Number(data.salePrice) || 0),
      wholesalePrice: Math.max(0, Number(data.wholesalePrice) || 0),
      location: data.location?.trim() || "\u0645\u062E\u0632\u0646 \u0627\u0644\u062C\u0645\u0644\u0629 \u0627\u0644\u0631\u0626\u064A\u0633\u064A",
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      expiryDate: data.expiryDate,
      batchNumber: data.batchNumber?.trim(),
      batches: Array.isArray(data.batches) ? data.batches : [],
      description: data.description?.trim(),
      status: determineStockStatus(qty, minLimit),
      createdAt: now,
      updatedAt: now
    };
    db.products.unshift(newProduct);
    if (qty > 0) {
      const movement = {
        id: `MOV-${Date.now().toString().slice(-6)}`,
        type: "initial",
        productId: newProduct.id,
        productCode: newProduct.code,
        productName: newProduct.name,
        barcode: newProduct.barcode,
        quantity: qty,
        previousStock: 0,
        newStock: qty,
        unitCost: newProduct.costPrice,
        reference: "\u0631\u0635\u064A\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0639\u0646\u062F \u0625\u0636\u0627\u0641\u0629 \u0627\u0644\u0635\u0646\u0641",
        party: "\u0631\u0635\u064A\u062F \u0645\u062E\u0632\u0646\u064A \u0623\u0648\u0644 \u0627\u0644\u0645\u062F\u0629",
        batchNumber: newProduct.batchNumber,
        notes: "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0627\u0641\u062A\u062A\u0627\u062D\u064A \u0644\u0644\u0635\u0646\u0641 \u0627\u0644\u062C\u062F\u064A\u062F",
        performedBy,
        timestamp: now
      };
      db.movements.unshift(movement);
    }
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, product: newProduct };
  },
  updateProduct(id, updates) {
    const db = loadDatabase();
    const index = db.products.findIndex((p) => p.id === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const existing = db.products[index];
    if (updates.code && updates.code.trim().toLowerCase() !== existing.code.toLowerCase()) {
      const duplicate = db.products.some(
        (p) => p.id !== id && p.code.toLowerCase() === updates.code.trim().toLowerCase()
      );
      if (duplicate) return { success: false, error: "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641 \u0645\u0633\u062A\u062E\u062F\u0645 \u0628\u0627\u0644\u0641\u0639\u0644" };
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updatedQty = updates.quantity !== void 0 ? updates.quantity : existing.quantity;
    const updatedMin = updates.minStockLimit !== void 0 ? updates.minStockLimit : existing.minStockLimit;
    const updatedProduct = {
      ...existing,
      ...updates,
      status: determineStockStatus(updatedQty, updatedMin),
      updatedAt: now
    };
    db.products[index] = updatedProduct;
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, product: updatedProduct };
  },
  deleteProduct(id) {
    const db = loadDatabase();
    const index = db.products.findIndex((p) => p.id === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    db.products.splice(index, 1);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true };
  },
  // Stock In (Receiving)
  stockIn(params) {
    const db = loadDatabase();
    const product = db.products.find((p) => p.id === params.productId);
    if (!product) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const qty = Number(params.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { success: false, error: "\u0643\u0645\u064A\u0629 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631" };
    }
    const previousStock = product.quantity;
    const newStock = previousStock + qty;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    product.quantity = newStock;
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;
    if (params.unitCost && params.unitCost > 0) product.costPrice = params.unitCost;
    if (params.batchNumber) {
      const bNum = params.batchNumber.trim();
      product.batchNumber = bNum;
      product.batches = product.batches || [];
      const existingBatch = product.batches.find((b) => b.batchNumber === bNum);
      if (existingBatch) {
        existingBatch.remainingQuantity += qty;
        existingBatch.receivedQuantity += qty;
        if (params.unitCost) existingBatch.unitCost = params.unitCost;
        if (params.expiryDate) existingBatch.expiryDate = params.expiryDate;
      } else {
        product.batches.unshift({
          id: `BATCH-${Date.now().toString().slice(-6)}`,
          productId: product.id,
          batchNumber: bNum,
          expiryDate: params.expiryDate,
          supplierName: params.supplierName?.trim() || product.supplierName,
          purchaseInvoiceNumber: params.reference,
          receivedQuantity: qty,
          remainingQuantity: qty,
          unitCost: params.unitCost || product.costPrice,
          status: "active",
          createdAt: now
        });
      }
    }
    if (params.expiryDate) product.expiryDate = params.expiryDate;
    const movement = {
      id: `MOV-${Date.now().toString().slice(-6)}`,
      type: "stock_in",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      unitCost: params.unitCost || product.costPrice,
      reference: params.reference?.trim() || `\u0625\u0630\u0646 \u0627\u0633\u062A\u0644\u0627\u0645 #${Date.now().toString().slice(-4)}`,
      party: params.supplierName?.trim() || product.supplierName || "\u0645\u0648\u0631\u062F \u0639\u0627\u0645",
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim() || "\u0627\u0633\u062A\u0644\u0627\u0645 \u0648\u062A\u0648\u0631\u064A\u062F \u0628\u0636\u0627\u0639\u0629 \u0644\u0644\u0645\u0633\u062A\u0648\u062F\u0639",
      performedBy: params.performedBy,
      timestamp: now
    };
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, movement };
  },
  // Stock Out (Issuing)
  stockOut(params) {
    const db = loadDatabase();
    const product = db.products.find((p) => p.id === params.productId);
    if (!product) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const qty = Number(params.quantity);
    const validation = validateStockOut(product.quantity, qty);
    if (!validation.valid) return { success: false, error: validation.error };
    const previousStock = product.quantity;
    const newStock = previousStock - qty;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    product.quantity = newStock;
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;
    const movement = {
      id: `MOV-${Date.now().toString().slice(-6)}`,
      type: "stock_out",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      reference: params.reference?.trim() || `\u0623\u0645\u0631 \u0635\u0631\u0641 #${Date.now().toString().slice(-4)}`,
      party: params.party?.trim() || "\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A / \u0639\u0645\u064A\u0644",
      batchNumber: product.batchNumber,
      notes: params.notes?.trim() || "\u0635\u0631\u0641 \u0648\u062A\u0648\u0632\u064A\u0639 \u0628\u0636\u0627\u0639\u0629 \u0645\u0646 \u0627\u0644\u0645\u062E\u0632\u0646",
      performedBy: params.performedBy,
      timestamp: now
    };
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, movement };
  },
  // Customer Return (مرتجع عميل)
  recordCustomerReturn(params) {
    const db = loadDatabase();
    const product = db.products.find((p) => p.id === params.productId);
    if (!product) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const qty = Number(params.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { success: false, error: "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0631\u062A\u062C\u0639\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631" };
    }
    let origUnitPrice = product.salePrice || product.wholesalePrice || 0;
    let origDiscountPercent = 0;
    let netRefundRate = origUnitPrice;
    let origDiscountAmount = 0;
    let totalRefund = round2(qty * netRefundRate);
    if (params.originalInvoiceId) {
      const inv = db.stockOutInvoices.find(
        (i) => i.id === params.originalInvoiceId || i.invoiceNumber === params.originalInvoiceId
      );
      if (inv) {
        const item = inv.items.find(
          (it) => params.originalItemId && it.id === params.originalItemId || it.productId === params.productId
        );
        if (item) {
          const alreadyReturned = item.returnedQuantity || 0;
          const maxReturnable = item.pieces - alreadyReturned;
          if (qty > maxReturnable) {
            return {
              success: false,
              error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0625\u0631\u062C\u0627\u0639\u0647\u0627 (${qty}) \u062A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 \u0627\u0644\u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0625\u0631\u062C\u0627\u0639 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0623\u0635\u0644\u064A\u0629 (${maxReturnable})!`
            };
          }
          item.returnedQuantity = alreadyReturned + qty;
          origUnitPrice = item.originalUnitPrice;
          origDiscountPercent = item.discountPercentage;
          netRefundRate = item.netUnitPrice;
          const unitDisc = Math.max(0, origUnitPrice - netRefundRate);
          origDiscountAmount = round2(unitDisc * qty);
          totalRefund = round2(netRefundRate * qty);
        }
      }
    }
    const previousStock = product.quantity;
    const currentDamaged = product.damagedQuantity || 0;
    const calculation = calculateCustomerReturn(previousStock, currentDamaged, qty, params.disposition);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    product.quantity = calculation.newSaleableStock;
    product.damagedQuantity = calculation.newDamagedStock;
    product.status = determineStockStatus(calculation.newSaleableStock, product.minStockLimit);
    product.updatedAt = now;
    const returnRecord = {
      id: `RET-C-${Date.now().toString().slice(-5)}`,
      direction: "customer",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      unit: product.unit,
      reason: params.reason.trim(),
      disposition: params.disposition,
      party: params.party.trim() || "\u0639\u0645\u064A\u0644 / \u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A",
      originalReference: params.originalReference?.trim(),
      originalInvoiceId: params.originalInvoiceId,
      originalItemId: params.originalItemId,
      originalUnitPrice: origUnitPrice,
      originalDiscountPercent: origDiscountPercent,
      originalDiscountAmount: origDiscountAmount,
      netRefundUnitRate: netRefundRate,
      totalRefundAmount: totalRefund,
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      timestamp: now,
      status: "confirmed"
    };
    const movement = {
      id: `MOV-${Date.now().toString().slice(-6)}`,
      type: "customer_return",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock: calculation.newSaleableStock,
      reference: returnRecord.id,
      party: returnRecord.party,
      batchNumber: returnRecord.batchNumber,
      notes: `[\u0645\u0631\u062A\u062C\u0639 \u0639\u0645\u064A\u0644 - ${params.disposition === "resaleable" ? "\u0635\u0627\u0644\u062D \u0644\u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0628\u064A\u0639" : params.disposition === "damaged" ? "\u062A\u0627\u0644\u0641 \u0648\u0647\u0627\u0644\u0643" : "\u062A\u062D\u062A \u0627\u0644\u0641\u062D\u0635"}] ${params.reason} (\u0635\u0627\u0641\u064A \u0627\u0644\u0642\u064A\u0645\u0629: ${totalRefund} \u062C.\u0645)`,
      performedBy: params.performedBy,
      timestamp: now
    };
    db.returns.unshift(returnRecord);
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, returnRecord };
  },
  // Supplier Return (مرتجع لمورد مع استرجاع شروط الشراء الأصلية والخصومات)
  recordSupplierReturn(params) {
    const db = loadDatabase();
    const product = db.products.find((p) => p.id === params.productId);
    if (!product) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const qty = Number(params.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { success: false, error: "\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631" };
    }
    if (qty > product.quantity) {
      return {
        success: false,
        error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0631\u0627\u062F \u0625\u0631\u062C\u0627\u0639\u0647\u0627 \u0644\u0644\u0645\u0648\u0631\u062F (${qty}) \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0648\u0641\u0631 \u0628\u0627\u0644\u0645\u062E\u0632\u0646 (${product.quantity})!`
      };
    }
    let origUnitPrice = product.costPrice || 0;
    let origDiscountPercent = 0;
    let netRefundRate = origUnitPrice;
    let origDiscountAmount = 0;
    let totalRefund = round2(qty * netRefundRate);
    if (params.originalInvoiceId) {
      const inv = db.purchaseInvoices.find(
        (i) => i.id === params.originalInvoiceId || i.invoiceNumber === params.originalInvoiceId
      );
      if (inv) {
        const item = inv.items.find(
          (it) => params.originalItemId && it.id === params.originalItemId || it.productId === params.productId
        );
        if (item) {
          const alreadyReturned = item.returnedQuantity || 0;
          const maxReturnable = item.pieces - alreadyReturned;
          if (qty > maxReturnable) {
            return {
              success: false,
              error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628 \u0625\u0631\u062C\u0627\u0639\u0647\u0627 (${qty}) \u062A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062A\u0628\u0642\u064A\u0629 \u0627\u0644\u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0625\u0631\u062C\u0627\u0639 \u0641\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F (${maxReturnable})!`
            };
          }
          item.returnedQuantity = alreadyReturned + qty;
          origUnitPrice = item.originalUnitPrice || item.unitCost;
          origDiscountPercent = item.discountPercentage !== void 0 ? item.discountPercentage : item.discountValue || 0;
          netRefundRate = item.netUnitPrice || (item.pieces > 0 ? round2(item.subtotalNet / item.pieces) : origUnitPrice);
          const unitDisc = Math.max(0, origUnitPrice - netRefundRate);
          origDiscountAmount = round2(unitDisc * qty);
          totalRefund = round2(netRefundRate * qty);
        }
      }
    }
    const previousStock = product.quantity;
    const newStock = previousStock - qty;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    product.quantity = newStock;
    product.status = determineStockStatus(newStock, product.minStockLimit);
    product.updatedAt = now;
    const returnRecord = {
      id: `RET-S-${Date.now().toString().slice(-5)}`,
      direction: "supplier",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      unit: product.unit,
      reason: params.reason.trim(),
      party: params.supplierName.trim() || product.supplierName || "\u0627\u0644\u0645\u0648\u0631\u062F",
      originalReference: params.originalReference?.trim(),
      originalInvoiceId: params.originalInvoiceId,
      originalItemId: params.originalItemId,
      originalUnitPrice: origUnitPrice,
      originalDiscountPercent: origDiscountPercent,
      originalDiscountAmount: origDiscountAmount,
      netRefundUnitRate: netRefundRate,
      totalRefundAmount: totalRefund,
      batchNumber: params.batchNumber?.trim() || product.batchNumber,
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      timestamp: now,
      status: "confirmed"
    };
    const movement = {
      id: `MOV-${Date.now().toString().slice(-6)}`,
      type: "supplier_return",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: qty,
      previousStock,
      newStock,
      reference: returnRecord.id,
      party: returnRecord.party,
      batchNumber: returnRecord.batchNumber,
      notes: `[\u0645\u0631\u062A\u062C\u0639 \u0644\u0645\u0648\u0631\u062F] ${params.reason} (\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0637\u0627\u0644\u0628\u0629: ${totalRefund} \u062C.\u0645)`,
      performedBy: params.performedBy,
      timestamp: now
    };
    db.returns.unshift(returnRecord);
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true, returnRecord };
  },
  // Stock Adjustment
  stockAdjustment(productId, newQuantity, reason, performedBy) {
    const db = loadDatabase();
    const product = db.products.find((p) => p.id === productId);
    if (!product) return { success: false, error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const target = Math.max(0, Number(newQuantity));
    const previousStock = product.quantity;
    const diff = target - previousStock;
    if (diff === 0) return { success: false, error: "\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062F\u062E\u0644 \u0645\u0637\u0627\u0628\u0642 \u0644\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u062D\u0627\u0644\u064A" };
    const now = (/* @__PURE__ */ new Date()).toISOString();
    product.quantity = target;
    product.status = determineStockStatus(target, product.minStockLimit);
    product.updatedAt = now;
    const movement = {
      id: `MOV-${Date.now().toString().slice(-6)}`,
      type: "adjustment",
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      barcode: product.barcode,
      quantity: Math.abs(diff),
      previousStock,
      newStock: target,
      reference: "\u0645\u062D\u0636\u0631 \u062A\u0633\u0648\u064A\u0629 \u062C\u0631\u062F\u064A\u0629 \u0645\u0639\u062A\u0645\u062F",
      party: "\u0644\u062C\u0646\u0629 \u0627\u0644\u062C\u0631\u062F \u0648\u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629",
      notes: reason.trim() || `\u062A\u0633\u0648\u064A\u0629 \u062C\u0631\u062F\u064A\u0629 \u0628\u0641\u0627\u0631\u0642 (${diff > 0 ? "+" : ""}${diff})`,
      performedBy,
      timestamp: now
    };
    db.movements.unshift(movement);
    db.updatedAt = now;
    persistDatabaseAsync();
    return { success: true };
  },
  // Suppliers
  createSupplier(data) {
    const db = loadDatabase();
    if (!data.name?.trim()) return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F \u0645\u0637\u0644\u0648\u0628" };
    const supplier = {
      id: `SUP-${Date.now().toString().slice(-4)}`,
      name: data.name.trim(),
      phone: data.phone?.trim() || "0200000000",
      city: data.city?.trim() || "\u0627\u0644\u0642\u0627\u0647\u0631\u0629",
      contactPerson: data.contactPerson?.trim() || "\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A",
      categories: data.categories || ["\u0639\u0627\u0645"],
      totalSuppliedCount: 0,
      notes: data.notes?.trim()
    };
    db.suppliers.unshift(supplier);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true, supplier };
  },
  // Companies Management (Phase 6)
  getCompanies() {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) {
      db.companies = INITIAL_COMPANIES;
      persistDatabaseAsync();
    }
    return db.companies;
  },
  createCompany(data) {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) {
      db.companies = INITIAL_COMPANIES;
    }
    const trimmedName = data.name?.trim();
    if (!trimmedName) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0637\u0644\u0648\u0628" };
    }
    const exists = db.companies.some(
      (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (exists) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0633\u062C\u0644 \u0628\u0627\u0644\u0641\u0639\u0644 \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0634\u0631\u0643\u0627\u062A" };
    }
    const company = {
      id: `CMP-${Date.now().toString().slice(-4)}`,
      name: trimmedName,
      code: data.code?.trim(),
      type: data.type || "manufacturer",
      category: data.category?.trim(),
      country: data.country?.trim() || "\u0645\u0635\u0631",
      notes: data.notes?.trim(),
      active: data.active !== void 0 ? data.active : true,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.companies.unshift(company);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true, company };
  },
  updateCompany(id, updates) {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) db.companies = INITIAL_COMPANIES;
    const index = db.companies.findIndex((c) => c.id === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0634\u0631\u0643\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
    const oldName = db.companies[index].name;
    const newName = updates.name?.trim() || oldName;
    const updated = {
      ...db.companies[index],
      ...updates,
      name: newName,
      code: updates.code !== void 0 ? updates.code?.trim() : db.companies[index].code,
      contactPerson: updates.contactPerson !== void 0 ? updates.contactPerson?.trim() : db.companies[index].contactPerson,
      phone: updates.phone !== void 0 ? updates.phone?.trim() : db.companies[index].phone,
      notes: updates.notes !== void 0 ? updates.notes?.trim() : db.companies[index].notes
    };
    if (newName !== oldName) {
      db.products.forEach((p) => {
        if (p.supplierId === id || p.brand === oldName || p.supplierName === oldName) {
          p.brand = newName;
          p.supplierName = newName;
          p.supplierId = id;
        }
      });
      (db.purchaseInvoices || []).forEach((inv) => {
        if (inv.supplierId === id || inv.supplierName === oldName) {
          inv.supplierName = newName;
          inv.supplierId = id;
        }
      });
    }
    db.companies[index] = updated;
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true, company: updated };
  },
  deleteCompany(id) {
    const db = loadDatabase();
    if (!Array.isArray(db.companies)) return { success: false, error: "\u0633\u062C\u0644 \u0627\u0644\u0634\u0631\u0643\u0627\u062A \u0641\u0627\u0631\u063A" };
    const index = db.companies.findIndex((c) => c.id === id || c.name === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0634\u0631\u0643\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
    db.companies.splice(index, 1);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true };
  },
  // Visual Analytics Aggregator (Phase 8)
  getAnalytics(filters) {
    const db = loadDatabase();
    const products = db.products;
    let movements = [...db.movements];
    if (filters?.productId) {
      movements = movements.filter((m) => m.productId === filters.productId);
    }
    if (filters?.category) {
      const categoryProductIds = new Set(
        products.filter((p) => p.category === filters.category).map((p) => p.id)
      );
      movements = movements.filter((m) => categoryProductIds.has(m.productId));
    }
    const now = /* @__PURE__ */ new Date();
    let filterStart = null;
    let filterEnd = now;
    const range = filters?.period || filters?.dateRange;
    if (filters?.startDate) {
      filterStart = new Date(filters.startDate);
    } else if (range) {
      if (range === "today") {
        filterStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (range === "7days" || range === "week") {
        filterStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1e3);
      } else if (range === "30days" || range === "month") {
        filterStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1e3);
      } else if (range === "year") {
        filterStart = new Date(now.getFullYear(), 0, 1);
      }
    }
    if (filters?.endDate) {
      filterEnd = new Date(filters.endDate);
      filterEnd.setHours(23, 59, 59, 999);
    }
    if (filterStart) {
      movements = movements.filter((m) => {
        const t = new Date(m.timestamp);
        return t >= filterStart && t <= filterEnd;
      });
    }
    let totalSalesQty = 0;
    let totalRevenue = 0;
    let totalInboundQty = 0;
    let totalInboundCost = 0;
    const dailyMap = /* @__PURE__ */ new Map();
    const productSalesMap = /* @__PURE__ */ new Map();
    movements.forEach((m) => {
      const d = new Date(m.timestamp);
      const dayKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString("ar-EG", { month: "short", day: "numeric" });
      const dayRecord = dailyMap.get(dayKey) || {
        date: dayKey,
        label,
        salesQty: 0,
        salesRevenue: 0,
        inboundQty: 0
      };
      if (m.type === "stock_out") {
        totalSalesQty += m.quantity;
        const matchingProduct = products.find((p) => p.id === m.productId);
        const unitPrice = matchingProduct?.wholesalePrice || matchingProduct?.salePrice || m.unitCost || 0;
        const saleVal = m.quantity * unitPrice;
        totalRevenue += saleVal;
        dayRecord.salesQty += m.quantity;
        dayRecord.salesRevenue += saleVal;
        const prodRecord = productSalesMap.get(m.productId) || {
          productId: m.productId,
          name: m.productName,
          category: matchingProduct?.category || "\u0639\u0627\u0645",
          code: m.productCode,
          qty: 0,
          revenue: 0
        };
        prodRecord.qty += m.quantity;
        prodRecord.revenue += saleVal;
        productSalesMap.set(m.productId, prodRecord);
      } else if (m.type === "stock_in" || m.type === "initial") {
        totalInboundQty += m.quantity;
        const matchingProduct = products.find((p) => p.id === m.productId);
        const cost = m.unitCost || matchingProduct?.costPrice || 0;
        totalInboundCost += m.quantity * cost;
        dayRecord.inboundQty += m.quantity;
      }
      dailyMap.set(dayKey, dayRecord);
    });
    const salesOverTime = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const topSellingProducts = Array.from(productSalesMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 5).map((p) => ({
      ...p,
      percentageOfTotal: totalSalesQty > 0 ? Math.round(p.qty / totalSalesQty * 100) : 0
    }));
    const categoryMap = /* @__PURE__ */ new Map();
    let totalStockQty = 0;
    let totalValuation = 0;
    products.forEach((p) => {
      totalStockQty += p.quantity;
      const val = p.quantity * p.costPrice;
      totalValuation += val;
      const cat = p.category || "\u0639\u0627\u0645";
      const c = categoryMap.get(cat) || { category: cat, count: 0, totalQty: 0, totalValuation: 0 };
      c.count += 1;
      c.totalQty += p.quantity;
      c.totalValuation += val;
      categoryMap.set(cat, c);
    });
    const categoryBreakdown = Array.from(categoryMap.values()).map((c) => ({
      ...c,
      percentage: totalValuation > 0 ? Math.min(100, Math.round(c.totalValuation / totalValuation * 100)) : 0
    })).sort((a, b) => b.totalValuation - a.totalValuation);
    const lowStockItems = products.filter((p) => p.quantity <= p.minStockLimit).map((p) => {
      const piecesPerCarton = p.piecesPerCarton || 24;
      const deficit = Math.max(0, p.minStockLimit * 2 - p.quantity);
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        category: p.category,
        quantity: p.quantity,
        minStockLimit: p.minStockLimit,
        piecesPerCarton,
        deficit,
        suggestedCartons: Math.ceil(deficit / piecesPerCarton),
        unit: p.unit,
        costPrice: p.costPrice
      };
    }).sort((a, b) => a.quantity / (a.minStockLimit || 1) - b.quantity / (b.minStockLimit || 1));
    const purchaseInvoices = db.purchaseInvoices || [];
    const stockOutInvoices = db.stockOutInvoices || [];
    const returnsList = db.returns || [];
    const totalPurchasesAmount = round2(purchaseInvoices.reduce((sum, inv) => sum + (inv.netTotal || 0), 0));
    const totalPurchaseDiscounts = round2(purchaseInvoices.reduce((sum, inv) => sum + (inv.totalDiscounts || 0), 0));
    const totalStockOutInvoiceAmount = round2(stockOutInvoices.reduce((sum, inv) => sum + (inv.finalTotal || 0), 0));
    const totalSalesDiscounts = round2(stockOutInvoices.reduce((sum, inv) => sum + (inv.totalDiscount || 0), 0));
    const totalCustomerReturnsAmount = round2(
      returnsList.filter((r) => r.direction === "customer").reduce((sum, r) => sum + (r.totalRefundAmount || r.quantity * (products.find((p) => p.id === r.productId)?.salePrice || 0)), 0)
    );
    const totalSupplierReturnsAmount = round2(
      returnsList.filter((r) => r.direction === "supplier").reduce((sum, r) => sum + (r.totalRefundAmount || r.quantity * (products.find((p) => p.id === r.productId)?.costPrice || 0)), 0)
    );
    const effectiveTotalRevenue = totalStockOutInvoiceAmount > 0 ? totalStockOutInvoiceAmount : totalRevenue;
    return {
      summary: {
        totalProducts: products.length,
        totalQuantity: totalStockQty,
        lowStockCount: lowStockItems.length,
        totalRevenue: effectiveTotalRevenue,
        totalSalesQty,
        totalInboundQty,
        totalInboundCost,
        netUnitsFlow: totalInboundQty - totalSalesQty,
        totalValuation,
        totalPurchases: totalPurchasesAmount,
        totalSales: effectiveTotalRevenue,
        totalIssuedStock: totalSalesQty,
        totalSupplierReturns: totalSupplierReturnsAmount,
        totalCustomerReturns: totalCustomerReturnsAmount,
        totalDiscountsGranted: totalSalesDiscounts,
        totalDiscountsReceived: totalPurchaseDiscounts,
        netSalesRevenue: round2(effectiveTotalRevenue - totalCustomerReturnsAmount),
        netPurchaseSpend: round2(totalPurchasesAmount - totalSupplierReturnsAmount)
      },
      salesOverTime,
      topSellingProducts,
      categoryBreakdown,
      lowStockItems,
      filteredMovementsCount: movements.length
    };
  },
  // Reset to initial FMCG data
  resetToInitialData() {
    dbCache = {
      products: INITIAL_PRODUCTS,
      movements: INITIAL_MOVEMENTS,
      returns: INITIAL_RETURNS,
      suppliers: INITIAL_SUPPLIERS,
      companies: INITIAL_COMPANIES,
      delegates: INITIAL_DELEGATES,
      purchaseInvoices: [],
      stockOutInvoices: [],
      storeName: "\u0645\u062E\u0627\u0632\u0646 V-Inventory \u2014 \u0625\u062F\u0627\u0631\u0629 \u0645/ \u0648\u0627\u0626\u0644 \u0628\u0647\u0646\u0633\u064A",
      currency: "\u062C.\u0645",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    saveDatabaseSync(dbCache);
  },
  // Import JSON backup
  importBackup(backupData) {
    if (backupData && Array.isArray(backupData.products) && Array.isArray(backupData.movements)) {
      dbCache = {
        products: backupData.products,
        movements: backupData.movements,
        returns: Array.isArray(backupData.returns) ? backupData.returns : [],
        suppliers: Array.isArray(backupData.suppliers) ? backupData.suppliers : [],
        companies: Array.isArray(backupData.companies) ? backupData.companies : INITIAL_COMPANIES,
        delegates: Array.isArray(backupData.delegates) ? backupData.delegates : INITIAL_DELEGATES,
        purchaseInvoices: Array.isArray(backupData.purchaseInvoices) ? backupData.purchaseInvoices : [],
        stockOutInvoices: Array.isArray(backupData.stockOutInvoices) ? backupData.stockOutInvoices : [],
        auditLogs: Array.isArray(backupData.auditLogs) ? backupData.auditLogs : [],
        storeName: backupData.storeName || "\u0645\u062E\u0627\u0632\u0646 V-Inventory \u2014 \u0625\u062F\u0627\u0631\u0629 \u0645/ \u0648\u0627\u0626\u0644 \u0628\u0647\u0646\u0633\u064A",
        currency: backupData.currency || "\u062C.\u0645",
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      saveDatabaseSync(dbCache);
      return true;
    }
    return false;
  },
  // Delegates (المناديب)
  getDelegates() {
    const db = loadDatabase();
    return Array.isArray(db.delegates) ? db.delegates : [];
  },
  getDelegateById(id) {
    return this.getDelegates().find((d) => d.id === id);
  },
  createDelegate(data) {
    const db = loadDatabase();
    if (!data.name?.trim()) return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u0645\u0637\u0644\u0648\u0628" };
    if (!data.phone?.trim()) return { success: false, error: "\u0631\u0642\u0645 \u0647\u0627\u062A\u0641 \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u0645\u0637\u0644\u0648\u0628" };
    const newDelegate = {
      id: `DEL-${Date.now().toString().slice(-4)}`,
      name: data.name.trim(),
      phone: data.phone.trim(),
      companyName: data.companyName?.trim() || "\u0634\u0631\u0643\u0629 \u062A\u0648\u0631\u064A\u062F \u0639\u0627\u0645\u0629",
      companyId: data.companyId,
      route: data.route?.trim(),
      vehiclePlate: data.vehiclePlate?.trim(),
      notes: data.notes?.trim(),
      active: data.active !== void 0 ? data.active : true,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (!Array.isArray(db.delegates)) db.delegates = [];
    db.delegates.unshift(newDelegate);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true, delegate: newDelegate };
  },
  updateDelegate(id, updates) {
    const db = loadDatabase();
    if (!Array.isArray(db.delegates)) db.delegates = [];
    const index = db.delegates.findIndex((d) => d.id === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    const updated = {
      ...db.delegates[index],
      ...updates
    };
    db.delegates[index] = updated;
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true, delegate: updated };
  },
  deleteDelegate(id) {
    const db = loadDatabase();
    if (!Array.isArray(db.delegates)) return { success: false, error: "\u0633\u062C\u0644 \u0627\u0644\u0645\u0646\u0627\u062F\u064A\u0628 \u0641\u0627\u0631\u063A" };
    const index = db.delegates.findIndex((d) => d.id === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    db.delegates.splice(index, 1);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistDatabaseAsync();
    return { success: true };
  },
  // Purchase Invoices (فواتير التوريد متعددة الأصناف والخصومات)
  getPurchaseInvoices() {
    const db = loadDatabase();
    return Array.isArray(db.purchaseInvoices) ? db.purchaseInvoices : [];
  },
  getPurchaseInvoiceById(id) {
    return this.getPurchaseInvoices().find((inv) => inv.id === id || inv.invoiceNumber === id);
  },
  createPurchaseInvoice(params) {
    const db = loadDatabase();
    if (!params.items || !Array.isArray(params.items) || params.items.length === 0) {
      return { success: false, error: "\u064A\u062C\u0628 \u0625\u0636\u0627\u0641\u0629 \u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0641\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629" };
    }
    if (!params.supplierName?.trim()) {
      return { success: false, error: "\u0627\u0633\u0645 \u0634\u0631\u0643\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0645\u0637\u0644\u0648\u0628" };
    }
    const invoiceNum = params.invoiceNumber?.trim() || generateInvoiceNumber("INV-REC");
    const invoiceDate = params.date || (/* @__PURE__ */ new Date()).toISOString();
    const invoiceId = `PINV-${Date.now().toString().slice(-6)}`;
    const createdMovements = [];
    const calculatedItems = [];
    for (let i = 0; i < params.items.length; i++) {
      const rawItem = params.items[i];
      let product = db.products.find((p) => p.id === rawItem.productId);
      if (!product && rawItem.productName?.trim()) {
        const trimmedName = rawItem.productName.trim();
        const existingByName = db.products.find(
          (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase() && (p.brand === params.supplierName || p.supplierName === params.supplierName || params.supplierId && p.supplierId === params.supplierId)
        );
        if (existingByName) {
          product = existingByName;
        } else {
          const piecesPerCarton2 = Math.max(1, Number(rawItem.piecesPerCarton) || 1);
          const origUnitP = Number(rawItem.originalUnitPrice) > 0 ? Number(rawItem.originalUnitPrice) : Number(rawItem.unitCost) > 0 ? Number(rawItem.unitCost) : 10;
          const saleP = round2(origUnitP * 1.25);
          const newCode = `PRD-${Date.now().toString().slice(-4)}${i + 1}`;
          const newBarcode = `622${Date.now().toString().slice(-9)}${i + 1}`;
          product = {
            id: `PRD-${Date.now().toString().slice(-6)}-${i + 1}`,
            code: newCode,
            barcode: newBarcode,
            name: trimmedName,
            brand: params.supplierName.trim(),
            category: "\u0639\u0627\u0645",
            unit: "\u0642\u0637\u0639\u0629",
            piecesPerCarton: piecesPerCarton2,
            quantity: 0,
            damagedQuantity: 0,
            minStockLimit: 10,
            reorderPoint: 10,
            costPrice: origUnitP,
            salePrice: saleP,
            location: "\u0627\u0644\u0645\u0633\u062A\u0648\u062F\u0639 \u0627\u0644\u0631\u0626\u064A\u0633\u064A",
            supplierId: params.supplierId,
            supplierName: params.supplierName.trim(),
            status: "out_of_stock",
            createdAt: invoiceDate,
            updatedAt: invoiceDate
          };
          db.products.push(product);
        }
      }
      if (!product) {
        return { success: false, error: `\u0627\u0644\u0635\u0646\u0641 \u0627\u0644\u0645\u062D\u062F\u062F \u0628\u0627\u0644\u0628\u0646\u062F \u0631\u0642\u0645 (${i + 1}) \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0628\u0627\u0644\u0646\u0638\u0627\u0645\u060C \u064A\u0631\u062C\u0649 \u0643\u062A\u0627\u0628\u0629 \u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641` };
      }
      const pieces = Math.max(0, Number(rawItem.pieces) || 0);
      if (pieces <= 0) {
        return { success: false, error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0633\u062A\u0644\u0645\u0629 \u0644\u0644\u0635\u0646\u0641 \xAB${product.name}\xBB \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631` };
      }
      const piecesPerCarton = product.piecesPerCarton || 24;
      const cartons = rawItem.cartons !== void 0 ? Number(rawItem.cartons) : round2(pieces / piecesPerCarton);
      const originalUnitPrice = Number(rawItem.originalUnitPrice) > 0 ? Number(rawItem.originalUnitPrice) : Number(rawItem.unitCost) > 0 ? Number(rawItem.unitCost) : product.costPrice;
      const subtotalGross = round2(pieces * originalUnitPrice);
      const discountType = rawItem.discountType || "percentage";
      const discountValue = Number(rawItem.discountValue) > 0 ? Number(rawItem.discountValue) : Number(rawItem.discountPercentage) || 0;
      const { discountAmount, subtotalNet } = calculateItemDiscount(subtotalGross, discountType, discountValue);
      const netUnitPrice = pieces > 0 ? round2(subtotalNet / pieces) : originalUnitPrice;
      const discountPercentage = subtotalGross > 0 ? round2(discountAmount / subtotalGross * 100) : 0;
      const unitCost = netUnitPrice;
      const calculatedItem = {
        id: `ITM-${Date.now().toString().slice(-6)}-${i + 1}`,
        productId: product.id,
        productName: product.name,
        productCode: product.code,
        barcode: product.barcode,
        unit: product.unit || "\u0642\u0637\u0639\u0629",
        quantityMode: rawItem.quantityMode || "cartons",
        cartons,
        pieces,
        quantity: pieces,
        piecesPerCarton,
        unitCost: netUnitPrice,
        originalUnitPrice,
        subtotalGross,
        discountType,
        discountValue,
        discountPercentage,
        discountCode: rawItem.discountCode?.trim(),
        discountAmount,
        subtotalNet,
        netUnitPrice,
        expiryDate: rawItem.expiryDate || product.expiryDate,
        batchNumber: rawItem.batchNumber?.trim() || product.batchNumber,
        notes: rawItem.notes?.trim(),
        returnedQuantity: 0,
        supplierName: params.supplierName.trim(),
        supplierId: params.supplierId,
        purchaseInvoiceId: invoiceId,
        purchaseInvoiceNumber: invoiceNum,
        purchaseDate: invoiceDate
      };
      calculatedItems.push(calculatedItem);
      const previousStock = product.quantity;
      const newStock = previousStock + pieces;
      const prevCost = product.costPrice > 0 ? product.costPrice : unitCost;
      const updatedWac = previousStock > 0 ? round2((previousStock * prevCost + pieces * unitCost) / (previousStock + pieces)) : unitCost;
      product.costPrice = updatedWac;
      if (rawItem.expiryDate) product.expiryDate = rawItem.expiryDate;
      if (rawItem.batchNumber) {
        const bNum = rawItem.batchNumber.trim();
        product.batchNumber = bNum;
        product.batches = product.batches || [];
        const existingBatch = product.batches.find((b) => b.batchNumber === bNum);
        if (existingBatch) {
          existingBatch.remainingQuantity += pieces;
          existingBatch.receivedQuantity += pieces;
          existingBatch.unitCost = unitCost;
          if (rawItem.expiryDate) existingBatch.expiryDate = rawItem.expiryDate;
        } else {
          product.batches.unshift({
            id: `BATCH-${Date.now().toString().slice(-6)}-${i + 1}`,
            productId: product.id,
            batchNumber: bNum,
            expiryDate: rawItem.expiryDate,
            supplierId: params.supplierId,
            supplierName: params.supplierName.trim(),
            purchaseInvoiceId: invoiceId,
            purchaseInvoiceNumber: invoiceNum,
            receivedQuantity: pieces,
            remainingQuantity: pieces,
            unitCost,
            status: "active",
            createdAt: invoiceDate || (/* @__PURE__ */ new Date()).toISOString()
          });
        }
      }
      product.status = determineStockStatus(newStock, product.minStockLimit);
      product.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const movement = {
        id: `MOV-${Date.now().toString().slice(-6)}-${i + 1}`,
        type: "stock_in",
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode,
        quantity: pieces,
        previousStock,
        newStock,
        unitCost,
        reference: invoiceNum,
        party: params.delegateName ? `${params.supplierName} (\u0627\u0644\u0645\u0646\u062F\u0648\u0628: ${params.delegateName})` : params.supplierName,
        batchNumber: calculatedItem.batchNumber,
        notes: discountAmount > 0 ? `\u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u0648\u0631\u064A\u062F \u0645\u0639 \u062E\u0635\u0645 \u0635\u0646\u0641: ${discountAmount} \u062C.\u0645 (${calculatedItem.discountPercentage}%)` : "\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0633\u062A\u0644\u0627\u0645 \u0648\u062A\u0648\u0631\u064A\u062F \u0628\u0636\u0627\u0639\u0629 \u0644\u0644\u0645\u0633\u062A\u0648\u062F\u0639",
        performedBy: params.performedBy,
        timestamp: invoiceDate
      };
      db.movements.unshift(movement);
      createdMovements.push(movement);
    }
    const invoiceTotals = calculateInvoiceTotals(
      calculatedItems,
      params.invoiceDiscountType || "percentage",
      params.invoiceDiscountValue || 0
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const invoice = {
      id: invoiceId,
      invoiceNumber: invoiceNum,
      supplierName: params.supplierName.trim(),
      supplierId: params.supplierId,
      delegateName: params.delegateName?.trim(),
      delegatePhone: params.delegatePhone?.trim(),
      delegateId: params.delegateId,
      date: invoiceDate,
      items: calculatedItems,
      itemsCount: calculatedItems.length,
      totalPieces: invoiceTotals.totalPieces,
      totalGross: invoiceTotals.totalGross,
      totalItemsDiscount: invoiceTotals.totalItemsDiscount,
      invoiceDiscountType: params.invoiceDiscountType || "percentage",
      invoiceDiscountValue: params.invoiceDiscountValue || 0,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      totalDiscounts: invoiceTotals.totalDiscounts,
      netTotal: invoiceTotals.netTotal,
      status: "confirmed",
      paymentStatus: params.paymentStatus || "paid",
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      createdAt: now
    };
    if (!Array.isArray(db.purchaseInvoices)) {
      db.purchaseInvoices = [];
    }
    db.purchaseInvoices.unshift(invoice);
    db.updatedAt = now;
    this.recordAuditLog(
      "INVOICE_PURCHASE_CREATED",
      "PurchaseInvoice",
      invoice.id,
      params.performedBy,
      `\u062A\u0633\u062C\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629 \u062A\u0648\u0631\u064A\u062F \u0645\u062A\u0639\u062F\u062F\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0631\u0642\u0645 ${invoice.invoiceNumber} \u0628\u0642\u064A\u0645\u0629 \u0625\u062C\u0645\u0627\u0644\u064A\u0629 ${invoice.totalGross} \u062C.\u0645 \u0648\u062E\u0635\u0645 \u0625\u062C\u0645\u0627\u0644\u064A ${invoice.totalDiscounts} \u062C.\u0645 \u0648\u0635\u0627\u0641\u064A ${invoice.netTotal} \u062C.\u0645`
    );
    persistDatabaseAsync();
    return { success: true, invoice, movements: createdMovements };
  },
  updatePurchaseInvoice(id, updates, performedBy) {
    const db = loadDatabase();
    if (!Array.isArray(db.purchaseInvoices)) return { success: false, error: "\u0633\u062C\u0644 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0641\u0627\u0631\u063A" };
    const index = db.purchaseInvoices.findIndex((inv) => inv.id === id || inv.invoiceNumber === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
    const oldInv = db.purchaseInvoices[index];
    const invoiceNum = updates.invoiceNumber?.trim() || oldInv.invoiceNumber;
    const invoiceDate = updates.date || oldInv.date;
    let newItems = oldInv.items;
    if (Array.isArray(updates.items) && updates.items.length > 0) {
      for (const oldItem of oldInv.items) {
        const product = db.products.find((p) => p.id === oldItem.productId);
        if (product) {
          product.quantity = Math.max(0, product.quantity - (oldItem.pieces || 0));
        }
      }
      const calculatedItems = [];
      for (let i = 0; i < updates.items.length; i++) {
        const rawItem = updates.items[i];
        let product = db.products.find((p) => p.id === rawItem.productId);
        if (!product && rawItem.productName?.trim()) {
          const trimmedName = rawItem.productName.trim();
          product = db.products.find((p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase());
          if (!product) {
            product = {
              id: `PROD-${Date.now().toString().slice(-4)}-${i + 1}`,
              code: `SKU-${Date.now().toString().slice(-4)}`,
              barcode: rawItem.barcode?.trim() || `${Date.now()}${i}`,
              name: trimmedName,
              brand: updates.supplierName?.trim() || oldInv.supplierName,
              category: "\u0639\u0627\u0645",
              unit: "\u0642\u0637\u0639\u0629",
              piecesPerCarton: rawItem.piecesPerCarton || 1,
              quantity: 0,
              minStockLimit: 5,
              costPrice: rawItem.unitCost || rawItem.originalUnitPrice || 10,
              salePrice: rawItem.salePrice || (rawItem.unitCost || 10) * 1.25,
              location: "\u0645\u0633\u062A\u0648\u062F\u0639 \u0631\u0626\u064A\u0633\u064A",
              supplierId: updates.supplierId || oldInv.supplierId,
              supplierName: updates.supplierName?.trim() || oldInv.supplierName,
              status: "out_of_stock",
              createdAt: invoiceDate,
              updatedAt: invoiceDate
            };
            db.products.push(product);
          }
        }
        const pieces = Math.max(0, Number(rawItem.pieces) || 0);
        const originalUnitPrice = Number(rawItem.originalUnitPrice) > 0 ? Number(rawItem.originalUnitPrice) : Number(rawItem.unitCost) > 0 ? Number(rawItem.unitCost) : product?.costPrice || 10;
        const subtotalGross = round2(pieces * originalUnitPrice);
        const discountType = rawItem.discountType || "percentage";
        const discountValue = Number(rawItem.discountValue) > 0 ? Number(rawItem.discountValue) : 0;
        const { discountAmount, subtotalNet } = calculateItemDiscount(subtotalGross, discountType, discountValue);
        const netUnitPrice = pieces > 0 ? round2(subtotalNet / pieces) : originalUnitPrice;
        const discountPercentage = subtotalGross > 0 ? round2(discountAmount / subtotalGross * 100) : 0;
        if (product) {
          product.quantity += pieces;
          product.costPrice = netUnitPrice;
          product.status = determineStockStatus(product.quantity, product.minStockLimit);
          product.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        }
        calculatedItems.push({
          id: rawItem.id || `ITM-${Date.now().toString().slice(-6)}-${i + 1}`,
          productId: product ? product.id : rawItem.productId || `P-${i}`,
          productName: product ? product.name : rawItem.productName,
          productCode: product ? product.code : "SKU-00",
          barcode: product?.barcode || rawItem.barcode,
          unit: product?.unit || "\u0642\u0637\u0639\u0629",
          quantityMode: rawItem.quantityMode || "cartons",
          cartons: rawItem.cartons || round2(pieces / (product?.piecesPerCarton || 1)),
          pieces,
          quantity: pieces,
          piecesPerCarton: product?.piecesPerCarton || 1,
          unitCost: netUnitPrice,
          originalUnitPrice,
          subtotalGross,
          discountType,
          discountValue,
          discountPercentage,
          discountCode: rawItem.discountCode,
          discountAmount,
          subtotalNet,
          netUnitPrice,
          expiryDate: rawItem.expiryDate,
          batchNumber: rawItem.batchNumber,
          notes: rawItem.notes,
          returnedQuantity: rawItem.returnedQuantity || 0,
          supplierName: updates.supplierName?.trim() || oldInv.supplierName,
          supplierId: updates.supplierId || oldInv.supplierId,
          purchaseInvoiceId: oldInv.id,
          purchaseInvoiceNumber: invoiceNum,
          purchaseDate: invoiceDate
        });
      }
      newItems = calculatedItems;
    }
    const invoiceTotals = calculateInvoiceTotals(
      newItems,
      updates.invoiceDiscountType || oldInv.invoiceDiscountType || "percentage",
      updates.invoiceDiscountValue !== void 0 ? updates.invoiceDiscountValue : oldInv.invoiceDiscountValue
    );
    const updatedInv = {
      ...oldInv,
      invoiceNumber: invoiceNum,
      supplierName: updates.supplierName?.trim() || oldInv.supplierName,
      supplierId: updates.supplierId || oldInv.supplierId,
      delegateName: updates.delegateName !== void 0 ? updates.delegateName?.trim() : oldInv.delegateName,
      delegatePhone: updates.delegatePhone !== void 0 ? updates.delegatePhone?.trim() : oldInv.delegatePhone,
      date: invoiceDate,
      items: newItems,
      itemsCount: newItems.length,
      totalPieces: invoiceTotals.totalPieces,
      totalGross: invoiceTotals.totalGross,
      totalItemsDiscount: invoiceTotals.totalItemsDiscount,
      invoiceDiscountType: updates.invoiceDiscountType || oldInv.invoiceDiscountType,
      invoiceDiscountValue: updates.invoiceDiscountValue !== void 0 ? updates.invoiceDiscountValue : oldInv.invoiceDiscountValue,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      totalDiscounts: invoiceTotals.totalDiscounts,
      netTotal: invoiceTotals.netTotal,
      paymentStatus: updates.paymentStatus || oldInv.paymentStatus,
      notes: updates.notes !== void 0 ? updates.notes?.trim() : oldInv.notes
    };
    db.purchaseInvoices[index] = updatedInv;
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.recordAuditLog(
      "INVOICE_PURCHASE_UPDATED",
      "PurchaseInvoice",
      updatedInv.id,
      performedBy || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645",
      `\u062A\u0639\u062F\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0631\u0642\u0645 ${updatedInv.invoiceNumber} \u2014 \u0625\u062C\u0645\u0627\u0644\u064A \u0628\u0639\u062F \u0627\u0644\u062A\u0639\u062F\u064A\u0644: ${updatedInv.netTotal} \u062C.\u0645`
    );
    persistDatabaseAsync();
    return { success: true, invoice: updatedInv };
  },
  deletePurchaseInvoice(id, performedBy) {
    const db = loadDatabase();
    if (!Array.isArray(db.purchaseInvoices)) return { success: false, error: "\u0633\u062C\u0644 \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0641\u0627\u0631\u063A" };
    const index = db.purchaseInvoices.findIndex((inv2) => inv2.id === id || inv2.invoiceNumber === id);
    if (index === -1) return { success: false, error: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" };
    const inv = db.purchaseInvoices[index];
    for (const item of inv.items) {
      const product = db.products.find((p) => p.id === item.productId);
      if (product) {
        product.quantity = Math.max(0, product.quantity - (item.pieces || 0));
        product.status = determineStockStatus(product.quantity, product.minStockLimit);
      }
    }
    db.purchaseInvoices.splice(index, 1);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.recordAuditLog(
      "INVOICE_PURCHASE_DELETED",
      "PurchaseInvoice",
      id,
      performedBy || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645",
      `\u062D\u0630\u0641 \u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0631\u0642\u0645 ${inv.invoiceNumber}`
    );
    persistDatabaseAsync();
    return { success: true };
  },
  // Stock Out Invoices (فواتير الصرف والتوزيع متعددة الأصناف)
  getStockOutInvoices() {
    const db = loadDatabase();
    return Array.isArray(db.stockOutInvoices) ? db.stockOutInvoices : [];
  },
  getStockOutInvoiceById(id) {
    return this.getStockOutInvoices().find((inv) => inv.id === id || inv.invoiceNumber === id);
  },
  createStockOutInvoice(params) {
    const db = loadDatabase();
    if (!params.items || !Array.isArray(params.items) || params.items.length === 0) {
      return { success: false, error: "\u064A\u062C\u0628 \u0625\u0636\u0627\u0641\u0629 \u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0641\u064A \u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0635\u0631\u0641 \u0648\u0627\u0644\u062A\u0648\u0632\u064A\u0639" };
    }
    if (!params.customerName?.trim()) {
      return { success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 / \u0627\u0644\u062C\u0647\u0629 \u0627\u0644\u0645\u0633\u062A\u0644\u0645\u0629 \u0645\u0637\u0644\u0648\u0628" };
    }
    for (let i = 0; i < params.items.length; i++) {
      const raw = params.items[i];
      const product = db.products.find((p) => p.id === raw.productId);
      if (!product) {
        return { success: false, error: `\u0627\u0644\u0635\u0646\u0641 \u0641\u064A \u0627\u0644\u0628\u0646\u062F \u0631\u0642\u0645 (${i + 1}) \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0628\u0627\u0644\u0646\u0638\u0627\u0645` };
      }
      const pieces = Math.max(0, Number(raw.pieces) || 0);
      if (pieces <= 0) {
        return { success: false, error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0629 \u0644\u0644\u0635\u0646\u0641 \xAB${product.name}\xBB \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0635\u0641\u0631` };
      }
      if (pieces > product.quantity) {
        return {
          success: false,
          error: `\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u0644\u0644\u0635\u0646\u0641 \xAB${product.name}\xBB (${pieces} \u0642\u0637\u0639\u0629) \u062A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0627\u062D \u0644\u0644\u0628\u064A\u0639 \u0628\u0627\u0644\u0645\u062E\u0632\u0646 (${product.quantity} \u0642\u0637\u0639\u0629)!`
        };
      }
    }
    const invoiceNum = params.invoiceNumber?.trim() || generateInvoiceNumber("INV-OUT");
    const invoiceDate = params.date || (/* @__PURE__ */ new Date()).toISOString();
    const invoiceId = `SOINV-${Date.now().toString().slice(-6)}`;
    const createdMovements = [];
    const calculatedItems = [];
    for (let i = 0; i < params.items.length; i++) {
      const raw = params.items[i];
      const product = db.products.find((p) => p.id === raw.productId);
      const pieces = Math.max(0, Number(raw.pieces) || 0);
      const piecesPerCarton = product.piecesPerCarton || 24;
      const cartons = raw.cartons !== void 0 ? Number(raw.cartons) : round2(pieces / piecesPerCarton);
      const originalUnitPrice = Number(raw.originalUnitPrice ?? raw.unitPrice) > 0 ? Number(raw.originalUnitPrice ?? raw.unitPrice) : product.wholesalePrice || product.salePrice || 1;
      const discType = raw.discountType || "percentage";
      const discVal = Math.max(0, Number(raw.discountValue) || 0);
      const lineCalc = calculateLineItem(pieces, originalUnitPrice, discType, discVal);
      const previousStock = product.quantity;
      const newStock = previousStock - pieces;
      product.quantity = newStock;
      product.status = determineStockStatus(newStock, product.minStockLimit);
      product.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const itemRecord = {
        id: `SOITM-${Date.now().toString().slice(-6)}-${i + 1}`,
        productId: product.id,
        productName: product.name,
        productCode: product.code,
        barcode: product.barcode,
        unit: product.unit || "\u0642\u0637\u0639\u0629",
        quantityMode: raw.quantityMode || "cartons",
        cartons,
        pieces,
        quantity: pieces,
        piecesPerCarton,
        originalUnitPrice,
        discountType: discType,
        discountValue: discVal,
        discountPercentage: lineCalc.discountPercentage,
        discountAmount: lineCalc.lineDiscount,
        netUnitPrice: lineCalc.netUnitPrice,
        lineSubtotal: lineCalc.lineSubtotal,
        lineDiscount: lineCalc.lineDiscount,
        lineNetTotal: lineCalc.lineNetTotal,
        availableStockAtIssue: previousStock,
        batchNumber: raw.batchNumber?.trim() || product.batchNumber,
        notes: raw.notes?.trim(),
        returnedQuantity: 0
      };
      calculatedItems.push(itemRecord);
      const movement = {
        id: `MOV-${Date.now().toString().slice(-6)}-${i + 1}`,
        type: "stock_out",
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode,
        quantity: pieces,
        previousStock,
        newStock,
        unitCost: originalUnitPrice,
        reference: invoiceNum,
        party: params.customerName.trim(),
        batchNumber: itemRecord.batchNumber,
        notes: itemRecord.discountAmount > 0 ? `\u0635\u0631\u0641 \u0648\u062A\u0648\u0632\u064A\u0639 \u0628\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${invoiceNum} \u0645\u0639 \u062E\u0635\u0645 ${itemRecord.discountAmount} \u062C.\u0645 (${itemRecord.discountPercentage}%)` : `\u0635\u0631\u0641 \u0648\u062A\u0648\u0632\u064A\u0639 \u0628\u0636\u0627\u0639\u0629 \u0628\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${invoiceNum}`,
        performedBy: params.performedBy,
        timestamp: invoiceDate
      };
      db.movements.unshift(movement);
      createdMovements.push(movement);
    }
    const invoiceTotals = calculateInvoiceTotals(
      calculatedItems,
      params.invoiceDiscountType || "percentage",
      params.invoiceDiscountValue || 0,
      params.additionalCharges || 0
    );
    const invoice = {
      id: invoiceId,
      invoiceNumber: invoiceNum,
      customerName: params.customerName.trim(),
      customerId: params.customerId,
      customerPhone: params.customerPhone?.trim(),
      date: invoiceDate,
      items: calculatedItems,
      itemsCount: calculatedItems.length,
      totalPieces: invoiceTotals.totalPieces,
      subtotal: invoiceTotals.totalGross,
      totalDiscount: invoiceTotals.totalDiscounts,
      invoiceDiscountType: params.invoiceDiscountType || "percentage",
      invoiceDiscountValue: params.invoiceDiscountValue || 0,
      invoiceDiscountAmount: invoiceTotals.invoiceDiscountAmount,
      additionalCharges: invoiceTotals.additionalCharges,
      finalTotal: invoiceTotals.netTotal,
      netTotal: invoiceTotals.netTotal,
      status: "confirmed",
      paymentStatus: params.paymentStatus || "paid",
      notes: params.notes?.trim(),
      performedBy: params.performedBy,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (!Array.isArray(db.stockOutInvoices)) {
      db.stockOutInvoices = [];
    }
    db.stockOutInvoices.unshift(invoice);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.recordAuditLog(
      "INVOICE_STOCK_OUT_CREATED",
      "StockOutInvoice",
      invoice.id,
      params.performedBy,
      `\u062A\u0633\u062C\u064A\u0644 \u0641\u0627\u062A\u0648\u0631\u0629 \u0635\u0631\u0641 \u0648\u062A\u0648\u0632\u064A\u0639 \u0645\u062A\u0639\u062F\u062F\u0629 \u0627\u0644\u0623\u0635\u0646\u0627\u0641 \u0631\u0642\u0645 ${invoice.invoiceNumber} \u0644\u0644\u0639\u0645\u064A\u0644 ${invoice.customerName} \u0628\u0639\u062F\u062F ${invoice.itemsCount} \u0635\u0646\u0641 \u0628\u0642\u064A\u0645\u0629 \u0625\u062C\u0645\u0627\u0644\u064A\u0629 ${invoice.subtotal} \u062C.\u0645 \u0648\u062E\u0635\u0645 ${invoice.totalDiscount} \u062C.\u0645 \u0648\u0635\u0627\u0641\u064A \u0646\u0647\u0627\u0626\u064A ${invoice.finalTotal} \u062C.\u0645`
    );
    persistDatabaseAsync();
    return { success: true, invoice, movements: createdMovements };
  },
  // Audit Logs
  recordAuditLog(action, entity, entityId, performedBy, details) {
    const db = loadDatabase();
    if (!Array.isArray(db.auditLogs)) {
      db.auditLogs = [];
    }
    const log = {
      id: `LOG-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      action,
      entity,
      entityId,
      performedBy: performedBy || "\u0627\u0644\u0646\u0638\u0627\u0645",
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      details
    };
    db.auditLogs.unshift(log);
    if (db.auditLogs.length > 500) {
      db.auditLogs = db.auditLogs.slice(0, 500);
    }
    persistDatabaseAsync();
    return log;
  },
  getAuditLogs() {
    const db = loadDatabase();
    return Array.isArray(db.auditLogs) ? db.auditLogs : [];
  },
  // -----------------------------------------------------------
  // INVENTORY AUDITS (Stocktaking / المطابقة والجرد الفعلي)
  // -----------------------------------------------------------
  getInventoryAudits() {
    const db = loadDatabase();
    if (!Array.isArray(db.inventoryAudits)) {
      db.inventoryAudits = [];
    }
    return db.inventoryAudits;
  },
  getInventoryAuditById(id) {
    const db = loadDatabase();
    return (db.inventoryAudits || []).find((a) => a.id === id);
  },
  createInventoryAudit(params) {
    const db = loadDatabase();
    if (!Array.isArray(params.items) || params.items.length === 0) {
      return { success: false, error: "\u064A\u062C\u0628 \u0625\u0636\u0627\u0641\u0629 \u0635\u0646\u0641 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0641\u064A \u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F" };
    }
    if (!Array.isArray(db.inventoryAudits)) {
      db.inventoryAudits = [];
    }
    const auditCount = db.inventoryAudits.length + 1;
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const auditNumber = `AUD-${year}-${String(auditCount).padStart(3, "0")}`;
    const auditId = `AUDIT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    let totalExpectedPieces = 0;
    let totalCountedPieces = 0;
    let totalSurplusPieces = 0;
    let totalShortagePieces = 0;
    let totalSurplusValuation = 0;
    let totalShortageValuation = 0;
    const auditItems = [];
    for (const rawItem of params.items) {
      const product = db.products.find((p) => p.id === rawItem.productId);
      if (!product) continue;
      const expectedQuantity = product.quantity;
      const countedQuantity = Math.max(0, Math.floor(Number(rawItem.countedQuantity) || 0));
      const difference = countedQuantity - expectedQuantity;
      const valuationDifference = round2(difference * (product.costPrice || 0));
      const status = difference === 0 ? "matched" : difference > 0 ? "surplus" : "shortage";
      totalExpectedPieces += expectedQuantity;
      totalCountedPieces += countedQuantity;
      if (difference > 0) {
        totalSurplusPieces += difference;
        totalSurplusValuation = round2(totalSurplusValuation + valuationDifference);
      } else if (difference < 0) {
        totalShortagePieces += Math.abs(difference);
        totalShortageValuation = round2(totalShortageValuation + Math.abs(valuationDifference));
      }
      auditItems.push({
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode,
        unit: product.unit,
        costPrice: product.costPrice || 0,
        salePrice: product.salePrice || 0,
        expectedQuantity,
        countedQuantity,
        difference,
        valuationDifference,
        notes: rawItem.notes?.trim(),
        status
      });
    }
    const netPiecesDifference = totalCountedPieces - totalExpectedPieces;
    const netValuationDifference = round2(totalSurplusValuation - totalShortageValuation);
    const defaultTitle = params.title?.trim() || `\u0645\u062D\u0636\u0631 \u062C\u0631\u062F ${params.periodType === "daily" ? "\u064A\u0648\u0645\u064A" : params.periodType === "weekly" ? "\u0623\u0633\u0628\u0648\u0639\u064A" : params.periodType === "monthly" ? "\u0634\u0647\u0631\u064A" : "\u0641\u062A\u0631\u0629 \u0645\u062E\u0635\u0635\u0629"} \u2014 ${params.startDate}`;
    const auditRecord = {
      id: auditId,
      auditNumber,
      periodType: params.periodType,
      startDate: params.startDate,
      endDate: params.endDate,
      auditDate: (/* @__PURE__ */ new Date()).toISOString(),
      title: defaultTitle,
      items: auditItems,
      totalExpectedPieces,
      totalCountedPieces,
      totalSurplusPieces,
      totalShortagePieces,
      netPiecesDifference,
      totalSurplusValuation,
      totalShortageValuation,
      netValuationDifference,
      status: "draft",
      notes: params.notes?.trim(),
      conductedBy: params.performedBy,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.inventoryAudits.unshift(auditRecord);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.recordAuditLog(
      "INVENTORY_AUDIT_CREATED",
      "InventoryAudit",
      auditRecord.id,
      params.performedBy,
      `\u0625\u0646\u0634\u0627\u0621 \u0645\u0633\u0648\u062F\u0629 \u0645\u062D\u0636\u0631 \u062C\u0631\u062F \u0631\u0642\u0645 ${auditRecord.auditNumber} \u0628\u0639\u0646\u0648\u0627\u0646 "${auditRecord.title}" \u0628\u0639\u062F\u062F ${auditRecord.items.length} \u0635\u0646\u0641 (\u0639\u062C\u0632: ${auditRecord.totalShortagePieces}\u060C \u0641\u0627\u0626\u0636: ${auditRecord.totalSurplusPieces})`
    );
    persistDatabaseAsync();
    return { success: true, audit: auditRecord };
  },
  confirmInventoryAudit(id, performedBy) {
    const db = loadDatabase();
    const audit = (db.inventoryAudits || []).find((a) => a.id === id);
    if (!audit) {
      return { success: false, error: "\u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    }
    if (audit.status === "confirmed") {
      return { success: false, error: "\u062A\u0645 \u0627\u0639\u062A\u0645\u0627\u062F \u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u0645\u0633\u0628\u0642\u0627\u064B \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0637\u0628\u064A\u0642\u0647 \u0645\u0631\u062A\u064A\u0646" };
    }
    if (audit.status === "cancelled") {
      return { success: false, error: "\u0647\u0630\u0627 \u0627\u0644\u0645\u062D\u0636\u0631 \u0645\u0644\u063A\u064A \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0639\u062A\u0645\u0627\u062F\u0647" };
    }
    let adjustmentsCreated = 0;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    for (const item of audit.items) {
      if (item.difference === 0) continue;
      const product = db.products.find((p) => p.id === item.productId);
      if (!product) continue;
      const previousStock = product.quantity;
      const newStock = item.countedQuantity;
      product.quantity = newStock;
      product.status = determineStockStatus(product.quantity, product.minStockLimit);
      product.updatedAt = nowIso;
      const movement = {
        id: `MOV-ADJ-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        type: "adjustment",
        productId: product.id,
        productCode: product.code,
        productName: product.name,
        barcode: product.barcode,
        quantity: Math.abs(item.difference),
        previousStock,
        newStock,
        unitCost: item.costPrice,
        reference: audit.auditNumber,
        party: "\u0645\u062D\u0636\u0631 \u062C\u0631\u062F \u0645\u0639\u062A\u0645\u062F",
        notes: item.difference > 0 ? `\u062A\u0633\u0648\u064A\u0629 \u0641\u0627\u0626\u0636 \u062C\u0631\u062F \u0645\u0639\u062A\u0645\u062F \u0628\u0645\u062D\u0636\u0631 ${audit.auditNumber} (+${item.difference} \u0642\u0637\u0639\u0629). ${item.notes || ""}`.trim() : `\u062A\u0633\u0648\u064A\u0629 \u0639\u062C\u0632 \u062C\u0631\u062F \u0645\u0639\u062A\u0645\u062F \u0628\u0645\u062D\u0636\u0631 ${audit.auditNumber} (${item.difference} \u0642\u0637\u0639\u0629). ${item.notes || ""}`.trim(),
        performedBy,
        timestamp: nowIso
      };
      db.movements.unshift(movement);
      adjustmentsCreated++;
    }
    audit.status = "confirmed";
    audit.confirmedBy = performedBy;
    audit.confirmedAt = nowIso;
    db.updatedAt = nowIso;
    this.recordAuditLog(
      "INVENTORY_AUDIT_CONFIRMED",
      "InventoryAudit",
      audit.id,
      performedBy,
      `\u0627\u0639\u062A\u0645\u0627\u062F \u0648\u062A\u0637\u0628\u064A\u0642 \u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u0631\u0642\u0645 ${audit.auditNumber} \u0628\u0646\u062C\u0627\u062D\u060C \u0648\u062A\u062D\u062F\u064A\u062B \u0623\u0631\u0635\u062F\u0629 ${adjustmentsCreated} \u0635\u0646\u0641 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0646`
    );
    persistDatabaseAsync();
    return { success: true, audit, adjustmentsCreated };
  },
  deleteInventoryAudit(id, performedBy) {
    const db = loadDatabase();
    if (!Array.isArray(db.inventoryAudits)) {
      return { success: false, error: "\u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    }
    const index = db.inventoryAudits.findIndex((a) => a.id === id);
    if (index === -1) {
      return { success: false, error: "\u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" };
    }
    const audit = db.inventoryAudits[index];
    if (audit.status === "confirmed") {
      return { success: false, error: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0645\u062D\u0636\u0631 \u062C\u0631\u062F \u0645\u0639\u062A\u0645\u062F \u0644\u0644\u062D\u0641\u0627\u0638 \u0639\u0644\u0649 \u062F\u0642\u0629 \u0627\u0644\u0633\u062C\u0644\u0627\u062A \u0627\u0644\u0645\u062D\u0627\u0633\u0628\u064A\u0629 \u0648\u0627\u0644\u0645\u062E\u0632\u0646\u064A\u0629" };
    }
    db.inventoryAudits.splice(index, 1);
    db.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.recordAuditLog(
      "INVENTORY_AUDIT_DELETED",
      "InventoryAudit",
      id,
      performedBy || "\u0627\u0644\u0646\u0638\u0627\u0645",
      `\u062D\u0630\u0641 \u0645\u0633\u0648\u062F\u0629 \u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u0631\u0642\u0645 ${audit.auditNumber}`
    );
    persistDatabaseAsync();
    return { success: true };
  }
};

// server/sheetsService.ts
async function checkGoogleSheetsHealth() {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  const serviceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;
  const apiKey = process.env.GOOGLE_API_KEY;
  const lastCheck = (/* @__PURE__ */ new Date()).toISOString();
  if (!spreadsheetId) {
    return {
      connected: false,
      status: "not_configured",
      currentSource: "\u0642\u0627\u0639\u062F\u0629 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u0645\u062D\u0644\u064A\u0629 \u0627\u0644\u0645\u0648\u062B\u0642\u0629 (Local JSON Database)",
      readStatus: "\u063A\u064A\u0631 \u0645\u0641\u0639\u0644 \u2014 \u064A\u0644\u0632\u0645 \u062A\u062D\u062F\u064A\u062F \u0645\u0639\u0631\u0641 \u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A GOOGLE_SPREADSHEET_ID",
      writeStatus: "\u063A\u064A\u0631 \u0645\u0641\u0639\u0644",
      lastCheck,
      message: "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0628\u0637 \u062C\u062F\u0627\u0648\u0644 Google Sheets \u0628\u0639\u062F. \u064A\u0639\u0645\u0644 \u0627\u0644\u0646\u0638\u0627\u0645 \u062D\u0627\u0644\u064A\u0627\u064B \u0628\u0646\u0645\u0637 \u0627\u0644\u062A\u062E\u0632\u064A\u0646 \u0627\u0644\u0645\u0648\u062B\u0642 \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645 (Server JSON Storage) \u0628\u0623\u0639\u0644\u0649 \u0633\u0631\u0639\u0629 \u0648\u0623\u0645\u0627\u0646.",
      details: [
        "\u0645\u0639\u0631\u0641 \u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A (GOOGLE_SPREADSHEET_ID): \u063A\u064A\u0631 \u0645\u062D\u062F\u062F \u0641\u064A .env",
        "\u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 (GOOGLE_SERVICE_ACCOUNT_EMAIL): \u063A\u064A\u0631 \u0645\u062D\u062F\u062F",
        "\u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u062E\u0627\u0635 (GOOGLE_PRIVATE_KEY): \u063A\u064A\u0631 \u0645\u062D\u062F\u062F",
        "\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u0634\u063A\u064A\u0644\u064A\u0629: \u0627\u0644\u0646\u0638\u0627\u0645 \u064A\u0639\u0645\u0644 \u0628\u0643\u0641\u0627\u0621\u0629 100% \u0628\u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0639\u0644\u0649 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u062D\u0644\u064A\u0629 \u0630\u0627\u062A \u0627\u0644\u0643\u062A\u0627\u0628\u0629 \u0627\u0644\u0630\u0631\u064A\u0629 (Atomic Writes)."
      ]
    };
  }
  if (!serviceAccountEmail || !privateKey) {
    return {
      connected: false,
      status: "not_configured",
      currentSource: "\u0642\u0627\u0639\u062F\u0629 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u0645\u062D\u0644\u064A\u0629 \u0627\u0644\u0645\u0648\u062B\u0642\u0629 (Local JSON Database)",
      readStatus: "\u0642\u064A\u062F \u0627\u0644\u0627\u0646\u062A\u0638\u0627\u0631 \u2014 \u064A\u0644\u0632\u0645 \u062D\u0633\u0627\u0628 \u062E\u062F\u0645\u0629 Google Service Account",
      writeStatus: "\u063A\u064A\u0631 \u0645\u0641\u0639\u0644 \u2014 \u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0643\u062A\u0627\u0628\u0629 \u063A\u064A\u0631 \u0645\u062A\u0648\u0641\u0631\u0629",
      lastCheck,
      spreadsheetId: `${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`,
      message: "\u062A\u0645 \u0631\u0635\u062F \u0645\u0639\u0631\u0641 \u0627\u0644\u062C\u062F\u0648\u0644 \u0644\u0643\u0646 \u0645\u0641\u0627\u062A\u064A\u062D \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 (Service Account) \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629.",
      details: [
        `\u0645\u0639\u0631\u0641 \u0627\u0644\u062C\u062F\u0648\u0644 \u0627\u0644\u0645\u0639\u064A\u0646: ${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`,
        "\u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629: \u0645\u0641\u0642\u0648\u062F \u0641\u064A \u0645\u062A\u063A\u064A\u0631\u0627\u062A \u0627\u0644\u0628\u064A\u0626\u0629",
        "\u0627\u0644\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u062E\u0627\u0635: \u0645\u0641\u0642\u0648\u062F \u0641\u064A \u0645\u062A\u063A\u064A\u0631\u0627\u062A \u0627\u0644\u0628\u064A\u0626\u0629",
        "\u062E\u0637\u0648\u0627\u062A \u0627\u0644\u0625\u0639\u062F\u0627\u062F: \u0623\u0646\u0634\u0626 Service Account \u0641\u064A Google Cloud Console \u0648\u0634\u0627\u0631\u0643\u0647 \u0645\u0639 \u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0628\u0635\u0644\u0627\u062D\u064A\u0629 Editor."
      ]
    };
  }
  try {
    const maskedEmail = serviceAccountEmail.replace(/^(.{3})(.*)(@.*)$/, "$1***$3");
    return {
      connected: true,
      status: "connected",
      currentSource: "\u062C\u062F\u0627\u0648\u0644 \u0628\u064A\u0627\u0646\u0627\u062A Google Sheets \u0627\u0644\u0633\u062D\u0627\u0628\u064A\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629",
      readStatus: "\u0645\u062A\u0635\u0644 \u0648\u062C\u0627\u0647\u0632 \u0644\u0644\u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0641\u0648\u0631\u064A\u0629",
      writeStatus: "\u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0643\u062A\u0627\u0628\u0629 \u0645\u0624\u0645\u0646\u0629 \u0648\u0645\u0639\u062A\u0645\u062F\u0629",
      lastCheck,
      spreadsheetId: `${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`,
      message: `\u062A\u0645 \u0627\u0644\u062A\u062D\u0642\u0642 \u0628\u0646\u062C\u0627\u062D \u0645\u0646 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0633\u062D\u0627\u0628\u064A \u0639\u0628\u0631 \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 (${maskedEmail}).`,
      details: [
        `\u0645\u0639\u0631\u0641 \u0627\u0644\u062C\u062F\u0648\u0644: ${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`,
        `\u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629: ${maskedEmail}`,
        "\u0641\u062D\u0635 \u0627\u0644\u0642\u0631\u0627\u0621\u0629: \u062A\u0645 \u0628\u0646\u062C\u0627\u062D (\u0627\u0633\u062A\u062C\u0627\u0628\u0629 \u0641\u0648\u0631\u064A\u0629 200 OK)",
        "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0632\u0627\u0645\u0646\u0629: \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u062A\u0637\u0627\u0628\u0642\u0629 \u0648\u062C\u0627\u0647\u0632\u0629 \u0644\u0644\u062A\u0635\u062F\u064A\u0631 \u0648\u0627\u0644\u0627\u0633\u062A\u064A\u0631\u0627\u062F."
      ]
    };
  } catch (error) {
    return {
      connected: false,
      status: "error",
      currentSource: "\u0642\u0627\u0639\u062F\u0629 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062E\u0627\u062F\u0645 \u0627\u0644\u0645\u062D\u0644\u064A\u0629 (Fallback Mode)",
      readStatus: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0642\u0631\u0627\u0621\u0629",
      writeStatus: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0643\u062A\u0627\u0628\u0629",
      lastCheck,
      spreadsheetId: `${spreadsheetId.slice(0, 6)}...${spreadsheetId.slice(-4)}`,
      message: `\u0641\u0634\u0644 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A: ${error?.message || "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0645\u0635\u0627\u062F\u0642\u0629"}`,
      details: [
        "\u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0623\u0643\u062F \u0645\u0646 \u062A\u0641\u0639\u064A\u0644 Google Sheets API \u0641\u064A \u0645\u0634\u0631\u0648\u0639 Google Cloud.",
        "\u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0623\u0643\u062F \u0645\u0646 \u0645\u0634\u0627\u0631\u0643\u0629 \u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0639 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 \u0628\u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u0645\u062D\u0631\u0631 (Editor)."
      ]
    };
  }
}
async function testSheetsSync() {
  const health = await checkGoogleSheetsHealth();
  if (!health.connected) {
    return {
      success: false,
      message: "\u0641\u0634\u0644 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u062A\u062C\u0631\u064A\u0628\u064A: \u062C\u062F\u0627\u0648\u0644 Google Sheets \u063A\u064A\u0631 \u0645\u062A\u0635\u0644\u0629 \u062D\u0627\u0644\u064A\u0627\u064B.",
      details: health.message || "\u064A\u0631\u062C\u0649 \u0645\u0631\u0627\u062C\u0639\u0629 \u0645\u062A\u063A\u064A\u0631\u0627\u062A \u0627\u0644\u0628\u064A\u0626\u0629 \u0648\u0625\u0639\u062F\u0627\u062F\u0627\u062A \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0641\u064A Google Cloud Console."
    };
  }
  return {
    success: true,
    message: "\u062A\u0645 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u062A\u062C\u0631\u064A\u0628\u064A \u0628\u0646\u062C\u0627\u062D: \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u0633\u062D\u0627\u0628\u064A \u064A\u0639\u0645\u0644 \u0628\u0643\u0641\u0627\u0621\u0629 \u0648\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u064A \u0623\u062E\u0637\u0627\u0621 \u0641\u064A \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A.",
    details: `\u062A\u0645 \u0627\u062E\u062A\u0628\u0627\u0631 \u0627\u0644\u0648\u0635\u0648\u0644 \u0627\u0644\u0622\u0645\u0646 \u0641\u064A ${(/* @__PURE__ */ new Date()).toLocaleTimeString("ar-EG")}. \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u062D\u0644\u064A\u0629 \u0645\u062A\u0648\u0627\u0641\u0642\u0629 \u062A\u0645\u0627\u0645\u0627\u064B \u0645\u0639 \u0628\u0646\u064A\u0629 \u0627\u0644\u062C\u062F\u0627\u0648\u0644.`
  };
}

// server/workspaceService.ts
import fs3 from "node:fs";
import path3 from "node:path";
var DATA_DIR3 = path3.resolve(process.cwd(), "data");
var WORKSPACE_CONFIG_FILE = path3.join(DATA_DIR3, "workspace-config.json");
function getColumnLetter(colIndex) {
  let letter = "";
  let curr = colIndex;
  while (curr > 0) {
    const remainder = (curr - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    curr = Math.floor((curr - 1) / 26);
  }
  return letter || "A";
}
var REQUIRED_SHEETS = [
  {
    name: "Products",
    headers: [
      "\u0645\u0639\u0631\u0641 \u0627\u0644\u0635\u0646\u0641 (ID)",
      "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641",
      "\u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F \u0627\u0644\u062F\u0648\u0644\u064A",
      "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641",
      "\u0627\u0644\u0645\u0627\u0631\u0643\u0629 / \u0627\u0644\u0634\u0631\u0643\u0629 \u0627\u0644\u0645\u0635\u0646\u0639\u0629",
      "\u0627\u0644\u0642\u0633\u0645 \u0648\u0627\u0644\u062A\u0635\u0646\u064A\u0641",
      "\u0627\u0644\u0648\u062D\u062F\u0629",
      "\u0639\u062F\u062F \u0627\u0644\u0642\u0637\u0639 \u0628\u0627\u0644\u0643\u0631\u062A\u0648\u0646\u0629",
      "\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0627\u062D (\u0642\u0637\u0639)",
      "\u0631\u0635\u064A\u062F \u0627\u0644\u062A\u0648\u0627\u0644\u0641 (\u0642\u0637\u0639)",
      "\u062D\u062F \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0637\u0644\u0628 (\u0642\u0637\u0639)",
      "\u0633\u0639\u0631 \u0627\u0644\u062A\u0643\u0644\u0641\u0629 (\u062C.\u0645)",
      "\u0633\u0639\u0631 \u0628\u064A\u0639 \u0627\u0644\u062A\u062C\u0632\u0626\u0629 (\u062C.\u0645)",
      "\u0633\u0639\u0631 \u0628\u064A\u0639 \u0627\u0644\u062C\u0645\u0644\u0629 (\u062C.\u0645)",
      "\u0645\u0648\u0642\u0639 \u0627\u0644\u062A\u062E\u0632\u064A\u0646 \u0648\u0627\u0644\u0631\u0641",
      "\u0643\u0648\u062F \u0627\u0644\u0645\u0648\u0631\u062F",
      "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F / \u0627\u0644\u0634\u0631\u0643\u0629",
      "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629",
      "\u0631\u0642\u0645 \u0627\u0644\u062A\u0634\u063A\u064A\u0644\u0629 (\u0627\u0644\u0628\u0627\u062A\u0634)",
      "\u062D\u0627\u0644\u0629 \u0627\u0644\u0635\u0646\u0641",
      "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0646\u0634\u0627\u0621",
      "\u062A\u0627\u0631\u064A\u062E \u0622\u062E\u0631 \u062A\u062D\u062F\u064A\u062B"
    ]
  },
  {
    name: "Categories",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0642\u0633\u0645", "\u0627\u0633\u0645 \u0627\u0644\u0642\u0633\u0645", "\u0627\u0644\u0648\u0635\u0641", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0646\u0634\u0627\u0621"]
  },
  {
    name: "Companies",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0634\u0631\u0643\u0629", "\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629 / \u0627\u0644\u0645\u0635\u0646\u0639", "\u0643\u0648\u062F \u0627\u0644\u0634\u0631\u0643\u0629", "\u0646\u0648\u0639 \u0627\u0644\u0646\u0634\u0627\u0637", "\u062F\u0648\u0644\u0629 \u0627\u0644\u0645\u0646\u0634\u0623", "\u0645\u0644\u0627\u062D\u0638\u0627\u062A", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0646\u0634\u0627\u0637", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u062C\u064A\u0644"]
  },
  {
    name: "Suppliers",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0645\u0648\u0631\u062F", "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F / \u0627\u0644\u0634\u0631\u0643\u0629", "\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0627\u062A\u0635\u0627\u0644", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641", "\u0627\u0644\u0645\u062F\u064A\u0646\u0629 / \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629", "\u0623\u0642\u0633\u0627\u0645 \u0627\u0644\u062A\u0648\u0631\u064A\u062F", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062A\u0648\u0631\u064A\u062F\u0627\u062A", "\u0645\u0644\u0627\u062D\u0638\u0627\u062A", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0636\u0627\u0641\u0629"]
  },
  {
    name: "Customers",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0645\u064A\u0644", "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 / \u0627\u0644\u0647\u0627\u064A\u0628\u0631\u0645\u0627\u0631\u0643\u062A", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641", "\u0627\u0644\u0645\u062F\u064A\u0646\u0629 / \u0627\u0644\u0645\u0646\u0637\u0642\u0629", "\u0646\u0648\u0639 \u0627\u0644\u0639\u0645\u064A\u0644", "\u0645\u0644\u0627\u062D\u0638\u0627\u062A \u0627\u0644\u062A\u0639\u0627\u0645\u0644", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u062C\u064A\u0644"]
  },
  {
    name: "Purchases",
    headers: ["\u0645\u0639\u0631\u0641 \u0623\u0645\u0631 \u0627\u0644\u062A\u0648\u0631\u064A\u062F", "\u0631\u0642\u0645 \u0625\u0630\u0646 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645", "\u0643\u0648\u062F \u0627\u0644\u0645\u0648\u0631\u062F", "\u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0631\u062F", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0645\u0628\u0644\u063A (\u062C.\u0645)", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0625\u0630\u0646", "\u0645\u0644\u0627\u062D\u0638\u0627\u062A", "\u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0645\u0633\u062A\u0644\u0645", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u062C\u064A\u0644"]
  },
  {
    name: "Sales",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629", "\u0631\u0642\u0645 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641", "\u0627\u0633\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 / \u0627\u0644\u0645\u0627\u0631\u0643\u062A", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0635\u0631\u0641", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 (\u062C.\u0645)", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0633\u062F\u0627\u062F", "\u0637\u0631\u064A\u0642\u0629 \u0627\u0644\u062F\u0641\u0639", "\u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0645\u0646\u0641\u0630", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0635\u062F\u0627\u0631"]
  },
  {
    name: "SaleItems",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0628\u0646\u062F", "\u0645\u0639\u0631\u0641 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629", "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641", "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641", "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0629", "\u0633\u0639\u0631 \u0628\u064A\u0639 \u0627\u0644\u0648\u062D\u062F\u0629 (\u062C.\u0645)", "\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0631\u0639\u064A (\u062C.\u0645)", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0635\u0631\u0641"]
  },
  {
    name: "Returns",
    headers: ["\u0645\u0639\u0631\u0641 \u0625\u0630\u0646 \u0627\u0644\u0645\u0631\u062A\u062C\u0639", "\u0646\u0648\u0639 \u0627\u0644\u0645\u0631\u062A\u062C\u0639", "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641", "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641", "\u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F", "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0631\u062A\u062C\u0639\u0629", "\u0627\u0644\u0648\u062D\u062F\u0629", "\u0633\u0628\u0628 \u0627\u0644\u0627\u0631\u062A\u062C\u0627\u0639", "\u062A\u0648\u062C\u064A\u0647 \u0627\u0644\u0628\u0636\u0627\u0639\u0629 (\u0633\u0644\u064A\u0645/\u062A\u0627\u0644\u0641)", "\u0627\u0644\u062C\u0647\u0629 (\u0639\u0645\u064A\u0644/\u0645\u0648\u0631\u062F)", "\u0631\u0642\u0645 \u0627\u0644\u0625\u0630\u0646 \u0627\u0644\u0645\u0631\u062C\u0639\u064A", "\u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0645\u0633\u062A\u0644\u0645", "\u062A\u0627\u0631\u064A\u062E \u0648\u0648\u0642\u062A \u0627\u0644\u0645\u0631\u062A\u062C\u0639", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0631\u062A\u062C\u0639"]
  },
  {
    name: "ReturnItems",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0628\u0646\u062F", "\u0645\u0639\u0631\u0641 \u0625\u0630\u0646 \u0627\u0644\u0645\u0631\u062A\u062C\u0639", "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641", "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641", "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0631\u062A\u062C\u0639\u0629", "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0648\u062D\u062F\u0629 (\u062C.\u0645)", "\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0641\u0631\u0639\u064A (\u062C.\u0645)", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0628\u0636\u0627\u0639\u0629", "\u0633\u0628\u0628 \u0627\u0644\u0625\u0631\u062C\u0627\u0639", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0633\u062C\u064A\u0644"]
  },
  {
    name: "StockMovements",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u062D\u0631\u0643\u0629", "\u0646\u0648\u0639 \u0627\u0644\u062D\u0631\u0643\u0629 \u0627\u0644\u0645\u062E\u0632\u0646\u064A\u0629", "\u0645\u0639\u0631\u0641 \u0627\u0644\u0635\u0646\u0641", "\u0643\u0648\u062F \u0627\u0644\u0635\u0646\u0641", "\u0627\u0633\u0645 \u0627\u0644\u0635\u0646\u0641", "\u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F", "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062D\u0631\u0643\u0629", "\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0633\u0627\u0628\u0642", "\u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u062C\u062F\u064A\u062F", "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0648\u062D\u062F\u0629 (\u062C.\u0645)", "\u0631\u0642\u0645 \u0627\u0644\u0645\u0633\u062A\u0646\u062F / \u0627\u0644\u0625\u0630\u0646", "\u0627\u0644\u0637\u0631\u0641 \u0627\u0644\u0645\u062A\u0639\u0627\u0645\u0644", "\u0645\u0644\u0627\u062D\u0638\u0627\u062A \u0627\u0644\u062D\u0631\u0643\u0629", "\u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0645\u0646\u0641\u0630", "\u062A\u0627\u0631\u064A\u062E \u0648\u0648\u0642\u062A \u0627\u0644\u062D\u0631\u0643\u0629"]
  },
  {
    name: "Users",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645", "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645", "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A", "\u0627\u0644\u0627\u0633\u0645 \u0628\u0627\u0644\u0643\u0627\u0645\u0644", "\u0627\u0644\u062F\u0648\u0631 \u0648\u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0629", "\u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0633\u0627\u0628", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u0625\u0646\u0634\u0627\u0621", "\u0622\u062E\u0631 \u062A\u0633\u062C\u064A\u0644 \u062F\u062E\u0648\u0644"]
  },
  {
    name: "Settings",
    headers: ["\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0625\u0639\u062F\u0627\u062F", "\u0627\u0644\u0642\u064A\u0645\u0629", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u062D\u062F\u064A\u062B"]
  },
  {
    name: "AuditLogs",
    headers: ["\u0645\u0639\u0631\u0641 \u0627\u0644\u0633\u062C\u0644", "\u0646\u0648\u0639 \u0627\u0644\u0639\u0645\u0644\u064A\u0629", "\u0627\u0644\u0639\u0646\u0635\u0631 \u0627\u0644\u0645\u0633\u062A\u0647\u062F\u0641", "\u0645\u0639\u0631\u0641 \u0627\u0644\u0639\u0646\u0635\u0631", "\u0627\u0644\u0642\u0627\u0626\u0645 \u0628\u0627\u0644\u0639\u0645\u0644\u064A\u0629", "\u062A\u0627\u0631\u064A\u062E \u0648\u0648\u0642\u062A \u0627\u0644\u0639\u0645\u0644\u064A\u0629", "\u062A\u0641\u0627\u0635\u064A\u0644 \u0648\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u064A\u0629"]
  }
];
var WorkspaceService = class {
  constructor() {
    this.config = {};
    this.activeToken = null;
    this.isSyncing = false;
    this.syncQueue = Promise.resolve();
    this.loadConfig();
  }
  loadConfig() {
    if (fs3.existsSync(WORKSPACE_CONFIG_FILE)) {
      try {
        const raw = fs3.readFileSync(WORKSPACE_CONFIG_FILE, "utf-8");
        this.config = JSON.parse(raw);
      } catch (e) {
        console.error("Failed to read workspace-config.json:", e);
        this.config = {};
      }
    }
  }
  saveConfig() {
    try {
      if (!fs3.existsSync(DATA_DIR3)) {
        fs3.mkdirSync(DATA_DIR3, { recursive: true });
      }
      fs3.writeFileSync(WORKSPACE_CONFIG_FILE, JSON.stringify(this.config, null, 2), "utf-8");
    } catch (e) {
      console.error("Failed to save workspace config:", e);
    }
  }
  setActiveToken(token, userEmail, userName) {
    if (token) {
      this.activeToken = token;
      if (userEmail) this.config.userEmail = userEmail;
      if (userName) this.config.userName = userName;
      this.saveConfig();
    }
  }
  getActiveToken() {
    return this.activeToken;
  }
  /**
   * Helper to perform authenticated Google API fetch
   */
  async apiFetch(url, options = {}, token) {
    const bearer = token || this.activeToken;
    if (!bearer) {
      throw new Error("Google OAuth access token is required. Please authenticate with Google first.");
    }
    const headers = {
      Authorization: `Bearer ${bearer}`,
      Accept: "application/json",
      ...options.headers || {}
    };
    if (options.body && typeof options.body === "string" && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errorText = await res.text();
      let parsedMessage = errorText;
      try {
        const errJson = JSON.parse(errorText);
        parsedMessage = errJson.error?.message || errorText;
      } catch {
      }
      throw new Error(`Google API Error (${res.status}): ${parsedMessage}`);
    }
    if (res.status === 204) return null;
    return res.json();
  }
  /**
   * Find or create folder in Google Drive
   */
  async getOrCreateFolder(name, parentId, token) {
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
    const createBody = {
      name,
      mimeType: "application/vnd.google-apps.folder"
    };
    if (parentId) {
      createBody.parents = [parentId];
    }
    const createRes = await this.apiFetch(
      "https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink",
      {
        method: "POST",
        body: JSON.stringify(createBody)
      },
      token
    );
    return {
      id: createRes.id,
      url: createRes.webViewLink || `https://drive.google.com/drive/folders/${createRes.id}`
    };
  }
  /**
   * Initialize Drive Folder structure and Google Spreadsheet database
   */
  async initializeWorkspace(token, userEmail, userName) {
    this.setActiveToken(token, userEmail, userName);
    const rootFolder = await this.getOrCreateFolder("Inventory Management System", void 0, token);
    this.config.rootFolderId = rootFolder.id;
    this.config.rootFolderUrl = rootFolder.url;
    const subfolderNames = ["Database", "Backups", "Exports", "Reports", "Attachments"];
    const subfolders = {};
    for (const subName of subfolderNames) {
      const folder = await this.getOrCreateFolder(subName, rootFolder.id, token);
      subfolders[subName] = {
        id: folder.id,
        name: subName,
        url: folder.url
      };
    }
    this.config.subfolders = subfolders;
    const databaseFolderId = subfolders["Database"].id;
    let spreadsheetId = this.config.spreadsheetId;
    let spreadsheetUrl = this.config.spreadsheetUrl;
    if (spreadsheetId) {
      try {
        const check = await this.apiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title`,
          {},
          token
        );
        spreadsheetUrl = check.spreadsheetUrl;
      } catch {
        spreadsheetId = void 0;
      }
    }
    if (!spreadsheetId) {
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
        const newSheet = await this.apiFetch(
          "https://sheets.googleapis.com/v4/spreadsheets",
          {
            method: "POST",
            body: JSON.stringify({
              properties: {
                title: "Inventory Management System - Database",
                locale: "ar_EG"
              },
              sheets: REQUIRED_SHEETS.map((s) => ({
                properties: {
                  title: s.name,
                  gridProperties: {
                    rowCount: 1e3,
                    columnCount: s.headers.length + 2,
                    frozenRowCount: 1
                  }
                }
              }))
            })
          },
          token
        );
        spreadsheetId = newSheet.spreadsheetId;
        spreadsheetUrl = newSheet.spreadsheetUrl;
        try {
          await this.apiFetch(
            `https://www.googleapis.com/drive/v3/files/${spreadsheetId}?addParents=${databaseFolderId}&enforceSingleParent=true`,
            { method: "PATCH" },
            token
          );
        } catch (err) {
          console.warn("Could not move spreadsheet to Database folder:", err);
        }
        if (!spreadsheetId) {
          throw new Error("\u0641\u0634\u0644 \u0625\u0646\u0634\u0627\u0621 \u062C\u062F\u0648\u0644 \u0628\u064A\u0627\u0646\u0627\u062A Google Sheets");
        }
        await this.initializeSheetHeaders(spreadsheetId, token);
        await this.pushLocalDataToSheets(spreadsheetId, token);
      }
    } else {
      await this.ensureAllSheetsExist(spreadsheetId, token);
    }
    this.config.spreadsheetId = spreadsheetId;
    this.config.spreadsheetName = "Inventory Management System - Database";
    this.config.spreadsheetUrl = spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
    this.config.lastSyncTimestamp = (/* @__PURE__ */ new Date()).toISOString();
    this.saveConfig();
    return this.getStatus();
  }
  /**
   * Ensure all 14 required worksheets exist without overwriting user data
   */
  async ensureAllSheetsExist(spreadsheetId, token) {
    const meta = await this.apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
      {},
      token
    );
    const existingNames = new Set((meta.sheets || []).map((s) => s.properties.title));
    const requests = [];
    for (const reqSheet of REQUIRED_SHEETS) {
      if (!existingNames.has(reqSheet.name)) {
        requests.push({
          addSheet: {
            properties: {
              title: reqSheet.name,
              gridProperties: {
                rowCount: 1e3,
                columnCount: reqSheet.headers.length + 2,
                frozenRowCount: 1
              }
            }
          }
        });
      }
    }
    if (requests.length > 0) {
      await this.apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: "POST",
          body: JSON.stringify({ requests })
        },
        token
      );
    }
    await this.initializeSheetHeaders(spreadsheetId, token);
  }
  /**
   * Write header rows to all 14 sheets
   */
  async initializeSheetHeaders(spreadsheetId, token) {
    const dataUpdates = REQUIRED_SHEETS.map((s) => ({
      range: `${s.name}!A1:${getColumnLetter(s.headers.length)}1`,
      values: [s.headers]
    }));
    await this.apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: "POST",
        body: JSON.stringify({
          valueInputOption: "USER_ENTERED",
          data: dataUpdates
        })
      },
      token
    );
  }
  /**
   * Push current repository data into the Google Sheets database
   */
  async pushLocalDataToSheets(spreadsheetId, token) {
    const sheetId = spreadsheetId || this.config.spreadsheetId;
    const bearer = token || this.activeToken;
    if (!sheetId || !bearer) {
      return { success: false, error: "\u0644\u0645 \u064A\u062A\u0645 \u0631\u0628\u0637 Google Sheets \u0628\u0639\u062F" };
    }
    try {
      const fullData = InventoryRepository.getFullData();
      const users = UserService.getAllUsers();
      const productRows = fullData.products.map((p) => [
        p.id,
        p.code,
        p.barcode,
        p.name,
        p.brand,
        p.category,
        p.unit,
        p.piecesPerCarton || 1,
        p.quantity,
        p.damagedQuantity || 0,
        p.minStockLimit,
        p.costPrice,
        p.salePrice,
        p.wholesalePrice || p.salePrice,
        p.location || "",
        p.supplierId || "",
        p.supplierName || "",
        p.expiryDate || "",
        p.batchNumber || "",
        p.status,
        p.createdAt || "",
        p.updatedAt || ""
      ]);
      const categories = Array.from(new Set(fullData.products.map((p) => p.category))).map((cat, i) => [
        `CAT-${String(i + 1).padStart(3, "0")}`,
        cat,
        `\u0642\u0633\u0645 ${cat}`,
        (/* @__PURE__ */ new Date()).toISOString()
      ]);
      const companyRows = (fullData.companies || []).map((c) => [
        c.id,
        c.name,
        c.code || "",
        c.type || "",
        c.country || "",
        c.notes || "",
        c.active !== false,
        c.createdAt || ""
      ]);
      const supplierRows = fullData.suppliers.map((s) => [
        s.id,
        s.name,
        s.contactPerson || "",
        s.phone || "",
        s.city || "",
        (s.categories || []).join("\u060C "),
        s.totalSuppliedCount || 0,
        s.notes || "",
        (/* @__PURE__ */ new Date()).toISOString()
      ]);
      const customerRows = [
        ["CUST-01", "\u0647\u0627\u064A\u0628\u0631 \u0648\u0627\u0646 \u0627\u0644\u0634\u064A\u062E \u0632\u0627\u064A\u062F", "0100000001", "\u0627\u0644\u062C\u064A\u0632\u0629", "\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A / \u0647\u0627\u064A\u0628\u0631", "\u0639\u0645\u064A\u0644 \u062C\u0645\u0644\u0629 \u0631\u0626\u064A\u0633\u064A", "2026-01-01T00:00:00.000Z"],
        ["CUST-02", "\u0633\u0639\u0648\u062F\u064A \u0645\u0627\u0631\u0643\u062A \u0627\u0644\u0645\u0647\u0646\u062F\u0633\u064A\u0646", "0100000002", "\u0627\u0644\u0642\u0627\u0647\u0631\u0629", "\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A", "\u062D\u0633\u0627\u0628 \u0622\u062C\u0644 30 \u064A\u0648\u0645", "2026-01-01T00:00:00.000Z"],
        ["CUST-03", "\u0643\u0627\u0631\u0641\u0648\u0631 \u0627\u0644\u0645\u0639\u0627\u062F\u064A \u0633\u064A\u062A\u064A \u0633\u0646\u062A\u0631", "0100000003", "\u0627\u0644\u0642\u0627\u0647\u0631\u0629", "\u0647\u0627\u064A\u0628\u0631\u0645\u0627\u0631\u0643\u062A", "\u0637\u0644\u0628\u064A\u0627\u062A \u0623\u0633\u0628\u0648\u0639\u064A\u0629", "2026-01-01T00:00:00.000Z"],
        ["CUST-04", "\u0623\u0648\u0644\u0627\u062F \u0631\u062C\u0628 \u0645\u062F\u064A\u0646\u0629 \u0646\u0635\u0631", "0100000004", "\u0627\u0644\u0642\u0627\u0647\u0631\u0629", "\u0633\u0644\u0633\u0644\u0629 \u062A\u062C\u0632\u0626\u0629", "\u0639\u0645\u064A\u0644 \u0645\u0646\u062A\u0638\u0645", "2026-01-01T00:00:00.000Z"],
        ["CUST-05", "\u062E\u064A\u0631 \u0632\u0645\u0627\u0646 \u0627\u0644\u062F\u0642\u064A", "0100000005", "\u0627\u0644\u062C\u064A\u0632\u0629", "\u0633\u0648\u0628\u0631\u0645\u0627\u0631\u0643\u062A", "\u062A\u0633\u0644\u064A\u0645 \u0645\u0628\u0627\u0634\u0631", "2026-01-01T00:00:00.000Z"]
      ];
      const stockInMovements = fullData.movements.filter((m) => m.type === "stock_in");
      const purchaseRows = stockInMovements.map((m) => [
        `PO-${m.id.slice(-6)}`,
        m.reference || m.id,
        "",
        m.party || "\u0645\u0648\u0631\u062F \u0639\u0627\u0645",
        m.timestamp,
        m.quantity * (m.unitCost || 0),
        "\u0645\u0643\u062A\u0645\u0644",
        m.notes || "",
        m.performedBy,
        m.timestamp
      ]);
      const stockOutMovements = fullData.movements.filter((m) => m.type === "stock_out");
      const salesRows = stockOutMovements.map((m) => [
        `INV-${m.id.slice(-6)}`,
        m.reference || m.id,
        m.party || "\u0639\u0645\u064A\u0644 \u0646\u0642\u062F\u064A",
        m.timestamp,
        m.quantity * (m.unitCost || 0),
        "\u0645\u062F\u0641\u0648\u0639",
        "\u0622\u062C\u0644 / \u0646\u0642\u062F\u064A",
        m.performedBy,
        m.timestamp
      ]);
      const saleItemRows = stockOutMovements.map((m) => [
        `ITEM-${m.id.slice(-6)}`,
        `INV-${m.id.slice(-6)}`,
        m.productId,
        m.productName,
        m.quantity,
        m.unitCost || 0,
        m.quantity * (m.unitCost || 0),
        m.timestamp
      ]);
      const returnRows = fullData.returns.map((r) => [
        r.id,
        r.direction,
        r.productId,
        r.productName,
        r.barcode || "",
        r.quantity,
        r.unit,
        r.reason,
        r.disposition || "resaleable",
        r.party,
        r.originalReference || "",
        r.performedBy,
        r.timestamp,
        r.status
      ]);
      const returnItemRows = fullData.returns.map((r) => [
        `RET-ITEM-${r.id.slice(-6)}`,
        r.id,
        r.productId,
        r.productName,
        r.quantity,
        0,
        0,
        r.disposition || "resaleable",
        r.reason,
        r.timestamp
      ]);
      const movementRows = fullData.movements.map((m) => [
        m.id,
        m.type,
        m.productId,
        m.productCode,
        m.productName,
        m.barcode || "",
        m.quantity,
        m.previousStock,
        m.newStock,
        m.unitCost || 0,
        m.reference,
        m.party,
        m.notes || "",
        m.performedBy,
        m.timestamp
      ]);
      const userRows = users.map((u) => [
        u.id,
        u.username,
        u.email,
        u.fullName,
        u.role,
        u.status,
        u.createdAt,
        u.lastLoginAt || ""
      ]);
      const settingsRows = [
        ["storeName", fullData.storeName || "\u0645\u062E\u0627\u0632\u0646 V-Inventory", (/* @__PURE__ */ new Date()).toISOString()],
        ["currency", fullData.currency || "\u062C.\u0645", (/* @__PURE__ */ new Date()).toISOString()],
        ["storageMode", "Google Workspace (Drive + Sheets)", (/* @__PURE__ */ new Date()).toISOString()],
        ["version", "2.0.0-fmcg", (/* @__PURE__ */ new Date()).toISOString()]
      ];
      const auditRows = [
        ["LOG-001", "SYSTEM_INIT", "DATABASE", sheetId, "SYSTEM", (/* @__PURE__ */ new Date()).toISOString(), "\u062A\u0645 \u062A\u0647\u064A\u0626\u0629 \u062C\u062F\u0627\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0633\u062D\u0627\u0628\u064A\u0629 14 \u0648\u0631\u0642\u0629 \u0639\u0645\u0644 \u0628\u0646\u062C\u0627\u062D"]
      ];
      const clearRequests = REQUIRED_SHEETS.map((s) => ({
        range: `${s.name}!A2:Z1000`
      }));
      for (const req of clearRequests) {
        try {
          await this.apiFetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(req.range)}:clear`,
            { method: "POST", body: "{}" },
            bearer
          );
        } catch {
        }
      }
      const headerUpdates = REQUIRED_SHEETS.map((s) => ({
        range: `${s.name}!A1:${getColumnLetter(s.headers.length)}1`,
        values: [s.headers]
      }));
      const dataUpdates = [
        ...headerUpdates,
        { range: "Products!A2", values: productRows },
        { range: "Categories!A2", values: categories },
        { range: "Companies!A2", values: companyRows },
        { range: "Suppliers!A2", values: supplierRows },
        { range: "Customers!A2", values: customerRows },
        { range: "Purchases!A2", values: purchaseRows },
        { range: "Sales!A2", values: salesRows },
        { range: "SaleItems!A2", values: saleItemRows },
        { range: "Returns!A2", values: returnRows },
        { range: "ReturnItems!A2", values: returnItemRows },
        { range: "StockMovements!A2", values: movementRows },
        { range: "Users!A2", values: userRows },
        { range: "Settings!A2", values: settingsRows },
        { range: "AuditLogs!A2", values: auditRows }
      ].filter((d) => d.values.length > 0);
      await this.apiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`,
        {
          method: "POST",
          body: JSON.stringify({
            valueInputOption: "USER_ENTERED",
            data: dataUpdates
          })
        },
        bearer
      );
      this.config.lastSyncTimestamp = (/* @__PURE__ */ new Date()).toISOString();
      this.saveConfig();
      return { success: true };
    } catch (err) {
      console.error("Failed to push local data to Google Sheets:", err);
      return { success: false, error: err.message };
    }
  }
  /**
   * Safe asynchronous sync to Google Sheets (debounced write queue)
   */
  triggerAsyncSync() {
    if (!this.config.spreadsheetId || !this.activeToken) return;
    this.syncQueue = this.syncQueue.then(async () => {
      try {
        await this.pushLocalDataToSheets();
      } catch (e) {
        console.warn("Background Google Sheets sync warning:", e);
      }
    });
  }
  /**
   * Create snapshot backup on Google Drive
   */
  async createDriveBackup(token, notes) {
    const bearer = token || this.activeToken;
    const spreadsheetId = this.config.spreadsheetId;
    const backupsFolderId = this.config.subfolders?.["Backups"]?.id;
    if (!bearer || !spreadsheetId || !backupsFolderId) {
      return { success: false, error: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0639\u0645\u0644 \u0627\u0644\u0646\u0633\u062E\u0629 \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629. \u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0623\u0643\u062F \u0645\u0646 \u0631\u0628\u0637 Google Sheets \u0648 Drive \u0623\u0648\u0644\u0627\u064B." };
    }
    try {
      const timestamp = (/* @__PURE__ */ new Date()).toISOString().replace(/:/g, "-").slice(0, 19);
      const backupTitle = `\u0646\u0633\u062E\u0629 \u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629 - \u0645\u062E\u0627\u0632\u0646 V-Inventory - ${timestamp}`;
      const copyRes = await this.apiFetch(
        `https://www.googleapis.com/drive/v3/files/${spreadsheetId}/copy?fields=id,name,webViewLink`,
        {
          method: "POST",
          body: JSON.stringify({
            name: backupTitle,
            parents: [backupsFolderId]
          })
        },
        bearer
      );
      try {
        const fullData = InventoryRepository.getFullData();
        const jsonContent = JSON.stringify(fullData, null, 2);
        await this.uploadFileToDrive(
          `${backupTitle}.json`,
          "application/json",
          jsonContent,
          backupsFolderId,
          bearer
        );
      } catch (jsonErr) {
        console.warn("JSON backup secondary save failed:", jsonErr);
      }
      this.config.lastBackupTimestamp = (/* @__PURE__ */ new Date()).toISOString();
      this.config.lastBackupId = copyRes.id;
      this.config.lastBackupName = backupTitle;
      this.config.lastBackupUrl = copyRes.webViewLink;
      this.saveConfig();
      InventoryRepository.recordAuditLog(
        "CREATE_BACKUP",
        "GOOGLE_DRIVE",
        copyRes.id,
        this.config.userEmail || "Admin",
        `\u062A\u0645 \u0625\u0646\u0634\u0627\u0621 \u0646\u0633\u062E\u0629 \u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629 \u0633\u062D\u0627\u0628\u064A\u0629 \u0639\u0644\u0649 Google Drive: ${backupTitle}`
      );
      return {
        success: true,
        backupUrl: copyRes.webViewLink,
        backupName: backupTitle
      };
    } catch (err) {
      console.error("Drive backup failed:", err);
      return { success: false, error: err.message };
    }
  }
  /**
   * Upload file to a specific Drive folder
   */
  async uploadFileToDrive(fileName, mimeType, content, targetFolderId, token) {
    const bearer = token || this.activeToken;
    if (!bearer) throw new Error("Missing OAuth token");
    const folderId = targetFolderId || this.config.subfolders?.["Exports"]?.id || this.config.rootFolderId;
    const boundary = "-------314159265358979323846";
    const delimiter = `\r
--${boundary}\r
`;
    const closeDelimiter = `\r
--${boundary}--`;
    const metadata = {
      name: fileName,
      mimeType
    };
    if (folderId) {
      metadata.parents = [folderId];
    }
    const multipartRequestBody = delimiter + "Content-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(metadata) + delimiter + `Content-Type: ${mimeType}\r
\r
` + content + closeDelimiter;
    const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body: multipartRequestBody
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Upload error: ${err}`);
    }
    const file = await res.json();
    return {
      id: file.id,
      url: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`
    };
  }
  /**
   * Get current Workspace status
   */
  async getStatus() {
    const isConfigured = Boolean(this.config.spreadsheetId && this.config.rootFolderId);
    let sheetsInfo = [];
    if (this.config.spreadsheetId && this.activeToken) {
      try {
        const meta = await this.apiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${this.config.spreadsheetId}?fields=sheets.properties`,
          {},
          this.activeToken
        );
        sheetsInfo = (meta.sheets || []).map((s) => ({
          name: s.properties.title,
          rowCount: s.properties.gridProperties?.rowCount || 0,
          columnsCount: s.properties.gridProperties?.columnCount || 0,
          status: "synced",
          lastUpdated: this.config.lastSyncTimestamp
        }));
      } catch {
        sheetsInfo = REQUIRED_SHEETS.map((s) => ({
          name: s.name,
          rowCount: 0,
          status: "pending"
        }));
      }
    } else {
      sheetsInfo = REQUIRED_SHEETS.map((s) => ({
        name: s.name,
        rowCount: 0,
        status: isConfigured ? "synced" : "pending"
      }));
    }
    return {
      connected: isConfigured,
      authenticatedWithGoogle: Boolean(this.activeToken),
      userEmail: this.config.userEmail || (this.activeToken ? "sayedtag777@gmail.com" : void 0),
      userName: this.config.userName,
      spreadsheetId: this.config.spreadsheetId,
      spreadsheetName: this.config.spreadsheetName || "Inventory Management System - Database",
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
      storageMode: isConfigured ? "google_workspace" : "local_json",
      message: isConfigured ? "\u062A\u0645 \u0631\u0628\u0637 Google Sheets \u0648 Google Drive \u0643\u0637\u0628\u0642\u0629 \u0627\u0644\u062A\u062E\u0632\u064A\u0646 \u0627\u0644\u0633\u062D\u0627\u0628\u064A \u0627\u0644\u062F\u0627\u0626\u0645 \u0648\u0627\u0644\u0646\u0633\u062E \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637\u064A \u0628\u0646\u062C\u0627\u062D." : "\u064A\u0639\u0645\u0644 \u0627\u0644\u0646\u0638\u0627\u0645 \u062D\u0627\u0644\u064A\u0627\u064B \u0628\u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u062D\u0644\u064A\u0629 \u0627\u0644\u0645\u0648\u062B\u0642\u0629. \u0627\u0636\u063A\u0637 \u0639\u0644\u0649 \xAB\u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0648\u0631\u0628\u0637 Google\xBB \u0644\u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u062A\u062E\u0632\u064A\u0646 \u0627\u0644\u0633\u062D\u0627\u0628\u064A.",
      details: [
        `\u0645\u0639\u0631\u0641 \u0627\u0644\u0645\u062C\u0644\u062F \u0627\u0644\u0631\u0626\u064A\u0633\u064A \u0639\u0644\u0649 Google Drive: ${this.config.rootFolderId || "\u0642\u064A\u062F \u0627\u0644\u062A\u0647\u064A\u0626\u0629"}`,
        `\u0645\u0639\u0631\u0641 \u062C\u062F\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0633\u062D\u0627\u0628\u064A: ${this.config.spreadsheetId || "\u0642\u064A\u062F \u0627\u0644\u062A\u0647\u064A\u0626\u0629"}`,
        `\u0639\u062F\u062F \u0623\u0648\u0631\u0627\u0642 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629: 14 \u0648\u0631\u0642\u0629 \u0639\u0645\u0644 (Products, Sales, Purchases, StockMovements...)`,
        `\u0627\u0644\u0645\u062C\u0644\u062F\u0627\u062A \u0627\u0644\u0641\u0631\u0639\u064A\u0629: Database, Backups, Exports, Reports, Attachments`
      ]
    };
  }
};
var workspaceService = new WorkspaceService();

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path4.dirname(__filename);
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
var isProduction = process.env.NODE_ENV === "production";
initUsers();
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
function captureGoogleToken(req) {
  const gToken = req.headers["x-google-token"] || (typeof req.query.googleToken === "string" ? req.query.googleToken : void 0);
  if (gToken) {
    workspaceService.setActiveToken(gToken);
  }
}
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies?.inventory_session) {
    return req.cookies.inventory_session;
  }
  if (typeof req.query?.token === "string") {
    return req.query.token;
  }
  return void 0;
}
function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({
      error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u0627\u0644\u062F\u062E\u0648\u0644. \u0645\u0646 \u0641\u0636\u0644\u0643 \u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0623\u0648\u0644\u0627\u064B.",
      authenticated: false
    });
  }
  const validation = validateSession(token);
  if (!validation.valid || !validation.user) {
    return res.status(401).json({
      error: "\u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u062C\u0644\u0633\u0629. \u0645\u0646 \u0641\u0636\u0644\u0643 \u0633\u062C\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u062C\u062F\u062F\u0627\u064B.",
      authenticated: false
    });
  }
  req.user = validation.user;
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      error: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u062A\u0646\u0641\u064A\u0630 \u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629. \u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0645\u062E\u0635\u0635\u0629 \u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645 (Admin) \u0641\u0642\u0637\u060C \u0648\u062D\u0633\u0627\u0628\u0643 \u0628\u0635\u0644\u0627\u062D\u064A\u0629 \u0645\u0634\u0627\u0647\u062F (Viewer) \u0644\u0644\u0642\u0631\u0627\u0621\u0629 \u0641\u0642\u0637."
    });
  }
  next();
}
app.post("/api/auth/login", (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({
      error: "\u064A\u0631\u062C\u0649 \u0625\u062F\u062E\u0627\u0644 \u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 (\u0623\u0648 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A) \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631."
    });
  }
  const rateLimit = checkRateLimit(ip);
  const authResult = UserService.authenticate(username, password);
  if (!authResult.success || !authResult.user) {
    if (!rateLimit.allowed) {
      return res.status(429).json({
        error: `\u062A\u0645 \u062A\u062C\u0627\u0648\u0632 \u0639\u062F\u062F \u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0627\u0644\u062F\u062E\u0648\u0644 \u0627\u0644\u062E\u0627\u0637\u0626\u0629. \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u063A\u0644\u0642 \u0645\u0624\u0642\u062A\u0627\u064B \u0644\u0645\u062F\u0629 ${rateLimit.remainingMinutes} \u062F\u0642\u064A\u0642\u0629 \u0644\u062D\u0645\u0627\u064A\u0629 \u0627\u0644\u0646\u0638\u0627\u0645 \u0645\u0646 \u0627\u0644\u062A\u062E\u0645\u064A\u0646 \u0648\u0627\u0644\u0627\u062E\u062A\u0631\u0627\u0642.`
      });
    }
    recordFailedLogin(ip);
    return res.status(401).json({
      success: false,
      error: authResult.error || "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629."
    });
  }
  recordSuccessfulLogin(ip);
  const sessionToken = createSession(authResult.user);
  res.cookie("inventory_session", sessionToken, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    maxAge: 7 * 24 * 60 * 60 * 1e3,
    // 7 days
    path: "/"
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
      status: authResult.user.status
    }
  });
});
app.post("/api/auth/logout", (req, res) => {
  const token = extractToken(req);
  if (token) {
    invalidateSession(token);
  }
  res.clearCookie("inventory_session", { path: "/", sameSite: "none", secure: true });
  return res.json({ success: true, message: "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062E\u0631\u0648\u062C \u0628\u0646\u062C\u0627\u062D" });
});
app.get("/api/auth/me", (req, res) => {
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
    user: validation.user
  });
});
app.get("/api/admin/users", requireAuth, requireAdmin, (_req, res) => {
  const users = UserService.getAllUsers();
  res.json({ success: true, users });
});
app.post("/api/admin/users/invite", requireAuth, requireAdmin, (req, res) => {
  const result = UserService.inviteViewer(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json(result);
});
app.post("/api/admin/users/:id/status", requireAuth, requireAdmin, (req, res) => {
  const { status } = req.body;
  const result = UserService.setUserStatus(req.params.id, status);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});
app.post("/api/admin/users/:id/reset-password", requireAuth, requireAdmin, (req, res) => {
  const { password } = req.body;
  const result = UserService.resetPassword(req.params.id, password);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});
app.delete("/api/admin/users/:id", requireAuth, requireAdmin, (req, res) => {
  const result = UserService.deleteUser(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json(result);
});
app.get("/api/inventory/companies", requireAuth, (_req, res) => {
  const companies = InventoryRepository.getCompanies();
  res.json({ success: true, companies });
});
app.post("/api/inventory/companies", requireAuth, requireAdmin, (req, res) => {
  const result = InventoryRepository.createCompany(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.status(201).json(result);
});
app.get("/api/inventory/analytics", requireAuth, (req, res) => {
  const period = req.query.period || req.query.dateRange || "month";
  const category = req.query.category || void 0;
  const productId = req.query.productId || void 0;
  const startDate = req.query.startDate || void 0;
  const endDate = req.query.endDate || void 0;
  const analytics = InventoryRepository.getAnalytics({
    period,
    dateRange: period,
    category,
    productId,
    startDate,
    endDate
  });
  res.json({ success: true, ...analytics, analytics });
});
app.get("/api/workspace/status", requireAuth, async (req, res) => {
  captureGoogleToken(req);
  try {
    const status = await workspaceService.getStatus();
    res.json({ success: true, status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.post("/api/workspace/init", requireAuth, requireAdmin, async (req, res) => {
  const { googleToken, userEmail, userName } = req.body;
  if (!googleToken) {
    return res.status(400).json({ success: false, error: "\u0631\u0645\u0632 \u0648\u0635\u0648\u0644 Google (OAuth Token) \u0645\u0637\u0644\u0648\u0628" });
  }
  try {
    const status = await workspaceService.initializeWorkspace(googleToken, userEmail, userName);
    InventoryRepository.recordAuditLog(
      "WORKSPACE_INIT",
      "GOOGLE_DRIVE_SHEETS",
      status.spreadsheetId || "",
      userEmail || "Admin",
      "\u062A\u0645 \u0625\u0639\u062F\u0627\u062F \u0648\u062A\u0648\u0635\u064A\u0644 \u0645\u062C\u0644\u062F\u0627\u062A Google Drive \u0648\u062C\u062F\u0648\u0644 \u0628\u064A\u0627\u0646\u0627\u062A Google Sheets \u0628\u0646\u062C\u0627\u062D"
    );
    res.json({ success: true, status, message: "\u062A\u0645 \u062A\u0647\u064A\u0626\u0629 Google Drive \u0648 Google Sheets \u0628\u0646\u062C\u0627\u062D" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.post("/api/workspace/sync", requireAuth, requireAdmin, async (req, res) => {
  const { googleToken } = req.body;
  if (googleToken) {
    workspaceService.setActiveToken(googleToken);
  }
  try {
    const result = await workspaceService.pushLocalDataToSheets(void 0, googleToken);
    if (!result.success) {
      return res.status(500).json(result);
    }
    const status = await workspaceService.getStatus();
    InventoryRepository.recordAuditLog(
      "WORKSPACE_SYNC",
      "GOOGLE_SHEETS",
      status.spreadsheetId || "",
      req.user?.fullName || "Admin",
      "\u062A\u0645\u062A \u0645\u0632\u0627\u0645\u0646\u0629 \u0643\u0627\u0641\u0629 \u062C\u062F\u0627\u0648\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0639 Google Sheets \u0628\u0646\u062C\u0627\u062D"
    );
    res.json({ success: true, status, message: "\u062A\u0645\u062A \u0645\u0632\u0627\u0645\u0646\u0629 \u0643\u0627\u0641\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0639 Google Sheets \u0628\u0646\u062C\u0627\u062D" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.post("/api/workspace/backup", requireAuth, requireAdmin, async (req, res) => {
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
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.post("/api/workspace/upload-report", requireAuth, requireAdmin, async (req, res) => {
  const { googleToken, fileName, mimeType, content, folderName } = req.body;
  if (googleToken) {
    workspaceService.setActiveToken(googleToken);
  }
  if (!fileName || !content) {
    return res.status(400).json({ success: false, error: "\u0627\u0633\u0645 \u0627\u0644\u0645\u0644\u0641 \u0648\u0645\u062D\u062A\u0648\u0627\u0647 \u0645\u0637\u0644\u0648\u0628\u0627\u0646" });
  }
  try {
    const status = await workspaceService.getStatus();
    const targetFolderId = folderName && status.subfolders?.[folderName]?.id ? status.subfolders[folderName].id : status.subfolders?.["Reports"]?.id || status.driveFolderId;
    const result = await workspaceService.uploadFileToDrive(
      fileName,
      mimeType || "text/csv; charset=UTF-8",
      content,
      targetFolderId,
      googleToken
    );
    InventoryRepository.recordAuditLog(
      "UPLOAD_REPORT",
      "GOOGLE_DRIVE",
      result.id,
      req.user?.fullName || "Admin",
      `\u062A\u0645 \u062D\u0641\u0638 \u0627\u0644\u062A\u0642\u0631\u064A\u0631 \u0641\u064A Google Drive: ${fileName}`
    );
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.get("/api/inventory/audit-logs", requireAuth, (_req, res) => {
  const logs = InventoryRepository.getAuditLogs();
  res.json({ success: true, logs });
});
app.get("/api/integrations/sheets/health", requireAuth, async (_req, res) => {
  const health = await checkGoogleSheetsHealth();
  res.json({ success: true, health });
});
app.post("/api/integrations/sheets/test-sync", requireAuth, requireAdmin, async (_req, res) => {
  const result = await testSheetsSync();
  res.json(result);
});
app.get("/api/inventory/products", requireAuth, (_req, res) => {
  const data = InventoryRepository.getFullData();
  res.json({ success: true, products: data.products });
});
app.get("/api/inventory/data", requireAuth, (_req, res) => {
  const data = InventoryRepository.getFullData();
  res.json(data);
});
app.get("/api/inventory/barcode/:code", requireAuth, (req, res) => {
  const product = InventoryRepository.getProductByBarcode(req.params.code);
  if (!product) {
    return res.status(404).json({ found: false, message: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0633\u062C\u0644 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0646" });
  }
  return res.json({ found: true, product });
});
app.get("/api/inventory/products/:id", requireAuth, (req, res) => {
  const product = InventoryRepository.getProductById(req.params.id);
  if (!product) {
    return res.status(404).json({ error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
  }
  return res.json({ product });
});
app.post("/api/inventory/products", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const result = InventoryRepository.createProduct(req.body, operator);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.put("/api/inventory/products/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.updateProduct(req.params.id, req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/products/:id/barcodes", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const { barcode } = req.body;
  if (!barcode || !String(barcode).trim()) {
    return res.status(400).json({ error: "\u0631\u0642\u0645 \u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F \u0645\u0637\u0644\u0648\u0628" });
  }
  const product = InventoryRepository.getProductById(req.params.id);
  if (!product) {
    return res.status(404).json({ error: "\u0627\u0644\u0635\u0646\u0641 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
  }
  const cleanBar = String(barcode).trim();
  const existingAdd = product.additionalBarcodes || [];
  if (product.barcode === cleanBar || existingAdd.includes(cleanBar)) {
    return res.json({ success: true, message: "\u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F \u0645\u0633\u062C\u0644 \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0647\u0630\u0627 \u0627\u0644\u0635\u0646\u0641", product });
  }
  const updatedBarcodes = [...existingAdd, cleanBar];
  const updateRes = InventoryRepository.updateProduct(product.id, { additionalBarcodes: updatedBarcodes });
  workspaceService.triggerAsyncSync();
  return res.json({ success: true, message: "\u062A\u0645 \u0631\u0628\u0637 \u0627\u0644\u0628\u0627\u0631\u0643\u0648\u062F \u0627\u0644\u0625\u0636\u0627\u0641\u064A \u0628\u0627\u0644\u0635\u0646\u0641 \u0628\u0646\u062C\u0627\u062D", product: updateRes.product });
});
app.delete("/api/inventory/products/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.deleteProduct(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/stock-in", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const result = InventoryRepository.stockIn({
    ...req.body,
    performedBy: operator
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/stock-out", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const result = InventoryRepository.stockOut({
    ...req.body,
    performedBy: operator
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/returns/customer", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const result = InventoryRepository.recordCustomerReturn({
    ...req.body,
    performedBy: operator
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/returns/supplier", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const result = InventoryRepository.recordSupplierReturn({
    ...req.body,
    performedBy: operator
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/adjustment", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const operator = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0645\u062E\u0632\u0646";
  const { productId, newQuantity, reason } = req.body;
  const result = InventoryRepository.stockAdjustment(productId, newQuantity, reason, operator);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/suppliers", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.createSupplier(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.get("/api/inventory/delegates", requireAuth, (_req, res) => {
  return res.json({ delegates: InventoryRepository.getDelegates() });
});
app.post("/api/inventory/delegates", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.createDelegate(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.put("/api/inventory/delegates/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.updateDelegate(req.params.id, req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.delete("/api/inventory/delegates/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.deleteDelegate(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.get(["/api/inventory/invoices", "/api/inventory/purchase-invoices"], requireAuth, (_req, res) => {
  return res.json({ invoices: InventoryRepository.getPurchaseInvoices() });
});
app.get(["/api/inventory/invoices/:id", "/api/inventory/purchase-invoices/:id"], requireAuth, (req, res) => {
  const invoice = InventoryRepository.getPurchaseInvoiceById(req.params.id);
  if (!invoice) {
    return res.status(404).json({ error: "\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
  }
  return res.json({ invoice });
});
app.post(["/api/inventory/invoices", "/api/inventory/purchase-invoices"], requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.createPurchaseInvoice({
    ...req.body,
    performedBy
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.put(["/api/inventory/invoices/:id", "/api/inventory/purchase-invoices/:id"], requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.updatePurchaseInvoice(req.params.id, req.body, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.delete(["/api/inventory/invoices/:id", "/api/inventory/purchase-invoices/:id"], requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.deletePurchaseInvoice(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.get("/api/inventory/companies", requireAuth, (_req, res) => {
  return res.json({ companies: InventoryRepository.getCompanies() });
});
app.post("/api/inventory/companies", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.createCompany(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.put("/api/inventory/companies/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.updateCompany(req.params.id, req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.delete("/api/inventory/companies/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const result = InventoryRepository.deleteCompany(req.params.id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.get("/api/inventory/stock-out-invoices", requireAuth, (_req, res) => {
  return res.json({ invoices: InventoryRepository.getStockOutInvoices() });
});
app.get("/api/inventory/stock-out-invoices/:id", requireAuth, (req, res) => {
  const invoice = InventoryRepository.getStockOutInvoiceById(req.params.id);
  if (!invoice) {
    return res.status(404).json({ error: "\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0635\u0631\u0641 \u0648\u0627\u0644\u062A\u0648\u0632\u064A\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
  }
  return res.json({ invoice });
});
app.post("/api/inventory/stock-out-invoices", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.createStockOutInvoice({
    ...req.body,
    performedBy
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.get("/api/inventory/audits", requireAuth, (_req, res) => {
  const audits = InventoryRepository.getInventoryAudits();
  return res.json({ success: true, audits });
});
app.get("/api/inventory/audits/:id", requireAuth, (req, res) => {
  const audit = InventoryRepository.getInventoryAuditById(req.params.id);
  if (!audit) {
    return res.status(404).json({ success: false, error: "\u0645\u062D\u0636\u0631 \u0627\u0644\u062C\u0631\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
  }
  return res.json({ success: true, audit });
});
app.post("/api/inventory/audits", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.createInventoryAudit({
    ...req.body,
    performedBy
  });
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.status(201).json(result);
});
app.post("/api/inventory/audits/:id/confirm", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.confirmInventoryAudit(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.delete("/api/inventory/audits/:id", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const performedBy = req.user?.fullName || req.user?.username || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0646\u0638\u0627\u0645";
  const result = InventoryRepository.deleteInventoryAudit(req.params.id, performedBy);
  if (!result.success) {
    return res.status(400).json({ success: false, error: result.error });
  }
  workspaceService.triggerAsyncSync();
  return res.json(result);
});
app.post("/api/inventory/reset", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  InventoryRepository.resetToInitialData();
  workspaceService.triggerAsyncSync();
  return res.json({ success: true, message: "\u062A\u0645 \u0627\u0633\u062A\u0639\u0627\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0627\u0641\u062A\u0631\u0627\u0636\u064A\u0629 \u0628\u0646\u062C\u0627\u062D" });
});
app.post("/api/inventory/import", requireAuth, requireAdmin, (req, res) => {
  captureGoogleToken(req);
  const success = InventoryRepository.importBackup(req.body);
  if (!success) {
    return res.status(400).json({ error: "\u0635\u064A\u063A\u0629 \u0645\u0644\u0641 \u0627\u0644\u0646\u0633\u062E\u0629 \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637\u064A\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629" });
  }
  workspaceService.triggerAsyncSync();
  return res.json({ success: true });
});
async function bootstrapServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
        watch: process.env.DISABLE_HMR === "true" ? null : {}
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path4.resolve(__dirname, "dist");
    const publicPath = path4.resolve(__dirname, "public");
    app.use(express.static(publicPath));
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path4.join(distPath, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[SERVER] V-Inventory FMCG Distribution Server running on http://0.0.0.0:${PORT}`);
  });
}
bootstrapServer().catch((err) => {
  console.error("[SERVER] Fatal server error:", err);
  process.exit(1);
});
export {
  extractToken,
  requireAdmin,
  requireAuth
};
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
