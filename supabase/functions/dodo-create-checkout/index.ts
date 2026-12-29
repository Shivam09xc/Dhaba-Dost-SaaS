// Supabase Edge Function: dodo-create-checkout
// Creates a Dodo Payments Checkout Session on the server (TEST MODE ONLY until go-live).
// Security:
//   - Verifies caller Supabase JWT via Authorization: Bearer <token>.
//   - Verifies caller is an ACTIVE OWNER of the requested restaurant_id.
//   - Never exposes DODO_PAYMENTS_API_KEY to the client; returns only checkout_url.
//   - Uses client.checkoutSessions.create() (not deprecated payments/subscriptions create).

import DodoPayments from 'npm:dodopayments';
import { createClient } from 'npm:@supabase/supabase-js@2';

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
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!apiKey || !supabaseUrl || !serviceRoleKey) {
      return Response.json(
        { error: 'Server misconfigured: missing required Dodo or Supabase secrets.' },
        { status: 500, headers: corsHeaders }
      );
    }

    // TEST MODE ONLY safeguard until explicit go-live review
    const environment = 'test_mode' as const;
    if (Deno.env.get('DODO_PAYMENTS_ENVIRONMENT') === 'live_mode') {
      return Response.json(
        { error: 'Live mode is disabled pending go-live review. Use test_mode.' },
        { status: 403, headers: corsHeaders }
      );
    }

    // 1. Authenticate caller JWT
    const authHeader = req.headers.get('authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return Response.json(
        { error: 'Missing bearer authorization token.' },
        { status: 401, headers: corsHeaders }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !userData?.user) {
      return Response.json(
        { error: 'Invalid or expired authorization token.' },
        { status: 401, headers: corsHeaders }
      );
    }

    // 2. Validate request body
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return Response.json(
        { error: 'Invalid JSON request body.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const planId = String(body.plan_id ?? '').trim().toLowerCase();
    const billingCycle = body.billing_cycle === 'yearly' ? 'yearly' : 'monthly';
    const restaurantId = String(body.restaurant_id ?? '').trim();
    const customerEmail = String(body.customer_email ?? userData.user.email ?? '').trim();
    const customerName = String(body.customer_name ?? 'Dhaba Owner').trim();
    const returnUrl = String(body.return_url ?? '').trim();

    if (!restaurantId) {
      return Response.json(
        { error: 'restaurant_id is required.' },
        { status: 400, headers: corsHeaders }
      );
    }
    if (!customerEmail) {
      return Response.json(
        { error: 'customer_email is required.' },
        { status: 400, headers: corsHeaders }
      );
    }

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

    // 3. Verify caller owns the requested restaurant
    const { data: ownerRow, error: ownerErr } = await supabase
      .from('users')
      .select('id, restaurant_id, role, active')
      .eq('auth_user_id', userData.user.id)
      .eq('restaurant_id', restaurantId)
      .eq('role', 'owner')
      .eq('active', true)
      .maybeSingle();

    if (ownerErr) {
      return Response.json(
        { error: `Ownership check failed: ${ownerErr.message}` },
        { status: 500, headers: corsHeaders }
      );
    }
    if (!ownerRow) {
      return Response.json(
        { error: 'Forbidden: only the active owner of this restaurant can start checkout.' },
        { status: 403, headers: corsHeaders }
      );
    }

    // 4. Verify plan exists & is active in our DB
    const { data: planRow, error: planErr } = await supabase
      .from('plans')
      .select('id, active')
      .eq('id', planId)
      .eq('active', true)
      .maybeSingle();

    if (planErr) {
      return Response.json(
        { error: `Failed to verify plan: ${planErr.message}` },
        { status: 500, headers: corsHeaders }
      );
    }
    if (!planRow) {
      return Response.json(
        { error: `Plan not found or inactive: ${planId}` },
        { status: 404, headers: corsHeaders }
      );
    }

    // 5. Create Dodo Checkout Session in test_mode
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
        created_by_auth_uid: userData.user.id,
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
