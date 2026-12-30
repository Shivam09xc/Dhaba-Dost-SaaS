-- Dhaba Dost — Atomic Dodo Payments Webhook RPC
-- Additive & idempotent. Does NOT edit existing migrations (0001–0014).
--
-- Fixes double-period bug:
--   - ONLY `payment.succeeded` extends `subscriptions.valid_till` (and deduplicates
--     on both `webhook_events.event_id` AND `saas_payments.provider_payment_id`).
--   - `subscription.active` / `subscription.renewed` update status/plan/provider IDs
--     WITHOUT extending `valid_till`.
--   - `subscription.on_hold` moves non-suspended subscription to `past_due`.
--   - `subscription.cancelled` / `subscription.expired` move non-suspended subscription to `cancelled`.
--   - All checks & writes happen in ONE atomic transaction; EXECUTE granted to service_role ONLY.

create or replace function public.process_dodo_webhook_event(
  p_event_id text,
  p_event_type text,
  p_restaurant_id uuid,
  p_plan_id text,
  p_billing_cycle text default 'monthly',
  p_payment_id text default null,
  p_subscription_id text default null,
  p_customer_id text default null,
  p_total_amount_paise bigint default null,
  p_currency text default 'INR',
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id text := trim(coalesce(p_event_id, ''));
  v_event_type text := trim(coalesce(p_event_type, ''));
  v_plan_id text := lower(trim(coalesce(p_plan_id, '')));
  v_cycle text := case when lower(trim(coalesce(p_billing_cycle, 'monthly'))) = 'yearly' then 'yearly' else 'monthly' end;
  v_currency text := upper(trim(coalesce(p_currency, 'INR')));
  v_now timestamptz := now();
  v_existing_ev record;
  v_plan record;
  v_sub record;
  v_sub_id uuid;
  v_expected_paise bigint;
  v_base_ts timestamptz;
  v_new_valid_till timestamptz;
  v_days integer;
  v_from_status text;
  v_to_status text;
  v_existing_pay_id uuid;
  v_extended boolean := false;
begin
  if length(v_event_id) = 0 then
    raise exception 'EVENT_ID_REQUIRED: webhook event_id is required.';
  end if;

  -- Claim webhook event row & lock for concurrent retry safety
  insert into public.webhook_events (
    provider,
    event_id,
    event_type,
    payload,
    signature_verified,
    processed
  )
  values (
    'dodo',
    v_event_id,
    coalesce(nullif(v_event_type, ''), 'unknown'),
    coalesce(p_payload, '{}'::jsonb),
    true,
    false
  )
  on conflict (event_id) do nothing;

  select id, processed
  into v_existing_ev
  from public.webhook_events
  where event_id = v_event_id
  for update;

  if v_existing_ev.processed = true then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'event_id', v_event_id,
      'event_type', v_event_type,
      'extended', false
    );
  end if;

  if p_restaurant_id is not null then
    select * into v_sub
    from public.subscriptions
    where restaurant_id = p_restaurant_id
    for update;

    v_from_status := v_sub.status;
    v_sub_id := v_sub.id;
  end if;

  -- ── 1. payment.succeeded: ONLY event allowed to extend valid_till ───────────
  if v_event_type = 'payment.succeeded' and p_restaurant_id is not null and length(v_plan_id) > 0 then
    select id, monthly_price_paise, yearly_price_paise, active
    into v_plan
    from public.plans
    where id = v_plan_id
    limit 1;

    if v_plan.id is null then
      raise exception 'INVALID_PLAN: Unknown plan_id %', v_plan_id;
    end if;

    if p_total_amount_paise is not null then
      if v_currency <> 'INR' then
        raise exception 'INVALID_CURRENCY: Expected INR, got %', v_currency;
      end if;
      v_expected_paise := case when v_cycle = 'yearly' then v_plan.yearly_price_paise else v_plan.monthly_price_paise end;
      if p_total_amount_paise <> v_expected_paise then
        raise exception 'AMOUNT_MISMATCH: Expected % paise for % (%), got %', v_expected_paise, v_plan_id, v_cycle, p_total_amount_paise;
      end if;
    end if;

    -- Payment-level idempotency: never extend twice for the same provider_payment_id
    if p_payment_id is not null and length(trim(p_payment_id)) > 0 then
      select id into v_existing_pay_id
      from public.saas_payments
      where provider_payment_id = trim(p_payment_id)
      limit 1;
    end if;

    if v_existing_pay_id is null then
      v_days := case when v_cycle = 'yearly' then 365 else 30 end;
      v_base_ts := case
        when v_sub.valid_till is not null and v_sub.valid_till > v_now then v_sub.valid_till
        else v_now
      end;
      v_new_valid_till := v_base_ts + make_interval(days => v_days);
      v_extended := true;
      v_to_status := 'active';

      insert into public.subscriptions (
        restaurant_id,
        plan_id,
        status,
        billing_cycle,
        current_period_start,
        valid_till,
        past_due_since,
        cancelled_at,
        cancel_at_period_end,
        suspended_reason,
        provider,
        provider_subscription_id,
        provider_customer_id,
        updated_at
      )
      values (
        p_restaurant_id,
        v_plan_id,
        'active',
        v_cycle,
        v_now,
        v_new_valid_till,
        null,
        null,
        false,
        null,
        'manual',
        nullif(trim(coalesce(p_subscription_id, '')), ''),
        nullif(trim(coalesce(p_customer_id, '')), ''),
        v_now
      )
      on conflict (restaurant_id) do update set
        plan_id = excluded.plan_id,
        status = 'active',
        billing_cycle = excluded.billing_cycle,
        current_period_start = v_now,
        valid_till = v_new_valid_till,
        past_due_since = null,
        cancelled_at = null,
        cancel_at_period_end = false,
        suspended_reason = null,
        provider = 'manual',
        provider_subscription_id = coalesce(excluded.provider_subscription_id, subscriptions.provider_subscription_id),
        provider_customer_id = coalesce(excluded.provider_customer_id, subscriptions.provider_customer_id),
        updated_at = v_now
      returning id into v_sub_id;

      update public.restaurants
      set plan_id = v_plan_id
      where id = p_restaurant_id;

      if p_payment_id is not null and length(trim(p_payment_id)) > 0 and p_total_amount_paise is not null then
        insert into public.saas_payments (
          restaurant_id,
          subscription_id,
          plan_id,
          billing_cycle,
          amount_paise,
          currency,
          status,
          method,
          provider,
          verification_state,
          provider_payment_id,
          paid_at,
          confirmed_at,
          updated_at
        )
        values (
          p_restaurant_id,
          v_sub_id,
          v_plan_id,
          v_cycle,
          p_total_amount_paise,
          v_currency,
          'captured',
          'upi',
          'dodo',
          'confirmed',
          trim(p_payment_id),
          v_now,
          v_now,
          v_now
        )
        on conflict (provider_payment_id) do nothing;
      end if;
    end if;

  -- ── 2. subscription.active / subscription.renewed: NEVER extend valid_till ──
  elsif v_event_type in ('subscription.active', 'subscription.renewed') and p_restaurant_id is not null then
    if v_sub.id is not null and v_sub.status <> 'suspended' then
      v_to_status := 'active';
      update public.subscriptions
      set
        status = 'active',
        plan_id = coalesce(nullif(v_plan_id, ''), plan_id),
        billing_cycle = v_cycle,
        past_due_since = null,
        cancelled_at = null,
        cancel_at_period_end = false,
        provider_subscription_id = coalesce(nullif(trim(coalesce(p_subscription_id, '')), ''), provider_subscription_id),
        provider_customer_id = coalesce(nullif(trim(coalesce(p_customer_id, '')), ''), provider_customer_id),
        updated_at = v_now
      where id = v_sub.id;

      if length(v_plan_id) > 0 then
        update public.restaurants set plan_id = v_plan_id where id = p_restaurant_id;
      end if;
    end if;

  -- ── 3. subscription.on_hold: move to past_due (preserve suspended) ──────────
  elsif v_event_type = 'subscription.on_hold' and p_restaurant_id is not null then
    if v_sub.id is not null and v_sub.status <> 'suspended' then
      v_to_status := 'past_due';
      update public.subscriptions
      set
        status = 'past_due',
        past_due_since = coalesce(past_due_since, v_now),
        updated_at = v_now
      where id = v_sub.id;
    end if;

  -- ── 4. subscription.cancelled / subscription.expired ────────────────────────
  elsif v_event_type in ('subscription.cancelled', 'subscription.expired') and p_restaurant_id is not null then
    if v_sub.id is not null and v_sub.status <> 'suspended' then
      v_to_status := 'cancelled';
      update public.subscriptions
      set
        status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, v_now),
        updated_at = v_now
      where id = v_sub.id;
    end if;
  end if;

  if p_restaurant_id is not null and v_to_status is not null then
    insert into public.subscription_events (
      restaurant_id,
      subscription_id,
      event_type,
      source,
      from_status,
      to_status,
      payload
    )
    values (
      p_restaurant_id,
      v_sub_id,
      'dodo.' || v_event_type,
      'system',
      v_from_status,
      v_to_status,
      coalesce(p_payload, '{}'::jsonb)
    );
  end if;

  update public.webhook_events
  set processed = true, processed_at = v_now, error = null
  where event_id = v_event_id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'extended', v_extended,
    'to_status', v_to_status,
    'valid_till', v_new_valid_till
  );
end;
$$;

revoke execute on function public.process_dodo_webhook_event(text, text, uuid, text, text, text, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.process_dodo_webhook_event(text, text, uuid, text, text, text, text, text, bigint, text, jsonb) to service_role;
