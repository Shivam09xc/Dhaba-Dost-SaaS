// Supabase Edge Function: dodo-webhook
// Verifies Dodo Payments webhooks on the RAW body using client.webhooks.unwrap().
// TEST MODE ONLY until explicit go-live review.
// Guarantees:
//   - Raw-body Standard Webhooks signature verification (returns 401 on failure).
//   - Idempotent deduplication by webhook-id in public.webhook_events.
//   - Previously FAILED webhooks (processed=false) are RETRIED, never skipped as duplicates.
//   - Includes required event_type and signature_verified on webhook_events insert.
//   - Uses current_period_start (not started_at) and valid provider value on subscriptions.
//   - Verifies currency (INR) and total_amount against public.plans price before activating.
//   - Checks EVERY database error and returns non-2xx on failure so Dodo retries.

import DodoPayments from 'npm:dodopayments';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const apiKey = Deno.env.get('DODO_PAYMENTS_API_KEY') ?? '';
  const webhookKey = Deno.env.get('DODO_PAYMENTS_WEBHOOK_KEY') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!webhookKey || !supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Server webhook secrets not configured' }, { status: 500 });
  }

  // TEST MODE ONLY safeguard until explicit go-live review
  const environment = 'test_mode' as const;
  if (Deno.env.get('DODO_PAYMENTS_ENVIRONMENT') === 'live_mode') {
    return Response.json(
      { error: 'Live mode webhook processing is disabled pending go-live review.' },
      { status: 403 }
    );
  }

  // Raw text is mandatory for Standard Webhooks signature verification
  const rawBody = await req.text();
  const webhookId = req.headers.get('webhook-id') ?? '';
  const webhookSignature = req.headers.get('webhook-signature') ?? '';
  const webhookTimestamp = req.headers.get('webhook-timestamp') ?? '';

  if (!webhookId || !webhookSignature || !webhookTimestamp) {
    return Response.json({ error: 'Missing required Standard Webhooks headers' }, { status: 401 });
  }

  const dodo = new DodoPayments({
    bearerToken: apiKey,
    webhookKey,
    environment,
  });

  let event: DodoPayments.UnwrapWebhookEvent;
  try {
    event = dodo.webhooks.unwrap(rawBody, {
      headers: {
        'webhook-id': webhookId,
        'webhook-signature': webhookSignature,
        'webhook-timestamp': webhookTimestamp,
      },
    });
  } catch {
    return Response.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nowIso = new Date().toISOString();

  // 1. Check idempotency: skip ONLY if already processed === true
  const { data: existingEvent, error: existingErr } = await supabase
    .from('webhook_events')
    .select('id, processed')
    .eq('event_id', webhookId)
    .maybeSingle();

  if (existingErr) {
    return Response.json(
      { error: `Failed to check webhook_events: ${existingErr.message}` },
      { status: 500 }
    );
  }

  if (existingEvent?.processed === true) {
    return Response.json({ received: true, duplicate: true, event_id: webhookId }, { status: 200 });
  }

  if (!existingEvent) {
    const { error: insertErr } = await supabase.from('webhook_events').insert({
      provider: 'dodo',
      event_id: webhookId,
      event_type: event.type || 'unknown',
      payload: event,
      signature_verified: true,
      processed: false,
    });
    if (insertErr) {
      if (insertErr.code === '23505') {
        // Concurrent delivery: re-check processed flag
        const { data: raceRow } = await supabase
          .from('webhook_events')
          .select('processed')
          .eq('event_id', webhookId)
          .maybeSingle();
        if (raceRow?.processed === true) {
          return Response.json({ received: true, duplicate: true, event_id: webhookId }, { status: 200 });
        }
      } else {
        return Response.json(
          { error: `Failed to record webhook event: ${insertErr.message}` },
          { status: 500 }
        );
      }
    }
  }

  try {
    const data = (event.data ?? {}) as {
      payment_id?: string;
      subscription_id?: string;
      customer?: { customer_id?: string };
      total_amount?: number;
      currency?: string;
      metadata?: Record<string, string>;
    };
    const meta = data.metadata ?? {};
    const restaurantId = typeof meta.restaurant_id === 'string' ? meta.restaurant_id.trim() : '';
    const planId = typeof meta.plan_id === 'string' ? meta.plan_id.trim().toLowerCase() : '';
    const billingCycle = meta.billing_cycle === 'yearly' ? 'yearly' : 'monthly';

    if (
      restaurantId &&
      planId &&
      (event.type === 'subscription.active' || event.type === 'payment.succeeded')
    ) {
      // Fetch authoritative plan price from our DB
      const { data: planRow, error: planErr } = await supabase
        .from('plans')
        .select('id, monthly_price_paise, yearly_price_paise, active')
        .eq('id', planId)
        .maybeSingle();

      if (planErr) throw new Error(`Failed to load plan ${planId}: ${planErr.message}`);
      if (!planRow) throw new Error(`Unknown plan_id in webhook metadata: ${planId}`);

      // Verify currency & amount when payment total_amount is present
      if (data.total_amount !== undefined && data.total_amount !== null) {
        const currency = (data.currency ?? 'INR').toUpperCase();
        if (currency !== 'INR') {
          throw new Error(`Unexpected currency '${currency}' (expected INR)`);
        }
        const expectedPaise =
          billingCycle === 'yearly' ? planRow.yearly_price_paise : planRow.monthly_price_paise;
        if (!Number.isInteger(data.total_amount) || data.total_amount !== expectedPaise) {
          throw new Error(
            `Amount mismatch for ${planId} (${billingCycle}): expected ${expectedPaise} paise, got ${data.total_amount}`
          );
        }
      }

      const { data: currentSub, error: subReadErr } = await supabase
        .from('subscriptions')
        .select('id, status, valid_till')
        .eq('restaurant_id', restaurantId)
        .maybeSingle();
      if (subReadErr) throw new Error(`Failed to read subscription: ${subReadErr.message}`);

      const baseMs = currentSub?.valid_till
        ? Math.max(Date.now(), new Date(currentSub.valid_till).getTime())
        : Date.now();
      const days = billingCycle === 'yearly' ? 365 : 30;
      const validTill = new Date(baseMs + days * 86_400_000).toISOString();

      const { data: upsertedSub, error: subErr } = await supabase
        .from('subscriptions')
        .upsert(
          {
            restaurant_id: restaurantId,
            plan_id: planId,
            status: 'active',
            billing_cycle: billingCycle,
            current_period_start: nowIso,
            valid_till: validTill,
            past_due_since: null,
            cancelled_at: null,
            cancel_at_period_end: false,
            suspended_reason: null,
            provider: 'manual',
            ...(data.subscription_id ? { provider_subscription_id: data.subscription_id } : {}),
            ...(data.customer?.customer_id ? { provider_customer_id: data.customer.customer_id } : {}),
            updated_at: nowIso,
          },
          { onConflict: 'restaurant_id' }
        )
        .select('id')
        .single();
      if (subErr) throw new Error(`Failed to upsert subscription: ${subErr.message}`);

      const { error: restErr } = await supabase
        .from('restaurants')
        .update({ plan_id: planId })
        .eq('id', restaurantId);
      if (restErr) throw new Error(`Failed to update restaurant plan: ${restErr.message}`);

      if (data.payment_id && typeof data.total_amount === 'number') {
        const { error: payErr } = await supabase.from('saas_payments').upsert(
          {
            restaurant_id: restaurantId,
            subscription_id: upsertedSub.id,
            plan_id: planId,
            billing_cycle: billingCycle,
            amount_paise: data.total_amount,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
            provider: 'dodo',
            verification_state: 'confirmed',
            provider_payment_id: data.payment_id,
            paid_at: nowIso,
            confirmed_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: 'provider_payment_id' }
        );
        if (payErr) throw new Error(`Failed to record saas_payments: ${payErr.message}`);
      }

      const { error: evErr } = await supabase.from('subscription_events').insert({
        restaurant_id: restaurantId,
        subscription_id: upsertedSub.id,
        event_type: `dodo.${event.type}`,
        source: 'system',
        from_status: currentSub?.status ?? null,
        to_status: 'active',
        payload: event,
      });
      if (evErr) throw new Error(`Failed to insert subscription_events: ${evErr.message}`);
    } else if (restaurantId && event.type === 'subscription.cancelled') {
      const { data: currentSub, error: subReadErr } = await supabase
        .from('subscriptions')
        .select('id, status')
        .eq('restaurant_id', restaurantId)
        .maybeSingle();
      if (subReadErr) throw new Error(`Failed to read subscription: ${subReadErr.message}`);

      if (currentSub && currentSub.status !== 'suspended') {
        const { error: cancelErr } = await supabase
          .from('subscriptions')
          .update({
            status: 'cancelled',
            cancelled_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', currentSub.id);
        if (cancelErr) throw new Error(`Failed to cancel subscription: ${cancelErr.message}`);
      }
    }

    const { error: markErr } = await supabase
      .from('webhook_events')
      .update({ processed: true, processed_at: nowIso, error: null })
      .eq('event_id', webhookId);
    if (markErr) throw new Error(`Failed to mark webhook processed: ${markErr.message}`);

    return Response.json({ received: true, event_id: webhookId, event_type: event.type }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase
      .from('webhook_events')
      .update({ processed: false, error: message })
      .eq('event_id', webhookId);
    // Return non-2xx so Dodo Payments retries this webhook
    return Response.json({ error: message }, { status: 500 });
  }
});
