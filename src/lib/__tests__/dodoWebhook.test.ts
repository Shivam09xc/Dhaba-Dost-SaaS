import { describe, expect, it } from 'vitest';
import {
  buildDodoSubscriptionUpsert,
  buildWebhookEventInsert,
  resolveDodoEventAction,
  shouldSkipAsDuplicate,
  verifyDodoPaymentAmount,
  type DodoWebhookEvent,
  type PlanPriceRow,
} from '../dodoWebhookCore';

const PRO_PLAN: PlanPriceRow = {
  id: 'pro',
  monthly_price_paise: 39900,
  yearly_price_paise: 399000,
  active: true,
};

describe('dodoWebhookCore', () => {
  it('builds webhook_events insert with required event_type and signature_verified', () => {
    const sample: DodoWebhookEvent = {
      type: 'payment.succeeded',
      business_id: 'bus_test_01',
      timestamp: '2026-12-29T00:00:00Z',
      data: {
        payload_type: 'Payment',
        payment_id: 'pay_test_123',
        total_amount: 39900,
        currency: 'INR',
        customer: { customer_id: 'cus_test_123', email: 'owner@dhaba.test' },
        metadata: { restaurant_id: 'rest-1', plan_id: 'pro', billing_cycle: 'monthly' },
      },
    };

    const row = buildWebhookEventInsert('wh_evt_001', sample);
    expect(row.provider).toBe('dodo');
    expect(row.event_id).toBe('wh_evt_001');
    expect(row.event_type).toBe('payment.succeeded');
    expect(row.signature_verified).toBe(true);
    expect(row.processed).toBe(false);
  });

  it('retries previously failed webhooks and skips only processed=true duplicates', () => {
    expect(shouldSkipAsDuplicate(null)).toBe(false);
    expect(shouldSkipAsDuplicate({ id: '1', processed: false })).toBe(false);
    expect(shouldSkipAsDuplicate({ id: '1', processed: true })).toBe(true);
  });

  it('verifies payment amount and currency against server plan price', () => {
    const okEvent: DodoWebhookEvent = {
      type: 'payment.succeeded',
      data: { total_amount: 39900, currency: 'INR' },
    };
    expect(
      verifyDodoPaymentAmount({ event: okEvent, plan: PRO_PLAN, billingCycle: 'monthly' })
    ).toEqual({ ok: true });

    const wrongAmount: DodoWebhookEvent = {
      type: 'payment.succeeded',
      data: { total_amount: 19900, currency: 'INR' },
    };
    const res = verifyDodoPaymentAmount({
      event: wrongAmount,
      plan: PRO_PLAN,
      billingCycle: 'monthly',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('Amount mismatch');

    const wrongCurrency: DodoWebhookEvent = {
      type: 'payment.succeeded',
      data: { total_amount: 39900, currency: 'USD' },
    };
    const curRes = verifyDodoPaymentAmount({
      event: wrongCurrency,
      plan: PRO_PLAN,
      billingCycle: 'monthly',
    });
    expect(curRes.ok).toBe(false);
    if (!curRes.ok) expect(curRes.reason).toContain('currency');

    const yearlyOk: DodoWebhookEvent = {
      type: 'payment.succeeded',
      data: { total_amount: 399000, currency: 'INR' },
    };
    expect(
      verifyDodoPaymentAmount({ event: yearlyOk, plan: PRO_PLAN, billingCycle: 'yearly' })
    ).toEqual({ ok: true });
  });

  it('builds subscriptions upsert with current_period_start (never started_at) and valid provider', () => {
    const nowIso = '2026-12-29T00:00:00.000Z';
    const sub = buildDodoSubscriptionUpsert({
      restaurantId: 'rest-1',
      planId: 'pro',
      billingCycle: 'monthly',
      providerSubscriptionId: 'sub_test_1',
      providerCustomerId: 'cus_test_1',
      nowIso,
    });

    expect(sub.current_period_start).toBe(nowIso);
    expect(sub).not.toHaveProperty('started_at');
    expect(['razorpay', 'manual', 'none']).toContain(sub.provider);
    expect(sub.status).toBe('active');
    expect(sub.billing_cycle).toBe('monthly');
    expect(sub.provider_subscription_id).toBe('sub_test_1');
  });

  it('extends validity ONLY on payment.succeeded and maps renewed/on_hold/cancelled/expired properly', () => {
    expect(resolveDodoEventAction('payment.succeeded')).toBe('extend_and_activate');
    expect(resolveDodoEventAction('subscription.active')).toBe('sync_active_no_extend');
    expect(resolveDodoEventAction('subscription.renewed')).toBe('sync_active_no_extend');
    expect(resolveDodoEventAction('subscription.on_hold')).toBe('mark_past_due');
    expect(resolveDodoEventAction('subscription.cancelled')).toBe('mark_cancelled');
    expect(resolveDodoEventAction('subscription.expired')).toBe('mark_cancelled');
    expect(resolveDodoEventAction('customer.updated')).toBe('ignore');
  });
});
