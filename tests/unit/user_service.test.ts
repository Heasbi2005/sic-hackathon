/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  initUsers,
  resetUsersToDefault,
  createSession,
  validateSession,
  invalidateSession,
  invalidateUserSessions,
  checkRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
  UserService,
} from '../../server/userService';

describe('Phase 1: User Service, Authentication & RBAC Unit Tests', { concurrency: 1 }, () => {
  beforeEach(() => {
    resetUsersToDefault();
  });

  // ==========================================================================
  // PASSWORD CRYPTOGRAPHY & TIMING-SAFE VERIFICATION
  // ==========================================================================
  describe('Password Hashing & Cryptography', () => {
    test('hashPassword: produces deterministic 128-char hex scrypt hash with given salt', () => {
      const salt = 'a1b2c3d4e5f678901234567890abcdef';
      const hash1 = hashPassword('Secret@2026', salt);
      const hash2 = hashPassword('Secret@2026', salt);

      assert.equal(hash1, hash2);
      assert.equal(hash1.length, 128); // 64 bytes * 2 hex chars
    });

    test('hashPassword: salt isolation ensures same password with different salts yields distinct hashes', () => {
      const salt1 = '11111111111111111111111111111111';
      const salt2 = '22222222222222222222222222222222';
      const hash1 = hashPassword('Pass@123', salt1);
      const hash2 = hashPassword('Pass@123', salt2);

      assert.notEqual(hash1, hash2);
    });

    test('verifyPassword: timing-safe verification matches correct password and rejects wrong password', () => {
      const salt = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
      const hash = hashPassword('CorrectPassword123!', salt);

      assert.equal(verifyPassword('CorrectPassword123!', salt, hash), true);
      assert.equal(verifyPassword('WrongPassword123!', salt, hash), false);
      assert.equal(verifyPassword('', salt, hash), false);
    });
  });

  // ==========================================================================
  // SESSION LIFECYCLE & TOKEN VALIDATION
  // ==========================================================================
  describe('Session Token Lifecycle & Revocation', () => {
    test('createSession & validateSession: establishes active session and returns user profile without credentials', () => {
      const adminAuth = UserService.authenticate('admin', 'Admin@FMCG2026!');
      assert.equal(adminAuth.success, true);
      assert.ok(adminAuth.user);

      const token = createSession(adminAuth.user);
      assert.ok(token);
      assert.equal(token.length, 64); // 32 bytes hex

      const sessionValidation = validateSession(token);
      assert.equal(sessionValidation.valid, true);
      assert.ok(sessionValidation.user);
      assert.equal(sessionValidation.user.username, 'admin');
      assert.equal(sessionValidation.user.role, 'admin');
      assert.equal('hash' in (sessionValidation.user as any), false);
      assert.equal('salt' in (sessionValidation.user as any), false);
    });

    test('validateSession: rejects non-existent or empty tokens', () => {
      assert.equal(validateSession('').valid, false);
      assert.equal(validateSession('invalid-token-12345').valid, false);
    });

    test('invalidateSession: revokes specific active session token', () => {
      const auth = UserService.authenticate('admin', 'Admin@FMCG2026!');
      const token = createSession(auth.user!);

      assert.equal(validateSession(token).valid, true);
      invalidateSession(token);
      assert.equal(validateSession(token).valid, false);
    });

    test('invalidateUserSessions: revokes all sessions belonging to target user', () => {
      const auth = UserService.authenticate('admin', 'Admin@FMCG2026!');
      const token1 = createSession(auth.user!);
      const token2 = createSession(auth.user!);

      assert.equal(validateSession(token1).valid, true);
      assert.equal(validateSession(token2).valid, true);

      invalidateUserSessions(auth.user!.id);

      assert.equal(validateSession(token1).valid, false);
      assert.equal(validateSession(token2).valid, false);
    });
  });

  // ==========================================================================
  // BRUTE-FORCE RATE LIMITING ENGINE
  // ==========================================================================
  describe('Brute-Force Rate Limiting Engine', () => {
    test('rateLimit: allows initial attempts and locks IP after 5 consecutive failures', () => {
      const testIp = '192.168.1.105';
      recordSuccessfulLogin(testIp); // Clean slate

      // Attempts 1 to 4 should be allowed
      for (let i = 1; i <= 4; i++) {
        assert.equal(checkRateLimit(testIp).allowed, true);
        recordFailedLogin(testIp);
      }

      // 5th failed attempt triggers 15-minute lock
      recordFailedLogin(testIp);
      const lockedState = checkRateLimit(testIp);
      assert.equal(lockedState.allowed, false);
      assert.ok(lockedState.remainingMinutes! > 0 && lockedState.remainingMinutes! <= 15);

      // Successful login resets rate limit
      recordSuccessfulLogin(testIp);
      assert.equal(checkRateLimit(testIp).allowed, true);
    });
  });

  // ==========================================================================
  // USER SERVICE CRUD & RBAC ACCESS CONTROL
  // ==========================================================================
  describe('UserService CRUD & Role Guardrails', () => {
    test('authenticate: supports login by username or email and validates case-insensitivity', () => {
      // By username
      const byUser = UserService.authenticate('ADMIN', 'Admin@FMCG2026!');
      assert.equal(byUser.success, true);
      assert.equal(byUser.user?.role, 'admin');

      // By email
      const byEmail = UserService.authenticate('admin@vinventory.eg', 'Admin@FMCG2026!');
      assert.equal(byEmail.success, true);
      assert.equal(byEmail.user?.username, 'admin');

      // Wrong password
      const wrongPass = UserService.authenticate('admin', 'WrongPass!');
      assert.equal(wrongPass.success, false);
      assert.ok(wrongPass.error?.includes('اسم المستخدم أو كلمة المرور'));
    });

    test('getAllUsers: returns sanitized user collection without security credentials', () => {
      const users = UserService.getAllUsers();
      assert.ok(users.length >= 2);
      const admin = users.find(u => u.username === 'admin');
      const viewer = users.find(u => u.username === 'viewer');

      assert.ok(admin);
      assert.equal(admin.role, 'admin');
      assert.ok(viewer);
      assert.equal(viewer.role, 'viewer');

      users.forEach(u => {
        assert.equal('hash' in (u as any), false);
        assert.equal('salt' in (u as any), false);
      });
    });

    test('inviteViewer: registers new viewer, creates 48h invitation token, and prevents duplicate registration', () => {
      const uniqueSuffix = Date.now().toString().slice(-4);
      const payload = {
        fullName: 'أحمد محمود محاسب المخزن',
        email: `ahmed.auditor.${uniqueSuffix}@vinventory.eg`,
        username: `ahmed_auditor_${uniqueSuffix}`,
        temporaryPassword: 'TempPassword@2026',
      };

      const result = UserService.inviteViewer(payload);
      assert.equal(result.success, true);
      assert.ok(result.user);
      assert.equal(result.user.role, 'viewer');
      assert.ok(result.invitationLink?.includes('invite='));

      // Validate user can authenticate with temporary password
      const auth = UserService.authenticate(payload.username, payload.temporaryPassword);
      assert.equal(auth.success, true);
      assert.equal(auth.user?.fullName, payload.fullName);

      // Prevent duplicate username or email
      const dupResult = UserService.inviteViewer(payload);
      assert.equal(dupResult.success, false);
      assert.ok(dupResult.error?.includes('مسجل بالفعل'));
    });

    test('inviteViewer Validation: rejects payloads missing mandatory fields', () => {
      const res = UserService.inviteViewer({
        fullName: '',
        email: 'test@test.com',
        username: 'user1',
      });
      assert.equal(res.success, false);
      assert.ok(res.error?.includes('جميع الحقول مطلوبة'));
    });

    test('setUserStatus: deactivates user, invalidates active sessions, and protects sole admin', () => {
      const allUsers = UserService.getAllUsers();
      const viewer = allUsers.find(u => u.username === 'viewer') || allUsers.find(u => u.role === 'viewer')!;
      assert.ok(viewer);

      // Create active session for viewer
      const auth = UserService.authenticate(viewer.username, 'Viewer@2026!');
      const token = createSession(auth.user!);
      assert.equal(validateSession(token).valid, true);

      // Deactivate viewer
      const deactRes = UserService.setUserStatus(viewer.id, 'deactivated');
      assert.equal(deactRes.success, true);

      // Verify session was immediately invalidated
      assert.equal(validateSession(token).valid, false);

      // Verify login is blocked
      const blockedLogin = UserService.authenticate(viewer.username, 'Viewer@2026!');
      assert.equal(blockedLogin.success, false);
      assert.ok(blockedLogin.error?.includes('تم تعطيل هذا الحساب'));

      // Re-activate viewer
      UserService.setUserStatus(viewer.id, 'active');

      // Attempt deactivating the only admin must be rejected
      const admin = allUsers.find(u => u.role === 'admin')!;
      const adminDeact = UserService.setUserStatus(admin.id, 'deactivated');
      assert.equal(adminDeact.success, false);
      assert.ok(adminDeact.error?.includes('لا يمكن تعطيل حساب مدير النظام'));
    });

    test('resetPassword: updates password hash and revokes existing sessions', () => {
      const allUsers = UserService.getAllUsers();
      const viewer = allUsers.find(u => u.username === 'viewer') || allUsers.find(u => u.role === 'viewer')!;

      // Reject too short password (< 6 chars)
      const shortPassRes = UserService.resetPassword(viewer.id, '12345');
      assert.equal(shortPassRes.success, false);
      assert.ok(shortPassRes.error?.includes('لا تقل عن 6 أحرف'));

      // Successful reset
      const resetRes = UserService.resetPassword(viewer.id, 'NewStrongViewerPass@2026!');
      assert.equal(resetRes.success, true);

      // Authenticate with old password fails
      const oldAuth = UserService.authenticate(viewer.username, 'Viewer@2026!');
      assert.equal(oldAuth.success, false);

      // Authenticate with new password succeeds
      const newAuth = UserService.authenticate(viewer.username, 'NewStrongViewerPass@2026!');
      assert.equal(newAuth.success, true);

      // Restore password for other tests
      UserService.resetPassword(viewer.id, 'Viewer@2026!');
    });

    test('deleteUser: removes viewer account and rejects deletion of admin account', () => {
      const suffix = Date.now().toString().slice(-4);
      const invited = UserService.inviteViewer({
        fullName: 'مستخدم تجريبي للحذف',
        email: `delete.me.${suffix}@vinventory.eg`,
        username: `del_user_${suffix}`,
      });
      assert.ok(invited.user);

      // Delete viewer
      const delRes = UserService.deleteUser(invited.user.id);
      assert.equal(delRes.success, true);

      // Confirm removed from list
      const users = UserService.getAllUsers();
      assert.equal(users.some(u => u.id === invited.user!.id), false);

      // Reject deleting admin
      const admin = users.find(u => u.role === 'admin')!;
      const delAdmin = UserService.deleteUser(admin.id);
      assert.equal(delAdmin.success, false);
      assert.ok(delAdmin.error?.includes('لا يمكن حذف حساب مدير النظام'));
    });
  });
});
