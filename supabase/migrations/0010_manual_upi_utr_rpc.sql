-- Dhaba Dost — Reconcile saas_payments (0002 + 0003 + 0004) & Manual UPI UTR RPC
-- Additive & idempotent. Does NOT edit existing migrations (0001–0009).
--
-- Fixes conflicts between 0002, 0003 and 0004 on a fresh DB:
--   - Ensures provider default is 'manual_upi_qr'
--   - Ensures verification_state default is 'verification_pending'
--   - Normalizes verification_state check constraint
--   - Adds billing_cycle column ('monthly' | 'yearly')
--   - Adds case-insensitive unique UTR index on upper(trim(utr))
--   - Adds owner-only SELECT RLS (no direct client INSERT/UPDATE/DELETE)
--   - Adds security definer RPC `submit_manual_upi_payment` taking authoritative price from public.plans

-- ============================================================
-- 1. Reconcile public.saas_payments schema cleanly
-- ============================================================

alter table public.saas_payments
  add column if not exists provider text not null default 'manual_upi_qr',
  add column if not exists verification_state text not null default 'verification_pending',
  add column if not exists utr text,
  add column if not exists currency text not null default 'INR',
  add column if not exists billing_cycle text not null default 'monthly',
  add column if not exists review_reason text,
  add column if not exists delivery_id text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid,
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by uuid,
  add column if not exists revoke_reason text;

-- Force consistent defaults even when 0003 ran before 0004
alter table public.saas_payments
  alter column provider set default 'manual_upi_qr',
  alter column verification_state set default 'verification_pending';

-- Normalize check constraints safely
alter table public.saas_payments
  drop constraint if exists saas_payments_verification_state_check;

alter table public.saas_payments
  add constraint saas_payments_verification_state_check
  check (verification_state in (
    'pending',
    'verification_pending',
    'provisional',
    'confirmed',
    'approved',
    'manual_review',
    'rejected',
    'revoked'
  ));

alter table public.saas_payments
  drop constraint if exists saas_payments_billing_cycle_check;

alter table public.saas_payments
  add constraint saas_payments_billing_cycle_check
  check (billing_cycle in ('monthly', 'yearly'));

-- Case-insensitive unique UTR index (prevents 'abc123456789' and 'ABC123456789' both saving)
create unique index if not exists idx_saas_payments_utr_upper_unique
  on public.saas_payments (upper(trim(utr)))
  where utr is not null and length(trim(utr)) > 0;

-- ============================================================
-- 2. Strict RLS: Owner can only SELECT own rows (writes via RPC only)
-- ============================================================

grant usage on schema public to authenticated;
revoke insert, update, delete on public.saas_payments from authenticated, anon;
grant select on public.saas_payments to authenticated;

alter table public.saas_payments enable row level security;

drop policy if exists "saas_payments_select_owner" on public.saas_payments;
create policy "saas_payments_select_owner" on public.saas_payments
  for select
  to authenticated
  using (
    restaurant_id = public.current_restaurant_id()
    and public.current_dhaba_role() = 'owner'
  );

-- ============================================================
-- 3. Server-Side Manual UPI UTR Submission RPC
--    - Requires signed-in active OWNER with a restaurant
--    - Price ALWAYS fetched from public.plans (never trusts client amount)
--    - Saves status='created', verification_state='verification_pending'
--    - NEVER activates or modifies restaurants.plan_id / subscriptions
-- ============================================================

create or replace function public.submit_manual_upi_payment(
  p_plan_id text,
  p_billing_cycle text,
  p_utr text,
  p_reference_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_restaurant_id uuid;
  v_role text;
  v_cycle text := lower(trim(coalesce(p_billing_cycle, 'monthly')));
  v_utr text := upper(regexp_replace(trim(coalesce(p_utr, '')), '\s+', '', 'g'));
  v_plan record;
  v_amount_paise bigint;
  v_payment_id uuid;
  v_created_at timestamptz;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: Please sign in as a restaurant owner before submitting payment.';
  end if;

  select u.restaurant_id, u.role
  into v_restaurant_id, v_role
  from public.users u
  where u.auth_user_id = v_uid
    and u.active = true
  limit 1;

  if v_restaurant_id is null then
    raise exception 'RESTAURANT_REQUIRED: Complete restaurant setup before submitting payment.';
  end if;

  if v_role <> 'owner' then
    raise exception 'OWNER_REQUIRED: Only the restaurant owner can submit subscription payments.';
  end if;

  if v_cycle not in ('monthly', 'yearly') then
    raise exception 'INVALID_CYCLE: Billing cycle must be monthly or yearly.';
  end if;

  if v_utr !~ '^[A-Z0-9]{8,22}$' then
    raise exception 'INVALID_UTR: Enter a valid alphanumeric UTR / reference number (8-22 characters).';
  end if;

  -- Fetch authoritative plan price on the server (never accept client amount)
  select p.id, p.name, p.monthly_price_paise, p.yearly_price_paise, p.active
  into v_plan
  from public.plans p
  where p.id = lower(trim(coalesce(p_plan_id, '')))
    and p.active = true
  limit 1;

  if v_plan.id is null then
    raise exception 'INVALID_PLAN: Selected plan does not exist or is inactive.';
  end if;

  v_amount_paise := case
    when v_cycle = 'yearly' then v_plan.yearly_price_paise
    else v_plan.monthly_price_paise
  end;

  if v_amount_paise is null or v_amount_paise <= 0 then
    raise exception 'FREE_PLAN: Free plan does not require a UPI payment submission.';
  end if;

  -- Insert strictly as unverified pending submission; NEVER activate the plan here
  begin
    insert into public.saas_payments (
      restaurant_id,
      plan_id,
      billing_cycle,
      amount_paise,
      currency,
      status,
      method,
      provider,
      verification_state,
      utr,
      reference_note
    )
    values (
      v_restaurant_id,
      v_plan.id,
      v_cycle,
      v_amount_paise,
      'INR',
      'created',
      'upi',
      'manual_upi_qr',
      'verification_pending',
      v_utr,
      left(trim(coalesce(p_reference_note, '')), 120)
    )
    returning id, created_at into v_payment_id, v_created_at;
  exception when unique_violation then
    raise exception 'DUPLICATE_UTR: This UTR number has already been submitted.';
  end;

  insert into public.audit_logs (
    restaurant_id,
    user_id,
    action,
    record_type,
    record_id,
    detail
  )
  values (
    v_restaurant_id,
    (select id from public.users where auth_user_id = v_uid and restaurant_id = v_restaurant_id limit 1),
    'submit_upi_payment',
    'saas_payment',
    v_payment_id,
    format('Submitted %s (%s) UTR %s for %s paise (verification_pending)', v_plan.id, v_cycle, v_utr, v_amount_paise)
  );

  return jsonb_build_object(
    'id', v_payment_id,
    'restaurant_id', v_restaurant_id,
    'plan_id', v_plan.id,
    'plan_name', v_plan.name,
    'billing_cycle', v_cycle,
    'amount_paise', v_amount_paise,
    'currency', 'INR',
    'status', 'created',
    'verification_state', 'verification_pending',
    'utr', v_utr,
    'created_at', v_created_at
  );
end;
$$;

revoke execute on function public.submit_manual_upi_payment(text, text, text, text) from public, anon;
grant execute on function public.submit_manual_upi_payment(text, text, text, text) to authenticated;
