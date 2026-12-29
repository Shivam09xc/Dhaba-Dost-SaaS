-- Dhaba Dost — Admin Read Grants & Atomic Manual UPI Payment Review RPCs
-- Additive & idempotent. Does NOT edit existing migrations (0001–0011).
--
-- Adds:
--   1. Explicit GRANT SELECT to authenticated on admin-read tables (RLS still enforces access).
--   2. Additive SELECT policies allowing active platform_admins to inspect restaurants, users, saas_payments.
--   3. Atomic, idempotent `approve_manual_upi_payment(p_payment_id, p_admin_auth_uid, p_reason)`.
--      Updates saas_payments, subscriptions, restaurants.plan_id, subscription_events, and admin_audit_logs
--      in ONE transaction. Safe to call twice (returns already_processed: true on second call).
--   4. Atomic, idempotent `reject_manual_upi_payment(p_payment_id, p_admin_auth_uid, p_reason)`.
--      Requires non-empty reason, refuses to reject an already-approved payment, logs to admin_audit_logs.
--   5. Both RPCs are granted EXECUTE to service_role ONLY (called by admin-action Edge Function).

-- ============================================================
-- 1. Explicit SELECT grants for authenticated (RLS protects rows)
-- ============================================================

grant usage on schema public to authenticated;

grant select on public.restaurants to authenticated;
grant select on public.users to authenticated;
grant select on public.plans to authenticated;
grant select on public.subscriptions to authenticated;
grant select on public.subscription_events to authenticated;
grant select on public.saas_payments to authenticated;
grant select on public.free_grants to authenticated;
grant select on public.platform_admins to authenticated;
grant select on public.admin_audit_logs to authenticated;
grant select on public.leads to authenticated;
grant select on public.pending_role_invites to authenticated;

-- Additive SELECT policies so active platform admins can read across tenants
drop policy if exists "restaurants_select_platform_admin" on public.restaurants;
create policy "restaurants_select_platform_admin" on public.restaurants
  for select
  to authenticated
  using (public.is_platform_admin());

drop policy if exists "users_select_platform_admin" on public.users;
create policy "users_select_platform_admin" on public.users
  for select
  to authenticated
  using (public.is_platform_admin());

drop policy if exists "saas_payments_select_platform_admin" on public.saas_payments;
create policy "saas_payments_select_platform_admin" on public.saas_payments
  for select
  to authenticated
  using (public.is_platform_admin());

drop policy if exists "platform_admins_select_self_or_admin" on public.platform_admins;
create policy "platform_admins_select_self_or_admin" on public.platform_admins
  for select
  to authenticated
  using (auth_user_id = auth.uid() or public.is_platform_admin());

-- ============================================================
-- 2. Atomic, Idempotent Approve Manual UPI Payment RPC
-- ============================================================

