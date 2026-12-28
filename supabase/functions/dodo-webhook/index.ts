// Supabase Edge Function: dodo-webhook
// Verifies Dodo Payments webhooks on the RAW body using client.webhooks.unwrap().
// Deduplicates via webhook-id in public.webhook_events before granting access.

import DodoPayments from 'npm:dodopayments';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const apiKey = Deno.env.get('DODO_PAYMENTS_API_KEY') ?? '';
  const webhookKey = Deno.env.get('DODO_PAYMENTS_WEBHOOK_KEY') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const envRaw = Deno.env.get('DODO_PAYMENTS_ENVIRONMENT');
  const environment = envRaw === 'live_mode' ? 'live_mode' : 'test_mode';

  if (!webhookKey || !supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Server webhook secrets not configured' }, { status: 500 });
  }

  // Raw bytes/text are mandatory for Standard Webhooks signature verification
  const rawBody = await req.text();
  const webhookId = req.headers.get('webhook-id') ?? '';
  const webhookSignature = req.headers.get('webhook-signature') ?? '';
  const webhookTimestamp = req.headers.get('webhook-timestamp') ?? '';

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

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Idempotent deduplication by webhook-id
  if (webhookId) {
    const { data: existing } = await supabase
      .from('webhook_events')
      .select('id')
      .eq('event_id', webhookId)
      .maybeSingle();

    if (existing) {
      return Response.json({ received: true, duplicate: true }, { status: 200 });
    }

    await supabase.from('webhook_events').insert({
      event_id: webhookId,
      provider: 'dodo',
      payload: event,
      processed: false,
    });
  }

  const meta = (event.data as { metadata?: Record<string, string> })?.metadata ?? {};
  const restaurantId = meta.restaurant_id;
  const planId = meta.plan_id;

  if (
    restaurantId &&
    planId &&
    (event.type === 'subscription.active' || event.type === 'payment.succeeded')
  ) {
    const validTill = new Date(
      Date.now() + (meta.billing_cycle === 'yearly' ? 365 : 30) * 24 * 60 * 60 * 1000
    ).toISOString();

    await supabase.from('subscriptions').upsert(
      {
        restaurant_id: restaurantId,
        plan_id: planId,
        status: 'active',
        started_at: new Date().toISOString(),
        valid_till: validTill,
        cancel_at_period_end: false,
      },
      { onConflict: 'restaurant_id' }
    );

    await supabase.from('restaurants').update({ plan_id: planId }).eq('id', restaurantId);
  }

  if (webhookId) {
    await supabase
      .from('webhook_events')
      .update({ processed: true, processed_at: new Date().toISOString() })
      .eq('event_id', webhookId);
  }

  return Response.json({ received: true }, { status: 200 });
});
