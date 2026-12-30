// Supabase Edge Function: dodo-webhook
// Verifies Dodo Payments webhooks on the RAW body using client.webhooks.unwrap().
// Delegates all DB mutations to the atomic Postgres RPC `process_dodo_webhook_event`
// so:
//   - ONLY `payment.succeeded` extends `subscriptions.valid_till` (no double-period bug).
//   - `subscription.active`, `subscription.renewed`, `subscription.on_hold`,
//     `subscription.cancelled`, and `subscription.expired` are handled atomically.
//   - Failed webhooks stay `processed = false` and return non-2xx so Dodo retries.
// TEST MODE ONLY until explicit go-live review.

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

  const data = (event.data ?? {}) as {
    payment_id?: string;
    subscription_id?: string;
    customer?: { customer_id?: string };
    total_amount?: number;
    currency?: string;
    metadata?: Record<string, string>;
  };
  const meta = data.metadata ?? {};
  const restaurantId =
    typeof meta.restaurant_id === 'string' && meta.restaurant_id.trim()
      ? meta.restaurant_id.trim()
      : null;
  const planId =
    typeof meta.plan_id === 'string' && meta.plan_id.trim()
      ? meta.plan_id.trim().toLowerCase()
      : null;
  const billingCycle = meta.billing_cycle === 'yearly' ? 'yearly' : 'monthly';

  const { data: rpcResult, error: rpcErr } = await supabase.rpc(
    'process_dodo_webhook_event',
    {
      p_event_id: webhookId,
      p_event_type: event.type || 'unknown',
      p_restaurant_id: restaurantId,
      p_plan_id: planId,
      p_billing_cycle: billingCycle,
      p_payment_id: data.payment_id ?? null,
      p_subscription_id: data.subscription_id ?? null,
      p_customer_id: data.customer?.customer_id ?? null,
      p_total_amount_paise:
        typeof data.total_amount === 'number' ? Math.round(data.total_amount) : null,
      p_currency: typeof data.currency === 'string' ? data.currency : 'INR',
      p_payload: event,
    }
  );

  if (rpcErr) {
    // Non-2xx response ensures Dodo retries the webhook delivery
    return Response.json({ error: rpcErr.message }, { status: 500 });
  }

  return Response.json({ received: true, result: rpcResult }, { status: 200 });
});
