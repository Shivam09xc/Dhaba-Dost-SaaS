import type { PlanId } from '@/types/domain';

export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'cancelled' | 'suspended';

export type EntitlementStatus =
  | 'suspended'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'trial'
  | 'read_only';

export type EntitlementSource =
  | 'suspended'
  | 'free_grant'
  | 'paid'
  | 'trial'
  | 'read_only';

export type PlanLimits = Record<string, number>;

export interface Entitlement {
  status: EntitlementStatus;
  plan_id: PlanId;
  source: EntitlementSource;
  days_left: number;
  valid_till: string | null;
  read_only: boolean;
  limits: PlanLimits;
}

export interface SubscriptionRecord {
  plan_id: PlanId;
  status: SubscriptionStatus;
  valid_till: string | null;
  past_due_since?: string | null;
  updated_at?: string | null;
}

export interface FreeGrantRecord {
  plan_id: PlanId;
  starts_at: string;
  ends_at: string;
  revoked_at?: string | null;
}

export interface EntitlementInput {
  subscription: SubscriptionRecord | null;
  freeGrants?: FreeGrantRecord[];
  /** Fallback from restaurants.trial_ends_at when no subscription row exists */
  restaurantTrialEndsAt?: string | null;
  restaurantPlanId?: PlanId;
  planLimitsMap?: Partial<Record<PlanId, PlanLimits>>;
  now?: Date | string | number;
}

export interface CachedEntitlementEnvelope {
  entitlement: Entitlement;
  cached_at: number;
  expires_at: number;
}

export const PAST_DUE_GRACE_DAYS = 7;
export const DEFAULT_ENTITLEMENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MS_PER_DAY = 86_400_000;

export const DEFAULT_PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: { tables: 5, staff: 2, devices: 1, bills_per_month: 100 },
  basic: { tables: 15, staff: 5, devices: 2, bills_per_month: -1 },
  pro: { tables: 40, staff: 15, devices: 4, bills_per_month: -1 },
  hotel: { tables: -1, staff: -1, devices: -1, bills_per_month: -1 },
};

