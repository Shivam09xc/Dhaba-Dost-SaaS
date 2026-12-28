import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolveEntitlement,
  cacheEntitlement,
  readCachedEntitlement,
  clearCachedEntitlement,
  DEFAULT_PLAN_LIMITS,
} from '../entitlement';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const daysFromNow = (days: number) =>
  new Date(NOW.getTime() + days * 86_400_000).toISOString();

describe('resolveEntitlement', () => {
  it('1. suspended overrides active free grant, paid active, and trial', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'pro',
        status: 'suspended',
        valid_till: daysFromNow(30),
      },
      freeGrants: [
        {
          plan_id: 'hotel',
          starts_at: daysFromNow(-1),
          ends_at: daysFromNow(60),
        },
      ],
      restaurantTrialEndsAt: daysFromNow(14),
    });

    expect(result.status).toBe('suspended');
    expect(result.source).toBe('suspended');
    expect(result.read_only).toBe(true);
    expect(result.days_left).toBe(0);
    expect(result.valid_till).toBeNull();
  });

  it('2. active free_grant overrides paid active, past_due, cancelled, and trial', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'active',
        valid_till: daysFromNow(15),
      },
      freeGrants: [
        {
          plan_id: 'pro',
          starts_at: daysFromNow(-2),
          ends_at: daysFromNow(10),
        },
        {
          plan_id: 'hotel',
          starts_at: daysFromNow(-2),
          ends_at: daysFromNow(45),
        },
      ],
    });

    expect(result.status).toBe('active');
    expect(result.source).toBe('free_grant');
    expect(result.plan_id).toBe('hotel');
    expect(result.read_only).toBe(false);
    expect(result.days_left).toBe(45);
    expect(result.limits).toEqual(DEFAULT_PLAN_LIMITS.hotel);
  });

  it('ignores revoked or future free_grant', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'active',
        valid_till: daysFromNow(12),
      },
      freeGrants: [
        {
          plan_id: 'hotel',
          starts_at: daysFromNow(-5),
          ends_at: daysFromNow(30),
          revoked_at: daysFromNow(-1),
        },
        {
          plan_id: 'pro',
          starts_at: daysFromNow(2),
          ends_at: daysFromNow(30),
        },
      ],
    });

    expect(result.source).toBe('paid');
    expect(result.plan_id).toBe('basic');
    expect(result.days_left).toBe(12);
  });

  it('expired free_grant falls back cleanly to paid / trial / read_only', () => {
    const expiredGrant = [
      {
        plan_id: 'hotel' as const,
        starts_at: daysFromNow(-30),
        ends_at: daysFromNow(-1),
      },
    ];

    const fallbackPaid = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'pro',
        status: 'active',
        valid_till: daysFromNow(20),
      },
      freeGrants: expiredGrant,
    });
    expect(fallbackPaid.source).toBe('paid');
    expect(fallbackPaid.plan_id).toBe('pro');
    expect(fallbackPaid.read_only).toBe(false);

    const fallbackTrial = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'trial',
        valid_till: daysFromNow(5),
      },
      freeGrants: expiredGrant,
    });
    expect(fallbackTrial.source).toBe('trial');
    expect(fallbackTrial.status).toBe('trial');
    expect(fallbackTrial.read_only).toBe(false);

    const fallbackReadOnly = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'trial',
        valid_till: daysFromNow(-2),
      },
      freeGrants: expiredGrant,
    });
    expect(fallbackReadOnly.source).toBe('read_only');
    expect(fallbackReadOnly.status).toBe('read_only');
    expect(fallbackReadOnly.plan_id).toBe('free');
    expect(fallbackReadOnly.read_only).toBe(true);
  });

  it('3a. active paid subscription grants access with exact days_left', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'pro',
        status: 'active',
        valid_till: daysFromNow(30),
      },
    });

    expect(result.status).toBe('active');
    expect(result.source).toBe('paid');
    expect(result.plan_id).toBe('pro');
    expect(result.read_only).toBe(false);
    expect(result.days_left).toBe(30);
  });

  it('3b. past_due stays writable within 7-day grace period', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'past_due',
        valid_till: daysFromNow(-3),
        past_due_since: daysFromNow(-3),
      },
    });

    expect(result.status).toBe('past_due');
    expect(result.source).toBe('paid');
    expect(result.plan_id).toBe('basic');
    expect(result.read_only).toBe(false);
    expect(result.days_left).toBe(4);
  });

  it('3b. past_due after 7-day grace falls back to read_only', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'basic',
        status: 'past_due',
        valid_till: daysFromNow(-8),
        past_due_since: daysFromNow(-7),
      },
    });

    expect(result.status).toBe('read_only');
    expect(result.source).toBe('read_only');
    expect(result.plan_id).toBe('free');
    expect(result.read_only).toBe(true);
    expect(result.days_left).toBe(0);
  });

  it('3c. cancelled keeps paid access before valid_till, then falls back to read_only', () => {
    const beforeEnd = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'hotel',
        status: 'cancelled',
        valid_till: daysFromNow(6),
      },
    });
    expect(beforeEnd.status).toBe('cancelled');
    expect(beforeEnd.source).toBe('paid');
    expect(beforeEnd.plan_id).toBe('hotel');
    expect(beforeEnd.read_only).toBe(false);
    expect(beforeEnd.days_left).toBe(6);

    const afterEnd = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'hotel',
        status: 'cancelled',
        valid_till: daysFromNow(0),
      },
    });
    expect(afterEnd.status).toBe('read_only');
    expect(afterEnd.source).toBe('read_only');
    expect(afterEnd.read_only).toBe(true);
  });

  it('4. trial from subscription or restaurant fallback works while valid', () => {
    const subTrial = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'pro',
        status: 'trial',
        valid_till: daysFromNow(9),
      },
    });
    expect(subTrial.status).toBe('trial');
    expect(subTrial.source).toBe('trial');
    expect(subTrial.read_only).toBe(false);
    expect(subTrial.days_left).toBe(9);

    const restaurantTrial = resolveEntitlement({
      now: NOW,
      subscription: null,
      restaurantPlanId: 'pro',
      restaurantTrialEndsAt: daysFromNow(14),
    });
    expect(restaurantTrial.status).toBe('trial');
    expect(restaurantTrial.source).toBe('trial');
    expect(restaurantTrial.plan_id).toBe('pro');
    expect(restaurantTrial.read_only).toBe(false);
    expect(restaurantTrial.days_left).toBe(14);
  });

  it('5. no subscription and no active trial returns read_only with free limits', () => {
    const result = resolveEntitlement({
      now: NOW,
      subscription: null,
      restaurantTrialEndsAt: daysFromNow(-1),
    });

    expect(result.status).toBe('read_only');
    expect(result.source).toBe('read_only');
    expect(result.plan_id).toBe('free');
    expect(result.read_only).toBe(true);
    expect(result.days_left).toBe(0);
    expect(result.limits).toEqual(DEFAULT_PLAN_LIMITS.free);
  });
});

