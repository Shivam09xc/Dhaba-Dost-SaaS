import { describe, expect, it } from 'vitest';
import {
  assertTenantAccess,
  canAssignRole,
  canRemoveOrDemoteDhabaUser,
  canRemoveOrDemotePlatformAdmin,
  canTransitionLeadStatus,
  hasDhabaPermission,
  hasPlatformPermission,
  type DhabaUserRecord,
  type LeadStatus,
  type PlatformAdminRecord,
} from '../rbac';
import {
  IDLE_TIMEOUT_OPTIONS,
  evaluatePinAttempt,
  hashLockPin,
  isPasskeySupported,
  shouldAutoLock,
  type PinLockRecord,
} from '../screenLock';

describe('Platform RBAC', () => {
  it('grants super_admin full platform permissions', () => {
    expect(hasPlatformPermission('super_admin', 'leads.view')).toBe(true);
    expect(hasPlatformPermission('super_admin', 'leads.update')).toBe(true);
    expect(hasPlatformPermission('super_admin', 'payments.verify')).toBe(true);
    expect(hasPlatformPermission('super_admin', 'plans.manage')).toBe(true);
    expect(hasPlatformPermission('super_admin', 'admins.manage')).toBe(true);
    expect(hasPlatformPermission('super_admin', 'roles.assign')).toBe(true);
  });

  it('allows support to manage leads and view payments, but not assign roles or manage plans', () => {
    expect(hasPlatformPermission('support', 'leads.view')).toBe(true);
    expect(hasPlatformPermission('support', 'leads.update')).toBe(true);
    expect(hasPlatformPermission('support', 'payments.view')).toBe(true);
    expect(hasPlatformPermission('support', 'subscriptions.view')).toBe(true);
    expect(hasPlatformPermission('support', 'roles.assign')).toBe(false);
    expect(hasPlatformPermission('support', 'admins.manage')).toBe(false);
    expect(hasPlatformPermission('support', 'plans.manage')).toBe(false);
    expect(hasPlatformPermission('support', 'payments.verify')).toBe(false);
  });

  it('keeps viewer strictly read-only', () => {
    expect(hasPlatformPermission('viewer', 'leads.view')).toBe(true);
    expect(hasPlatformPermission('viewer', 'payments.view')).toBe(true);
    expect(hasPlatformPermission('viewer', 'subscriptions.view')).toBe(true);
    expect(hasPlatformPermission('viewer', 'audit.view')).toBe(true);
    expect(hasPlatformPermission('viewer', 'leads.update')).toBe(false);
    expect(hasPlatformPermission('viewer', 'payments.verify')).toBe(false);
    expect(hasPlatformPermission('viewer', 'subscriptions.manage')).toBe(false);
    expect(hasPlatformPermission('viewer', 'admins.manage')).toBe(false);
    expect(hasPlatformPermission('viewer', 'roles.assign')).toBe(false);
  });

  it('denies removed or inactive platform users', () => {
    expect(hasPlatformPermission('super_admin', 'admins.manage', false)).toBe(false);
    expect(hasPlatformPermission(null, 'leads.view', true)).toBe(false);
  });
});

describe('Dhaba RBAC & Tenant Isolation', () => {
  it('enforces permissions for owner, cashier, waiter, and kitchen', () => {
    expect(hasDhabaPermission('owner', 'staff.manage')).toBe(true);
    expect(hasDhabaPermission('owner', 'bills.cancel')).toBe(true);
    expect(hasDhabaPermission('owner', 'settings.manage')).toBe(true);

    expect(hasDhabaPermission('cashier', 'bills.create')).toBe(true);
    expect(hasDhabaPermission('cashier', 'bills.discount')).toBe(true);
    expect(hasDhabaPermission('cashier', 'staff.manage')).toBe(false);
    expect(hasDhabaPermission('cashier', 'bills.cancel')).toBe(false);

    expect(hasDhabaPermission('waiter', 'orders.create')).toBe(true);
    expect(hasDhabaPermission('waiter', 'kot.update')).toBe(true);
    expect(hasDhabaPermission('waiter', 'bills.create')).toBe(false);

    expect(hasDhabaPermission('kitchen', 'kot.update')).toBe(true);
    expect(hasDhabaPermission('kitchen', 'orders.create')).toBe(false);
    expect(hasDhabaPermission('kitchen', 'reports.view')).toBe(false);
  });

  it('denies removed or inactive dhaba users', () => {
    expect(hasDhabaPermission('owner', 'bills.create', false)).toBe(false);
    expect(hasDhabaPermission(undefined, 'orders.create', true)).toBe(false);
  });

  it('blocks cross-tenant access between Dhaba A and Dhaba B', () => {
    expect(() => assertTenantAccess('dhaba-a', 'dhaba-a')).not.toThrow();
    expect(() => assertTenantAccess('dhaba-a', 'dhaba-b')).toThrow('CROSS_TENANT_ACCESS_DENIED');
    expect(() => assertTenantAccess('dhaba-a', null)).toThrow('CROSS_TENANT_ACCESS_DENIED');
  });
});