create or replace function public.approve_manual_upi_payment(
  p_payment_id uuid,
  p_admin_auth_uid uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_admin record;
  v_payment record;
  v_sub record;
  v_rest record;
  v_now timestamptz := now();
  v_days integer;
  v_base_ts timestamptz;
  v_new_valid_till timestamptz;
  v_sub_id uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED: A non-empty audit reason (min 3 characters) is required.';
  end if;

  -- Verify active super_admin caller (server-side defense in depth)
  select id, auth_user_id, role, active
  into v_admin
  from public.platform_admins
  where auth_user_id = p_admin_auth_uid
    and active = true
  limit 1;

  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'FORBIDDEN: Only an active super_admin can approve manual UPI payments.';
  end if;

  -- Lock payment row to make concurrent double-clicks safe
  select *
  into v_payment
  from public.saas_payments
  where id = p_payment_id
  for update;

  if v_payment.id is null then
    raise exception 'NOT_FOUND: Payment % not found.', p_payment_id;
  end if;

  -- Idempotency check: safe to click Approve twice
  if v_payment.verification_state = 'approved' and v_payment.status = 'captured' then
    select * into v_sub from public.subscriptions where restaurant_id = v_payment.restaurant_id limit 1;
    return jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'payment_id', v_payment.id,
      'restaurant_id', v_payment.restaurant_id,
      'plan_id', v_payment.plan_id,
      'subscription_id', v_sub.id,
      'valid_till', v_sub.valid_till,
      'verification_state', v_payment.verification_state,
      'status', v_payment.status
    );
  end if;

  if v_payment.verification_state = 'rejected' then
    raise exception 'INVALID_STATE: Cannot approve a payment that has already been rejected.';
  end if;

  if v_payment.plan_id is null or length(trim(v_payment.plan_id)) = 0 then
    raise exception 'INVALID_PAYMENT: Payment has no plan_id attached.';
  end if;

  select * into v_sub
  from public.subscriptions
  where restaurant_id = v_payment.restaurant_id
  for update;

  select id, plan_id into v_rest
  from public.restaurants
  where id = v_payment.restaurant_id
  for update;

  if v_rest.id is null then
    raise exception 'NOT_FOUND: Restaurant % not found.', v_payment.restaurant_id;
  end if;

  v_days := case when coalesce(v_payment.billing_cycle, 'monthly') = 'yearly' then 365 else 30 end;
  v_base_ts := case
    when v_sub.valid_till is not null and v_sub.valid_till > v_now then v_sub.valid_till
    else v_now
  end;
  v_new_valid_till := v_base_ts + make_interval(days => v_days);

  v_before := jsonb_build_object(
    'payment_status', v_payment.status,
    'verification_state', v_payment.verification_state,
    'subscription_status', v_sub.status,
    'subscription_plan_id', v_sub.plan_id,
    'subscription_valid_till', v_sub.valid_till,
    'restaurant_plan_id', v_rest.plan_id
  );

  -- 1. Upsert active subscription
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
    updated_at
  )
  values (
    v_payment.restaurant_id,
    v_payment.plan_id,
    'active',
    coalesce(v_payment.billing_cycle, 'monthly'),
    v_now,
    v_new_valid_till,
    null,
    null,
    false,
    null,
    'manual',
    v_now
  )
  on conflict (restaurant_id) do update set
    plan_id = excluded.plan_id,
    status = 'active',
    billing_cycle = excluded.billing_cycle,
    valid_till = v_new_valid_till,
    past_due_since = null,
    cancelled_at = null,
    cancel_at_period_end = false,
    suspended_reason = null,
    provider = 'manual',
    updated_at = v_now
  returning id into v_sub_id;

  -- 2. Update payment row
  update public.saas_payments
  set
    subscription_id = v_sub_id,
    status = 'captured',
    verification_state = 'approved',
    paid_at = coalesce(paid_at, v_now),
    confirmed_at = v_now,
    approved_at = v_now,
    approved_by = p_admin_auth_uid,
    review_reason = v_reason,
    updated_at = v_now
  where id = v_payment.id;

  -- 3. Update restaurant plan_id (safe inside security definer)
  update public.restaurants
  set
    plan_id = v_payment.plan_id
  where id = v_payment.restaurant_id;

  -- 4. Append subscription_events
  insert into public.subscription_events (
    restaurant_id,
    subscription_id,
    event_type,
    source,
    actor_id,
    from_status,
    to_status,
    payload
  )
  values (
    v_payment.restaurant_id,
    v_sub_id,
    'admin.approve_payment',
    'admin',
    p_admin_auth_uid,
    v_sub.status,
    'active',
    jsonb_build_object(
      'payment_id', v_payment.id,
      'utr', v_payment.utr,
      'plan_id', v_payment.plan_id,
      'billing_cycle', coalesce(v_payment.billing_cycle, 'monthly'),
      'amount_paise', v_payment.amount_paise,
      'valid_till', v_new_valid_till,
      'reason', v_reason
    )
  );

  v_after := jsonb_build_object(
    'payment_status', 'captured',
    'verification_state', 'approved',
    'subscription_status', 'active',
    'subscription_plan_id', v_payment.plan_id,
    'subscription_valid_till', v_new_valid_till,
    'restaurant_plan_id', v_payment.plan_id,
    'utr', v_payment.utr,
    'amount_paise', v_payment.amount_paise
  );

  -- 5. Append immutable admin_audit_logs entry
  insert into public.admin_audit_logs (
    admin_user_id,
    action,
    target_type,
    target_id,
    restaurant_id,
    reason,
    before_state,
    after_state
  )
  values (
    p_admin_auth_uid,
    'approve_payment',
    'saas_payment',
    v_payment.id::text,
    v_payment.restaurant_id,
    v_reason,
    v_before,
    v_after
  );

  return jsonb_build_object(
    'ok', true,
    'already_processed', false,
    'payment_id', v_payment.id,
    'restaurant_id', v_payment.restaurant_id,
    'plan_id', v_payment.plan_id,
    'subscription_id', v_sub_id,
    'valid_till', v_new_valid_till,
    'verification_state', 'approved',
    'status', 'captured'
  );
