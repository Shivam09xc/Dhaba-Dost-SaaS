// Supabase Edge Function: dodo-create-checkout
// Creates a Dodo Payments Checkout Session on the server using environment secrets.
// Never exposes DODO_PAYMENTS_API_KEY to the frontend; client receives only checkout_url.

import DodoPayments from 'npm:dodopayments';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PRODUCT_ENV_MAP: Record<string, string> = {
  'basic:monthly': 'DODO_PRODUCT_BASIC_MONTHLY',
  'basic:yearly': 'DODO_PRODUCT_BASIC_YEARLY',
  'pro:monthly': 'DODO_PRODUCT_PRO_MONTHLY',
  'pro:yearly': 'DODO_PRODUCT_PRO_YEARLY',
  'hotel:monthly': 'DODO_PRODUCT_HOTEL_MONTHLY',
  'hotel:yearly': 'DODO_PRODUCT_HOTEL_YEARLY',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get('DODO_PAYMENTS_API_KEY');
    if (!apiKey) {
      return Response.json(
        { error: 'DODO_PAYMENTS_API_KEY is not configured on the server.' },
        { status: 500, headers: corsHeaders }
      );
    }

    const envRaw = Deno.env.get('DODO_PAYMENTS_ENVIRONMENT');
    // Default safely to test_mode so a missing variable never charges live.
    const environment = envRaw === 'live_mode' ? 'live_mode' : 'test_mode';

    const body = await req.json();
    const planId = String(body.plan_id ?? '').toLowerCase();
    const billingCycle = body.billing_cycle === 'yearly' ? 'yearly' : 'monthly';
    const restaurantId = String(body.restaurant_id ?? '').trim();
    const customerEmail = String(body.customer_email ?? '').trim();
    const customerName = String(body.customer_name ?? 'Dhaba Owner').trim();
    const returnUrl = String(body.return_url ?? '').trim();

    const envName = PRODUCT_ENV_MAP[`${planId}:${billingCycle}`];
    if (!envName) {
      return Response.json(
        { error: `Invalid plan or billing cycle: ${planId}:${billingCycle}` },
        { status: 400, headers: corsHeaders }
      );
    }

    const productId = Deno.env.get(envName);
    if (!productId) {
      return Response.json(
        { error: `Server missing product mapping (${envName})` },
        { status: 500, headers: corsHeaders }
      );
    }

    if (!customerEmail || !restaurantId) {
      return Response.json(
        { error: 'restaurant_id and customer_email are required.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const client = new DodoPayments({
      bearerToken: apiKey,
      environment,
    });

    const session = await client.checkoutSessions.create({
      product_cart: [{ product_id: productId, quantity: 1 }],
      customer: { email: customerEmail, name: customerName },
      metadata: {
        restaurant_id: restaurantId,
        plan_id: planId,
        billing_cycle: billingCycle,
      },
      return_url: returnUrl || undefined,
    });

    return Response.json(
      {
        checkout_url: session.checkout_url,
        session_id: session.session_id,
        environment,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Checkout creation failed' },
      { status: 500, headers: corsHeaders }
    );
  }
});
