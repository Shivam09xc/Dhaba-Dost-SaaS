// Dhaba Dost — Razorpay Webhook Edge Function (Deno)
// Verifies x-razorpay-signature using HMAC-SHA256 with RAZORPAY_WEBHOOK_SECRET,
// deduplicates via webhook_events.event_id, updates saas_payments & subscriptions,
// and appends lifecycle entries to subscription_events.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const encoder = new TextEncoder();

function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toIsoFromUnix(seconds: unknown): string | null {
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) {
    return new Date(seconds * 1000).toISOString();
  }
  return null;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server misconfigured: missing required env vars' }, 500);
  }

  const rawBody = await req.text();
  const signature = req.headers.get('x-razorpay-signature') ?? '';
  if (!signature) {
    return jsonResponse({ error: 'Missing x-razorpay-signature header' }, 401);
  }

  const expectedSignature = await computeHmacSha256Hex(webhookSecret, rawBody);
  if (!timingSafeEqualHex(signature, expectedSignature)) {
    return jsonResponse({ error: 'Invalid webhook signature' }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const eventType = typeof payload.event === 'string' ? payload.event : 'unknown';
  const eventId =
    req.headers.get('x-razorpay-event-id') ??
    (typeof payload.id === 'string' ? payload.id : `${eventType}:${expectedSignature.slice(0, 24)}`);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Deduplicate using webhook_events.event_id unique constraint
  const { data: existingEvent } = await supabase
    .from('webhook_events')
    .select('id, processed')
    .eq('event_id', eventId)
    .maybeSingle();

  if (existingEvent?.processed) {
    return jsonResponse({ ok: true, duplicate: true, event_id: eventId }, 200);
  }

  if (!existingEvent) {
    const { error: insertErr } = await supabase.from('webhook_events').insert({
      provider: 'razorpay',
      event_id: eventId,
      event_type: eventType,
      payload,
      signature_verified: true,
      processed: false,
    });
    if (insertErr) {
      // Concurrent duplicate delivery
      if (insertErr.code === '23505') {
        return jsonResponse({ ok: true, duplicate: true, event_id: eventId }, 200);
      }
      return jsonResponse({ error: `Failed to record webhook event: ${insertErr.message}` }, 500);
    }
  }

  try {
    const entities = (payload.payload ?? {}) as Record<string, { entity?: Record<string, unknown> }>;
    const subEntity = entities.subscription?.entity;
    const payEntity = entities.payment?.entity;

    const providerSubscriptionId =
      typeof subEntity?.id === 'string'
        ? subEntity.id
        : typeof payEntity?.subscription_id === 'string'
          ? payEntity.subscription_id
          : null;

    const notes = {
      ...((subEntity?.notes as Record<string, unknown> | undefined) ?? {}),
      ...((payEntity?.notes as Record<string, unknown> | undefined) ?? {}),
    };

    let restaurantId = typeof notes.restaurant_id === 'string' ? notes.restaurant_id : null;
    let subscription: {
      id: string;
      restaurant_id: string;
      plan_id: string;
      status: string;
      valid_till: string | null;
    } | null = null;

    if (providerSubscriptionId) {
      const { data } = await supabase
        .from('subscriptions')
        .select('id, restaurant_id, plan_id, status, valid_till')
        .eq('provider_subscription_id', providerSubscriptionId)
        .maybeSingle();
      subscription = data;
      if (data && !restaurantId) restaurantId = data.restaurant_id;
    }

    if (!subscription && restaurantId) {
      const { data } = await supabase
        .from('subscriptions')
        .select('id, restaurant_id, plan_id, status, valid_till')
        .eq('restaurant_id', restaurantId)
        .maybeSingle();
      subscription = data;
    }

    const nowIso = new Date().toISOString();

    // Record/update payment entity when present
    if (payEntity && restaurantId && typeof payEntity.id === 'string') {
      const rawAmount = typeof payEntity.amount === 'number' ? Math.round(payEntity.amount) : 0;
      const paymentStatus =
        eventType === 'payment.failed'
          ? 'failed'
          : eventType === 'refund.processed'
            ? 'refunded'
            : 'captured';

      await supabase.from('saas_payments').upsert(
        {
          restaurant_id: restaurantId,
          subscription_id: subscription?.id ?? null,
          plan_id: subscription?.plan_id ?? (typeof notes.plan_id === 'string' ? notes.plan_id : null),
          amount_paise: Math.max(0, rawAmount),
          currency: typeof payEntity.currency === 'string' ? payEntity.currency : 'INR',
          status: paymentStatus,
          method: 'razorpay',
          provider_payment_id: payEntity.id,
          provider_order_id: typeof payEntity.order_id === 'string' ? payEntity.order_id : null,
          provider_invoice_id: typeof payEntity.invoice_id === 'string' ? payEntity.invoice_id : null,
          paid_at: paymentStatus === 'captured' ? (toIsoFromUnix(payEntity.created_at) ?? nowIso) : null,
          updated_at: nowIso,
        },
        { onConflict: 'provider_payment_id' },
      );
    }

    // Apply subscription status transitions
    if (subscription && restaurantId) {
      const fromStatus = subscription.status;
      let toStatus = subscription.status;
      const updates: Record<string, unknown> = { updated_at: nowIso };

      switch (eventType) {
        case 'subscription.activated':
        case 'subscription.charged':
        case 'payment.captured': {
          const periodEnd = toIsoFromUnix(subEntity?.current_end);
          toStatus = 'active';
          updates.status = 'active';
          updates.past_due_since = null;
          updates.cancel_at_period_end = false;
          if (periodEnd) {
            updates.valid_till = periodEnd;
          } else if (eventType === 'payment.captured' && !subscription.valid_till) {
            updates.valid_till = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
          }
          break;
        }
        case 'subscription.pending':
        case 'subscription.halted':
        case 'payment.failed': {
          // Only move active/trial -> past_due (do not override suspended)
          if (fromStatus !== 'suspended') {
            toStatus = 'past_due';
            updates.status = 'past_due';
            updates.past_due_since = nowIso;
          }
          break;
        }
        case 'subscription.cancelled': {
          if (fromStatus !== 'suspended') {
            toStatus = 'cancelled';
            updates.status = 'cancelled';
            updates.cancelled_at = nowIso;
            const periodEnd = toIsoFromUnix(subEntity?.current_end);
            if (periodEnd) updates.valid_till = periodEnd;
          }
          break;
        }
        default:
          break;
      }

      if (Object.keys(updates).length > 1) {
        const { error: subErr } = await supabase
          .from('subscriptions')
          .update(updates)
          .eq('id', subscription.id);
        if (subErr) throw subErr;
      }

      await supabase.from('subscription_events').insert({
        restaurant_id: restaurantId,
        subscription_id: subscription.id,
        event_type: eventType,
        source: 'razorpay_webhook',
        from_status: fromStatus,
        to_status: toStatus,
        payload,
      });
    }

    await supabase
      .from('webhook_events')
      .update({ processed: true, processed_at: nowIso, error: null })
      .eq('event_id', eventId);

    return jsonResponse({ ok: true, event_id: eventId, event_type: eventType }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase
      .from('webhook_events')
      .update({ processed: false, error: message })
      .eq('event_id', eventId);
    return jsonResponse({ error: message }, 500);
  }
});