end;
$$;

-- ============================================================
-- 3. Atomic, Idempotent Reject Manual UPI Payment RPC
-- ============================================================

create or replace function public.reject_manual_upi_payment(
  p_payment_id uuid,
  p_admin_auth_uid uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_admin record;
  v_payment record;
  v_now timestamptz := now();
  v_before jsonb;
  v_after jsonb;
begin
  if length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED: A non-empty audit reason (min 3 characters) is required.';
  end if;

  select id, auth_user_id, role, active
  into v_admin
  from public.platform_admins
  where auth_user_id = p_admin_auth_uid
    and active = true
  limit 1;

  if v_admin.id is null or v_admin.role <> 'super_admin' then
    raise exception 'FORBIDDEN: Only an active super_admin can reject manual UPI payments.';
  end if;

  select *
  into v_payment
  from public.saas_payments
  where id = p_payment_id
  for update;

  if v_payment.id is null then
    raise exception 'NOT_FOUND: Payment % not found.', p_payment_id;
  end if;

  -- Idempotency check
  if v_payment.verification_state = 'rejected' then
    return jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'payment_id', v_payment.id,
      'restaurant_id', v_payment.restaurant_id,
      'verification_state', v_payment.verification_state,
      'status', v_payment.status
    );
  end if;

  if v_payment.verification_state = 'approved' and v_payment.status = 'captured' then
    raise exception 'INVALID_STATE: Cannot reject an already approved payment.';
  end if;

  v_before := jsonb_build_object(
    'payment_status', v_payment.status,
    'verification_state', v_payment.verification_state,
    'review_reason', v_payment.review_reason
  );

  update public.saas_payments
  set
    status = 'failed',
    verification_state = 'rejected',
    review_reason = v_reason,
    updated_at = v_now
  where id = v_payment.id;

  v_after := jsonb_build_object(
    'payment_status', 'failed',
    'verification_state', 'rejected',
    'review_reason', v_reason,
    'utr', v_payment.utr
  );

  insert into public.admin_audit_logs (
    admin_user_id,
    action,
    target_type,
    target_id,
    restaurant_id,
    reason,
    before_state,
    after_state
  )
  values (
    p_admin_auth_uid,
    'reject_payment',
    'saas_payment',
    v_payment.id::text,
    v_payment.restaurant_id,
    v_reason,
    v_before,
    v_after
  );

  return jsonb_build_object(
    'ok', true,
    'already_processed', false,
    'payment_id', v_payment.id,
    'restaurant_id', v_payment.restaurant_id,
    'verification_state', 'rejected',
    'status', 'failed'
  );
end;
$$;

-- Strictly lock RPC execution to service_role (Edge Function) only
revoke execute on function public.approve_manual_upi_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.approve_manual_upi_payment(uuid, uuid, text) to service_role;

revoke execute on function public.reject_manual_upi_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reject_manual_upi_payment(uuid, uuid, text) to service_role;