describe('entitlement offline cache', () => {
  const restaurantId = 'rest-test-001';

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('returns cached entitlement before expiry and null after expiry', () => {
    const entitlement = resolveEntitlement({
      now: NOW,
      subscription: {
        plan_id: 'pro',
        status: 'active',
        valid_till: daysFromNow(25),
      },
    });

    const baseMs = NOW.getTime();
    const ttlMs = 60_000;
    const saved = cacheEntitlement(restaurantId, entitlement, ttlMs, baseMs);
    expect(saved).not.toBeNull();
    expect(saved?.expires_at).toBe(baseMs + ttlMs);

    expect(readCachedEntitlement(restaurantId, baseMs + 30_000)).toEqual(entitlement);
    expect(readCachedEntitlement(restaurantId, baseMs + ttlMs)).toBeNull();
    expect(readCachedEntitlement(restaurantId, baseMs + ttlMs + 1)).toBeNull();
  });

  it('clears cached entitlement cleanly and handles corrupt JSON', () => {
    const entitlement = resolveEntitlement({
      now: NOW,
      subscription: null,
    });
    cacheEntitlement(restaurantId, entitlement, 60_000, NOW.getTime());
    clearCachedEntitlement(restaurantId);
    expect(readCachedEntitlement(restaurantId, NOW.getTime())).toBeNull();

    localStorage.setItem(`dhaba_dost_entitlement_${restaurantId}`, '{broken-json');
    expect(readCachedEntitlement(restaurantId, NOW.getTime())).toBeNull();
  });
});