describe('Role Assignment & Last Admin/Owner Guards', () => {
  it('blocks self-role change for both platform and dhaba users', () => {
    expect(
      canAssignRole({
        actorScope: 'platform',
        actorRole: 'super_admin',
        actorRestaurantId: null,
        actorUserId: 'u1',
        targetScope: 'platform',
        targetRole: 'viewer',
        targetRestaurantId: null,
        targetUserId: 'u1',
      })
    ).toEqual({ allowed: false, reason: 'SELF_ROLE_CHANGE_FORBIDDEN' });

    expect(
      canAssignRole({
        actorScope: 'dhaba',
        actorRole: 'owner',
        actorRestaurantId: 'rest-a',
        actorUserId: 'o1',
        targetScope: 'dhaba',
        targetRole: 'cashier',
        targetRestaurantId: 'rest-a',
        targetUserId: 'o1',
      })
    ).toEqual({ allowed: false, reason: 'SELF_ROLE_CHANGE_FORBIDDEN' });
  });

  it('prevents dhaba owner from assigning platform roles or cross-tenant staff roles', () => {
    expect(
      canAssignRole({
        actorScope: 'dhaba',
        actorRole: 'owner',
        actorRestaurantId: 'rest-a',
        actorUserId: 'owner-a',
        targetScope: 'platform',
        targetRole: 'support',
        targetRestaurantId: null,
        targetUserId: 'user-x',
      })
    ).toEqual({ allowed: false, reason: 'DHABA_CANNOT_ASSIGN_PLATFORM_ROLE' });

    expect(
      canAssignRole({
        actorScope: 'dhaba',
        actorRole: 'owner',
        actorRestaurantId: 'rest-a',
        actorUserId: 'owner-a',
        targetScope: 'dhaba',
        targetRole: 'cashier',
        targetRestaurantId: 'rest-b',
        targetUserId: 'staff-b',
      })
    ).toEqual({ allowed: false, reason: 'CROSS_TENANT_FORBIDDEN' });

    expect(
      canAssignRole({
        actorScope: 'dhaba',
        actorRole: 'owner',
        actorRestaurantId: 'rest-a',
        actorUserId: 'owner-a',
        targetScope: 'dhaba',
        targetRole: 'cashier',
        targetRestaurantId: 'rest-a',
        targetUserId: 'staff-a',
      })
    ).toEqual({ allowed: true });
  });

  it('allows only active super_admin to assign platform roles', () => {
    expect(
      canAssignRole({
        actorScope: 'platform',
        actorRole: 'support',
        actorRestaurantId: null,
        actorUserId: 'sup-1',
        targetScope: 'platform',
        targetRole: 'viewer',
        targetRestaurantId: null,
        targetUserId: 'new-1',
      })
    ).toEqual({ allowed: false, reason: 'PLATFORM_SUPER_ADMIN_REQUIRED' });

    expect(
      canAssignRole({
        actorScope: 'platform',
        actorRole: 'super_admin',
        actorRestaurantId: null,
        actorUserId: 'sa-1',
        actorActive: false,
        targetScope: 'platform',
        targetRole: 'viewer',
        targetRestaurantId: null,
        targetUserId: 'new-1',
      })
    ).toEqual({ allowed: false, reason: 'ACTOR_INACTIVE' });

    expect(
      canAssignRole({
        actorScope: 'platform',
        actorRole: 'super_admin',
        actorRestaurantId: null,
        actorUserId: 'sa-1',
        targetScope: 'platform',
        targetRole: 'support',
        targetRestaurantId: null,
        targetUserId: 'new-1',
      })
    ).toEqual({ allowed: true });
  });

  it('blocks removing or demoting the last active super_admin', () => {
    const solo: PlatformAdminRecord[] = [
      { id: 'sa-1', role: 'super_admin', active: true },
      { id: 'sup-1', role: 'support', active: true },
    ];
    expect(canRemoveOrDemotePlatformAdmin(solo, 'sa-1')).toEqual({
      allowed: false,
      reason: 'LAST_SUPER_ADMIN',
    });

    const pair: PlatformAdminRecord[] = [
      { id: 'sa-1', role: 'super_admin', active: true },
      { id: 'sa-2', role: 'super_admin', active: true },
    ];
    expect(canRemoveOrDemotePlatformAdmin(pair, 'sa-1')).toEqual({ allowed: true });
  });

  it('blocks removing or demoting the last active owner per restaurant', () => {
    const users: DhabaUserRecord[] = [
      { id: 'o-a1', restaurantId: 'rest-a', role: 'owner', active: true },
      { id: 'c-a1', restaurantId: 'rest-a', role: 'cashier', active: true },
      { id: 'o-b1', restaurantId: 'rest-b', role: 'owner', active: true },
      { id: 'o-b2', restaurantId: 'rest-b', role: 'owner', active: true },
    ];

    expect(canRemoveOrDemoteDhabaUser(users, 'o-a1')).toEqual({
      allowed: false,
      reason: 'LAST_OWNER',
    });
    expect(canRemoveOrDemoteDhabaUser(users, 'o-b1')).toEqual({ allowed: true });
    expect(canRemoveOrDemoteDhabaUser(users, 'c-a1')).toEqual({ allowed: true });
  });
});

