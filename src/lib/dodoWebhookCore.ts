// Shared pure logic for Dodo Payments webhook processing.
// Imported by unit tests (Vitest) to verify schema compatibility, idempotency,
// failed-webhook retry semantics, and amount verification.

export interface DodoWebhookEvent {
  type: string;
  business_id?: string;
  timestamp?: string;
  data?: {
    payload_type?: string;
    payment_id?: string;
    subscription_id?: string;
    customer?: { customer_id?: string; email?: string };
    total_amount?: number;
    currency?: string;
    metadata?: Record<string, string>;
  };
}

export interface PlanPriceRow {
  id: string;
  monthly_price_paise: number;
  yearly_price_paise: number;
  active: boolean;
}

export function buildWebhookEventInsert(
  webhookId: string,
  event: DodoWebhookEvent
): Record<string, unknown> {
  return {
    provider: 'dodo',
    event_id: webhookId,
    event_type: event.type || 'unknown',
    payload: event,
    signature_verified: true,
    processed: false,
  };
}

/**
 * Returns true ONLY if the webhook was previously processed successfully.
 * A previously failed webhook (`processed === false`) MUST be retried.
 */
export function shouldSkipAsDuplicate(
  existing: { id: string; processed: boolean } | null | undefined
): boolean {
  return Boolean(existing && existing.processed === true);
}

export function verifyDodoPaymentAmount(params: {
  event: DodoWebhookEvent;
  plan: PlanPriceRow;
  billingCycle: 'monthly' | 'yearly';
}): { ok: true } | { ok: false; reason: string } {
  const { event, plan, billingCycle } = params;
  const totalAmount = event.data?.total_amount;
  const currency = (event.data?.currency ?? 'INR').toUpperCase();

  // Only enforce amount check when the event carries a payment total_amount
  if (totalAmount === undefined || totalAmount === null) {
    return { ok: true };
  }

  if (currency !== 'INR') {
    return { ok: false, reason: `Unexpected currency '${currency}' (expected INR)` };
  }

  const expectedPaise =
    billingCycle === 'yearly' ? plan.yearly_price_paise : plan.monthly_price_paise;

  if (!Number.isInteger(totalAmount) || totalAmount !== expectedPaise) {
    return {
      ok: false,
      reason: `Amount mismatch for ${plan.id} (${billingCycle}): expected ${expectedPaise} paise, got ${totalAmount}`,
    };
  }

  return { ok: true };
}

/**
 * Builds a subscriptions upsert row strictly matching `0002_subscription_control.sql`
 * (uses `current_period_start`, NOT `started_at`, and valid `provider` check value).
 */
export function buildDodoSubscriptionUpsert(params: {
  restaurantId: string;
  planId: string;
  billingCycle: 'monthly' | 'yearly';
  providerSubscriptionId?: string | null;
  providerCustomerId?: string | null;
  nowIso: string;
  baseValidTillIso?: string | null;
}): Record<string, unknown> {
  const nowMs = new Date(params.nowIso).getTime();
  const baseMs = params.baseValidTillIso
    ? Math.max(nowMs, new Date(params.baseValidTillIso).getTime())
    : nowMs;
  const days = params.billingCycle === 'yearly' ? 365 : 30;
  const validTill = new Date(baseMs + days * 86_400_000).toISOString();

  return {
    restaurant_id: params.restaurantId,
    plan_id: params.planId,
    status: 'active',
    billing_cycle: params.billingCycle,
    current_period_start: params.nowIso,
    valid_till: validTill,
    past_due_since: null,
    cancelled_at: null,
    cancel_at_period_end: false,
    suspended_reason: null,
    // 0002 check constraint allows ('razorpay', 'manual', 'none')
    provider: 'manual',
    ...(params.providerSubscriptionId
      ? { provider_subscription_id: params.providerSubscriptionId }
      : {}),
    ...(params.providerCustomerId
      ? { provider_customer_id: params.providerCustomerId }
      : {}),
    updated_at: params.nowIso,
  };
}

export type DodoLifecycleAction =
  | 'extend_and_activate'
  | 'sync_active_no_extend'
  | 'mark_past_due'
  | 'mark_cancelled'
  | 'ignore';

/**
 * Single source of truth for Dodo webhook lifecycle mapping.
 * CRITICAL: ONLY `payment.succeeded` extends `subscriptions.valid_till`.
 */
export function resolveDodoEventAction(eventType: string): DodoLifecycleAction {
  switch (eventType) {
    case 'payment.succeeded':
      return 'extend_and_activate';
    case 'subscription.active':
    case 'subscription.renewed':
      return 'sync_active_no_extend';
    case 'subscription.on_hold':
      return 'mark_past_due';
    case 'subscription.cancelled':
    case 'subscription.expired':
      return 'mark_cancelled';
    default:
      return 'ignore';
  }
}