function toMs(value: Date | string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function calcDaysLeft(targetMs: number, nowMs: number): number {
  if (targetMs <= nowMs) return 0;
  return Math.max(0, Math.ceil((targetMs - nowMs) / MS_PER_DAY));
}

function getLimits(
  planId: PlanId,
  customMap?: Partial<Record<PlanId, PlanLimits>>,
): PlanLimits {
  return customMap?.[planId] ?? DEFAULT_PLAN_LIMITS[planId] ?? DEFAULT_PLAN_LIMITS.free;
}

/**
 * Pure TypeScript mirror of Postgres `public.get_entitlement(p_restaurant_id)`.
 * Priority order:
 *   1. suspended -> read_only
 *   2. active free_grant (starts_at <= now < ends_at, not revoked) -> free_grant plan
 *   3. paid (active, past_due within 7-day grace, cancelled before valid_till) -> paid plan
 *   4. trial (valid_till > now) -> trial plan
 *   5. otherwise -> read_only (data is NEVER deleted)
 */
export function resolveEntitlement(input: EntitlementInput): Entitlement {
  const nowMs = toMs(input.now) ?? Date.now();
  const sub = input.subscription;
  const grants = input.freeGrants ?? [];
  const limitsMap = input.planLimitsMap;

  // 1. Suspended always wins -> read_only
  if (sub && sub.status === 'suspended') {
    return {
      status: 'suspended',
      plan_id: sub.plan_id,
      source: 'suspended',
      days_left: 0,
      valid_till: null,
      read_only: true,
      limits: getLimits(sub.plan_id, limitsMap),
    };
  }

  // 2. Active free_grant (pick the one ending latest)
  const activeGrant = grants
    .filter((g) => {
      if (g.revoked_at) return false;
      const startMs = toMs(g.starts_at);
      const endMs = toMs(g.ends_at);
      return startMs !== null && endMs !== null && startMs <= nowMs && endMs > nowMs;
    })
    .sort((a, b) => (toMs(b.ends_at) ?? 0) - (toMs(a.ends_at) ?? 0))[0];

  if (activeGrant) {
    const endMs = toMs(activeGrant.ends_at)!;
    return {
      status: 'active',
      plan_id: activeGrant.plan_id,
      source: 'free_grant',
      days_left: calcDaysLeft(endMs, nowMs),
      valid_till: new Date(endMs).toISOString(),
      read_only: false,
      limits: getLimits(activeGrant.plan_id, limitsMap),
    };
  }

  // 3 & 4. Subscription states
  if (sub) {
    const validTillMs = toMs(sub.valid_till);

    // 3a. active
    if (sub.status === 'active' && (validTillMs === null || validTillMs > nowMs)) {
      return {
        status: 'active',
        plan_id: sub.plan_id,
        source: 'paid',
        days_left: validTillMs !== null ? calcDaysLeft(validTillMs, nowMs) : 0,
        valid_till: validTillMs !== null ? new Date(validTillMs).toISOString() : null,
        read_only: false,
        limits: getLimits(sub.plan_id, limitsMap),
      };
    }

    // 3b. past_due within 7-day grace window
    if (sub.status === 'past_due') {
      const graceBaseMs = toMs(sub.past_due_since) ?? toMs(sub.updated_at) ?? nowMs;
      const graceEndMs = graceBaseMs + PAST_DUE_GRACE_DAYS * MS_PER_DAY;
      if (graceEndMs > nowMs) {
        return {
          status: 'past_due',
          plan_id: sub.plan_id,
          source: 'paid',
          days_left: calcDaysLeft(graceEndMs, nowMs),
          valid_till: new Date(graceEndMs).toISOString(),
          read_only: false,
          limits: getLimits(sub.plan_id, limitsMap),
        };
      }
    }

    // 3c. cancelled before valid_till
    if (sub.status === 'cancelled' && validTillMs !== null && validTillMs > nowMs) {
      return {
        status: 'cancelled',
        plan_id: sub.plan_id,
        source: 'paid',
        days_left: calcDaysLeft(validTillMs, nowMs),
        valid_till: new Date(validTillMs).toISOString(),
        read_only: false,
        limits: getLimits(sub.plan_id, limitsMap),
      };
    }

    // 4a. trial from subscriptions
    if (sub.status === 'trial' && validTillMs !== null && validTillMs > nowMs) {
      return {
        status: 'trial',
        plan_id: sub.plan_id,
        source: 'trial',
        days_left: calcDaysLeft(validTillMs, nowMs),
        valid_till: new Date(validTillMs).toISOString(),
        read_only: false,
        limits: getLimits(sub.plan_id, limitsMap),
      };
    }
  } else {
    // 4b. Fallback trial from restaurants.trial_ends_at
    const trialEndMs = toMs(input.restaurantTrialEndsAt);
    if (trialEndMs !== null && trialEndMs > nowMs) {
      const planId: PlanId = input.restaurantPlanId ?? 'pro';
      return {
        status: 'trial',
        plan_id: planId,
        source: 'trial',
        days_left: calcDaysLeft(trialEndMs, nowMs),
        valid_till: new Date(trialEndMs).toISOString(),
        read_only: false,
        limits: getLimits(planId, limitsMap),
      };
    }
  }

  // 5. Fallback -> read_only (data is NEVER deleted)
  return {
    status: 'read_only',
    plan_id: 'free',
    source: 'read_only',
    days_left: 0,
    valid_till: null,
    read_only: true,
    limits: getLimits('free', limitsMap),
  };
}

function getCacheKey(restaurantId: string): string {
  return `dhaba_dost_entitlement_${restaurantId}`;
}

export function cacheEntitlement(
  restaurantId: string,
  entitlement: Entitlement,
  ttlMs: number = DEFAULT_ENTITLEMENT_CACHE_TTL_MS,
  nowMs: number = Date.now(),
): CachedEntitlementEnvelope | null {
  if (typeof globalThis.localStorage === 'undefined') return null;
  const envelope: CachedEntitlementEnvelope = {
    entitlement,
    cached_at: nowMs,
    expires_at: nowMs + Math.max(0, ttlMs),
  };
  try {
    globalThis.localStorage.setItem(getCacheKey(restaurantId), JSON.stringify(envelope));
    return envelope;
  } catch {
    return null;
  }
}

export function readCachedEntitlement(
  restaurantId: string,
  nowMs: number = Date.now(),
): Entitlement | null {
  if (typeof globalThis.localStorage === 'undefined') return null;
  try {
    const raw = globalThis.localStorage.getItem(getCacheKey(restaurantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedEntitlementEnvelope>;
    if (
      !parsed ||
      typeof parsed.expires_at !== 'number' ||
      !parsed.entitlement ||
      parsed.expires_at <= nowMs
    ) {
      return null;
    }
    return parsed.entitlement;
  } catch {
    return null;
  }
}

export function clearCachedEntitlement(restaurantId: string): void {
  if (typeof globalThis.localStorage === 'undefined') return;
  try {
    globalThis.localStorage.removeItem(getCacheKey(restaurantId));
  } catch {
    // ignore storage errors
  }
}