describe('Lead Status Lifecycle', () => {
  it('follows signed_up -> viewed_plans -> payment_pending -> paid -> expired and allows safe re-upgrade', () => {
    const forwardPath: LeadStatus[] = [
      'signed_up',
      'viewed_plans',
      'payment_pending',
      'paid',
      'expired',
    ];
    for (let i = 0; i < forwardPath.length - 1; i += 1) {
      expect(canTransitionLeadStatus(forwardPath[i], forwardPath[i + 1])).toBe(true);
    }

    expect(canTransitionLeadStatus('paid', 'viewed_plans')).toBe(false);
    expect(canTransitionLeadStatus('payment_pending', 'signed_up')).toBe(false);
    expect(canTransitionLeadStatus('expired', 'viewed_plans')).toBe(true);
    expect(canTransitionLeadStatus('expired', 'payment_pending')).toBe(true);
    expect(canTransitionLeadStatus('expired', 'paid')).toBe(true);
    expect(canTransitionLeadStatus('expired', 'signed_up')).toBe(false);
  });
});

describe('Screen Lock', () => {
  it('hashes PIN deterministically with salt and never returns plaintext', async () => {
    const hash1 = await hashLockPin('4829', 'user-salt-1');
    const hash2 = await hashLockPin('4829', 'user-salt-1');
    const hashDifferentSalt = await hashLockPin('4829', 'user-salt-2');

    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hashDifferentSalt);
    expect(hash1).not.toContain('4829');
    expect(hash1.length).toBe(64);
  });

  it('increments wrong attempts, locks after 5 tries, and unlocks after cooldown', async () => {
    const correctHash = await hashLockPin('1234', 'salt-1');
    const wrongHash = await hashLockPin('9999', 'salt-1');

    let record: PinLockRecord = {
      pinHash: correctHash,
      failedAttempts: 0,
      lockedUntil: null,
    };

    const t0 = 1_000_000;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = evaluatePinAttempt(record, wrongHash, t0 + attempt * 100);
      expect(res.ok).toBe(false);
      expect(res.reason).toBe('invalid');
      expect(res.nextRecord.failedAttempts).toBe(attempt);
      expect(res.nextRecord.lockedUntil).toBeNull();
      record = res.nextRecord;
    }

    const fifth = evaluatePinAttempt(record, wrongHash, t0 + 500, 5, 60_000);
    expect(fifth.ok).toBe(false);
    expect(fifth.reason).toBe('locked');
    expect(fifth.nextRecord.failedAttempts).toBe(5);
    expect(fifth.nextRecord.lockedUntil).toBe(t0 + 500 + 60_000);
    record = fifth.nextRecord;

    // Even the correct PIN is rejected while locked
    const duringLock = evaluatePinAttempt(record, correctHash, t0 + 30_000);
    expect(duringLock.ok).toBe(false);
    expect(duringLock.reason).toBe('locked');

    // After cooldown expires, correct PIN unlocks and resets attempts
    const afterCooldown = evaluatePinAttempt(record, correctHash, t0 + 60_500);
    expect(afterCooldown.ok).toBe(true);
    expect(afterCooldown.nextRecord.failedAttempts).toBe(0);
    expect(afterCooldown.nextRecord.lockedUntil).toBeNull();
  });

  it('supports configured idle timeout options and auto-lock checks', () => {
    expect(IDLE_TIMEOUT_OPTIONS).toEqual([2, 5, 15, 30]);
    expect(shouldAutoLock(10_000, 10_000 + 2 * 60_000 - 1, 2)).toBe(false);
    expect(shouldAutoLock(10_000, 10_000 + 2 * 60_000, 2)).toBe(true);
    expect(shouldAutoLock(10_000, 10_000 + 15 * 60_000, 15)).toBe(true);
  });

  it('marks passkey support as experimental', () => {
    const result = isPasskeySupported();
    expect(result.experimental).toBe(true);
    expect(typeof result.supported).toBe('boolean');
  });
});
