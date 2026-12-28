// Dhaba Dost — Platform Admin Action Edge Function (Deno)
// Authenticates caller JWT, verifies active platform_admins membership,
// enforces required `reason`, mutates subscription/plan/grant/payment state,
// and appends an immutable entry to admin_audit_logs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

type AdminAction =
  | 'grant_free'
  | 'extend_trial'
  | 'change_plan'
  | 'cancel'
  | 'reactivate'
  | 'suspend'
  | 'manual_payment'
  | 'update_plan';

const ALLOWED_ACTIONS = new Set<AdminAction>([
  'grant_free',
  'extend_trial',
  'change_plan',
  'cancel',
  'reactivate',
  'suspend',
  'manual_payment',
  'update_plan',
]);

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
  });
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asPositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null;
  return value;
}

function addDaysIso(baseIso: string | null | undefined, days: number): string {
  const now = Date.now();
  const baseMs = baseIso ? Math.max(now, new Date(baseIso).getTime()) : now;
  return new Date(baseMs + days * 86400 * 1000).toISOString();
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server misconfigured: missing required env vars' }, 500);
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return jsonResponse({ error: 'Missing bearer authorization token' }, 401);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verify caller JWT
  const { data: userData, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired auth token' }, 401);
  }

  // Verify active platform admin
  const { data: adminRow, error: adminErr } = await supabase
    .from('platform_admins')
    .select('id, auth_user_id, role, active')
    .eq('auth_user_id', userData.user.id)
    .eq('active', true)
    .maybeSingle();

  if (adminErr || !adminRow) {
    return jsonResponse({ error: 'Forbidden: active platform admin access required' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const action = asNonEmptyString(body.action) as AdminAction | null;
  if (!action || !ALLOWED_ACTIONS.has(action)) {
    return jsonResponse({ error: 'Unsupported or missing action' }, 400);
  }

  const reason = asNonEmptyString(body.reason);
  if (!reason) {
    return jsonResponse({ error: 'A non-empty reason is required for all admin actions' }, 400);
  }

  const nowIso = new Date().toISOString();

  try {
    let targetType = 'subscription';
    let targetId = '';
    let restaurantId: string | null = asNonEmptyString(body.restaurant_id);
    let beforeState: Record<string, unknown> | null = null;
    let afterState: Record<string, unknown> | null = null;

    if (action === 'update_plan') {
      const planId = asNonEmptyString(body.plan_id);
      if (!planId) return jsonResponse({ error: 'plan_id is required' }, 400);

      const { data: existingPlan, error: planFetchErr } = await supabase
        .from('plans')
        .select('*')
        .eq('id', planId)
        .maybeSingle();
      if (planFetchErr || !existingPlan) {
        return jsonResponse({ error: `Plan not found: ${planId}` }, 404);
      }

      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
      if (typeof body.monthly_price_paise === 'number' && Number.isInteger(body.monthly_price_paise) && body.monthly_price_paise >= 0) {
        patch.monthly_price_paise = body.monthly_price_paise;
      }
      if (typeof body.yearly_price_paise === 'number' && Number.isInteger(body.yearly_price_paise) && body.yearly_price_paise >= 0) {
        patch.yearly_price_paise = body.yearly_price_paise;
      }
      if (body.limits && typeof body.limits === 'object') patch.limits = body.limits;
      if (Array.isArray(body.features)) patch.features = body.features;
      if (typeof body.active === 'boolean') patch.active = body.active;

      const { data: updatedPlan, error: updateErr } = await supabase
        .from('plans')
        .update(patch)
        .eq('id', planId)
        .select('*')
        .single();
      if (updateErr) throw updateErr;

      targetType = 'plan';
      targetId = planId;
      restaurantId = null;
      beforeState = existingPlan;
      afterState = updatedPlan;
    } else {
      if (!restaurantId) {
        return jsonResponse({ error: 'restaurant_id is required' }, 400);
      }

      const { data: currentSub } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('restaurant_id', restaurantId)
        .maybeSingle();

      beforeState = currentSub ?? null;

      switch (action) {
        case 'grant_free': {
          const planId = asNonEmptyString(body.plan_id);
          const days = asPositiveInt(body.days);
          if (!planId || !days) {
            return jsonResponse({ error: 'plan_id and positive integer days are required' }, 400);
          }
          const endsAt = addDaysIso(null, days);
          const { data: grant, error: grantErr } = await supabase
            .from('free_grants')
            .insert({
              restaurant_id: restaurantId,
              plan_id: planId,
              starts_at: nowIso,
              ends_at: endsAt,
              reason,
              granted_by: userData.user.id,
            })
            .select('*')
            .single();
          if (grantErr) throw grantErr;

          targetType = 'free_grant';
          targetId = grant.id;
          afterState = grant;
          break;
        }

        case 'extend_trial': {
          const days = asPositiveInt(body.days);
          if (!days) return jsonResponse({ error: 'Positive integer days is required' }, 400);

          const newValidTill = addDaysIso(currentSub?.valid_till, days);
          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .upsert(
              {
                restaurant_id: restaurantId,
                plan_id: currentSub?.plan_id ?? (asNonEmptyString(body.plan_id) ?? 'pro'),
                status: 'trial',
                valid_till: newValidTill,
                provider: currentSub?.provider ?? 'manual',
                updated_at: nowIso,
              },
              { onConflict: 'restaurant_id' },
            )
            .select('*')
            .single();
          if (subErr) throw subErr;

          targetType = 'subscription';
          targetId = sub.id;
          afterState = sub;
          break;
        }

        case 'change_plan': {
          const planId = asNonEmptyString(body.plan_id);
          if (!planId) return jsonResponse({ error: 'plan_id is required' }, 400);

          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .upsert(
              {
                restaurant_id: restaurantId,
                plan_id: planId,
                status: currentSub?.status ?? 'active',
                valid_till: currentSub?.valid_till ?? addDaysIso(null, 30),
                provider: currentSub?.provider ?? 'manual',
                updated_at: nowIso,
              },
              { onConflict: 'restaurant_id' },
            )
            .select('*')
            .single();
          if (subErr) throw subErr;

          targetType = 'subscription';
          targetId = sub.id;
          afterState = sub;
          break;
        }

        case 'cancel': {
          if (!currentSub) return jsonResponse({ error: 'Subscription not found' }, 404);
          const immediate = body.immediate === true;
          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .update({
              status: 'cancelled',
              cancelled_at: nowIso,
              cancel_at_period_end: !immediate,
              valid_till: immediate ? nowIso : currentSub.valid_till,
              updated_at: nowIso,
            })
            .eq('id', currentSub.id)
            .select('*')
            .single();
          if (subErr) throw subErr;

          targetType = 'subscription';
          targetId = sub.id;
          afterState = sub;
          break;
        }

        case 'reactivate': {
          const days = asPositiveInt(body.days) ?? 30;
          const planId = asNonEmptyString(body.plan_id) ?? currentSub?.plan_id ?? 'basic';
          const newValidTill = asNonEmptyString(body.valid_till) ?? addDaysIso(currentSub?.valid_till, days);
          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .upsert(
              {
                restaurant_id: restaurantId,
                plan_id: planId,
                status: 'active',
                past_due_since: null,
                cancelled_at: null,
                cancel_at_period_end: false,
                suspended_reason: null,
                valid_till: newValidTill,
                provider: currentSub?.provider ?? 'manual',
                updated_at: nowIso,
              },
              { onConflict: 'restaurant_id' },
            )
            .select('*')
            .single();
          if (subErr) throw subErr;

          targetType = 'subscription';
          targetId = sub.id;
          afterState = sub;
          break;
        }

        case 'suspend': {
          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .upsert(
              {
                restaurant_id: restaurantId,
                plan_id: currentSub?.plan_id ?? 'free',
                status: 'suspended',
                suspended_reason: reason,
                provider: currentSub?.provider ?? 'manual',
                updated_at: nowIso,
              },
              { onConflict: 'restaurant_id' },
            )
            .select('*')
            .single();
          if (subErr) throw subErr;

          targetType = 'subscription';
          targetId = sub.id;
          afterState = sub;
          break;
        }

        case 'manual_payment': {
          const amountPaise = asPositiveInt(body.amount_paise);
          if (!amountPaise) {
            return jsonResponse({ error: 'Positive integer amount_paise is required' }, 400);
          }
          const planId = asNonEmptyString(body.plan_id) ?? currentSub?.plan_id ?? 'basic';
          const method = asNonEmptyString(body.method) ?? 'manual';
          const extendDays = asPositiveInt(body.extend_days) ?? 30;
          const referenceNote = asNonEmptyString(body.reference_note) ?? reason;

          const newValidTill = addDaysIso(currentSub?.valid_till, extendDays);
          const { data: sub, error: subErr } = await supabase
            .from('subscriptions')
            .upsert(
              {
                restaurant_id: restaurantId,
                plan_id: planId,
                status: 'active',
                past_due_since: null,
                cancelled_at: null,
                cancel_at_period_end: false,
                valid_till: newValidTill,
                provider: currentSub?.provider ?? 'manual',
                updated_at: nowIso,
              },
              { onConflict: 'restaurant_id' },
            )
            .select('*')
            .single();
          if (subErr) throw subErr;

          const { data: payment, error: payErr } = await supabase
            .from('saas_payments')
            .insert({
              restaurant_id: restaurantId,
              subscription_id: sub.id,
              plan_id: planId,
              amount_paise: amountPaise,
              currency: 'INR',
              status: 'captured',
              method,
              reference_note: referenceNote,
              paid_at: nowIso,
              updated_at: nowIso,
            })
            .select('*')
            .single();
          if (payErr) throw payErr;

          targetType = 'saas_payment';
          targetId = payment.id;
          afterState = { payment, subscription: sub };
          break;
        }
      }

      // Append subscription event log
      const fromStatus = typeof beforeState?.status === 'string' ? beforeState.status : null;
      const toStatus =
        typeof (afterState as Record<string, unknown> | null)?.status === 'string'
          ? ((afterState as Record<string, unknown>).status as string)
          : fromStatus;

      await supabase.from('subscription_events').insert({
        restaurant_id: restaurantId,
        subscription_id:
          targetType === 'subscription'
            ? targetId
            : (currentSub?.id ?? null),
        event_type: `admin.${action}`,
        source: 'admin',
        actor_id: userData.user.id,
        from_status: fromStatus,
        to_status: toStatus,
        payload: { reason, action },
      });
    }

    // Append immutable audit log entry
    const { error: auditErr } = await supabase.from('admin_audit_logs').insert({
      admin_user_id: userData.user.id,
      action,
      target_type: targetType,
      target_id: targetId,
      restaurant_id: restaurantId,
      reason,
      before_state: beforeState,
      after_state: afterState,
    });
    if (auditErr) throw auditErr;

    return jsonResponse({
      ok: true,
      action,
      target_type: targetType,
      target_id: targetId,
      restaurant_id: restaurantId,
      after_state: afterState,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
});
