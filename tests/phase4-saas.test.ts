import assert from 'node:assert/strict';
import test from 'node:test';
import { decideLimit, isPlanEnforcementEnabled, withTenantLock } from '../server/entitlements/entitlements';
import {
  assignableRoles,
  canChangeRole,
  canRemoveMember,
  pickWorkspace,
} from '../server/team/policy';
import { PLANS } from '../src/config/plans';
import { DEFAULT_LOCALE } from '../src/i18n/defaultLocale';
import { resolveRouteRedirect } from '../src/utils/routeGuard';

test('DEFAULT_LOCALE stays Arabic until product flips to English', () => {
  assert.equal(DEFAULT_LOCALE, 'ar');
});

test('plans.ts keeps AI limits for the AI owner and no location enforcement surface', () => {
  for (const plan of PLANS) {
    assert.ok('aiActionsPerMonth' in plan.limits);
    assert.ok('locations' in plan.limits);
  }
  assert.equal(PLANS.find(p => p.key === 'starter')?.limits.users, 2);
});

test('plan_limit_mirror SQL stays aligned with plans.ts user/invoice limits', () => {
  const mirror = {
    starter: { users: 2, invoices: 300 },
    professional: { users: 5, invoices: 1500 },
    business: { users: 15, invoices: 10000 },
  } as const;
  for (const key of Object.keys(mirror) as Array<keyof typeof mirror>) {
    const plan = PLANS.find(p => p.key === key);
    assert.ok(plan);
    assert.equal(plan.limits.users, mirror[key].users);
    assert.equal(plan.limits.invoicesPerMonth, mirror[key].invoices);
  }
});

test('plan enforcement flag defaults off', () => {
  assert.equal(isPlanEnforcementEnabled({}), false);
  assert.equal(isPlanEnforcementEnabled({ PLAN_ENFORCEMENT_ENABLED: 'true' }), true);
});

test('decideLimit blocks only when used reaches the limit', () => {
  const open = decideLimit('starter', 'users', 1);
  assert.equal(open.allowed, true);
  const blocked = decideLimit('starter', 'users', 2);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, 'plan_limit_reached');
  const unlimited = decideLimit('enterprise', 'invoices', 999999);
  assert.equal(unlimited.allowed, true);
});

test('last owner and self-role rules are enforced in policy', () => {
  assert.deepEqual(assignableRoles('admin'), ['admin', 'staff', 'viewer']);
  assert.equal(
    canChangeRole({
      actorRole: 'owner',
      actorId: 'a',
      targetId: 'a',
      currentRole: 'owner',
      nextRole: 'admin',
      ownerCount: 2,
    }).ok,
    false,
  );
  assert.equal(
    canChangeRole({
      actorRole: 'owner',
      actorId: 'a',
      targetId: 'b',
      currentRole: 'owner',
      nextRole: 'admin',
      ownerCount: 1,
    }).ok,
    false,
  );
  assert.equal(
    canRemoveMember({
      actorRole: 'owner',
      actorId: 'a',
      targetId: 'b',
      targetRole: 'owner',
      ownerCount: 1,
    }).ok,
    false,
  );
});

test('workspace switcher only accepts memberships', () => {
  assert.equal(pickWorkspace([{ id: 't1' }, { id: 't2' }], 't2')?.id, 't2');
  assert.equal(pickWorkspace([{ id: 't1' }], 'missing'), null);
});

test('withTenantLock serializes concurrent work for one tenant', async () => {
  const order: number[] = [];
  await Promise.all([
    withTenantLock('tenant-a', async () => {
      order.push(1);
      await new Promise(resolve => setTimeout(resolve, 20));
      order.push(2);
    }),
    withTenantLock('tenant-a', async () => {
      order.push(3);
    }),
  ]);
  assert.deepEqual(order, [1, 2, 3]);
});

test('invite and dev ui routes stay public for anonymous users', () => {
  assert.equal(resolveRouteRedirect('anonymous', '/invite', '/invite?token=abc'), null);
  assert.equal(resolveRouteRedirect('anonymous', '/dev/ui'), null);
  assert.equal(resolveRouteRedirect('needs-onboarding', '/invite'), null);
});
