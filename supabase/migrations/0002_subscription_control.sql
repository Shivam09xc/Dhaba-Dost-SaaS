-- Dhaba Dost — Subscription Control System (Additive & Idempotent)
-- Rule: Do NOT modify or drop existing tables in 0001_initial_schema.sql.
-- Rule: Store all money as BIGINT integer paise (never float/numeric decimal).
-- Rule: admin_audit_logs is append-only (UPDATE & DELETE blocked by trigger).

-- ============================================================
-- 1. Tables
-- ============================================================

create table if not exists public.plans (
  id text primary key,
  name text not null,
  monthly_price_paise bigint not null check (monthly_price_paise >= 0),
  yearly_price_paise bigint not null check (yearly_price_paise >= 0),
  limits jsonb not null default '{}'::jsonb,
  features jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references public.restaurants(id) on delete cascade,
  plan_id text not null references public.plans(id),
  status text not null check (status in ('trial', 'active', 'past_due', 'cancelled', 'suspended')),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'yearly')),
  current_period_start timestamptz not null default now(),
  valid_till timestamptz,
  past_due_since timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  suspended_reason text,
  provider text not null default 'razorpay' check (provider in ('razorpay', 'manual', 'none')),
  provider_subscription_id text unique,
  provider_customer_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  event_type text not null,
  source text not null check (source in ('razorpay_webhook', 'admin', 'system')),
  actor_id uuid,
  from_status text,
  to_status text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.saas_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  plan_id text references public.plans(id),
  amount_paise bigint not null check (amount_paise >= 0),
  currency text not null default 'INR',
  status text not null check (status in ('created', 'captured', 'failed', 'refunded')),
  method text not null default 'razorpay' check (method in ('razorpay', 'upi', 'bank_transfer', 'cash', 'manual')),
  provider_payment_id text unique,
  provider_order_id text,
  provider_invoice_id text,
  reference_note text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.free_grants (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  plan_id text not null references public.plans(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  reason text not null,
  granted_by uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.platform_admins (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique,
  email text not null,
  name text not null,
  role text not null default 'admin' check (role in ('super_admin', 'admin', 'support')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  signature_verified boolean not null default false,
  processed boolean not null default false,
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  restaurant_id uuid references public.restaurants(id) on delete set null,
  reason text not null,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_subscriptions_restaurant_id on public.subscriptions(restaurant_id);
create index if not exists idx_subscriptions_status on public.subscriptions(status);
create index if not exists idx_subscription_events_restaurant_id on public.subscription_events(restaurant_id, created_at desc);
create index if not exists idx_saas_payments_restaurant_id on public.saas_payments(restaurant_id, created_at desc);
create index if not exists idx_free_grants_restaurant_active on public.free_grants(restaurant_id, ends_at desc) where revoked_at is null;
create index if not exists idx_admin_audit_logs_restaurant_id on public.admin_audit_logs(restaurant_id, created_at desc);
create index if not exists idx_webhook_events_event_id on public.webhook_events(event_id);

-- ============================================================
-- 2. Seed Plans (idempotent)
-- ============================================================

insert into public.plans (id, name, monthly_price_paise, yearly_price_paise, limits, features, active, sort_order)
values
  (
    'free',
    'Free',
    0,
    0,
    '{"tables": 5, "staff": 2, "devices": 1, "bills_per_month": 100}'::jsonb,
    '["basic_billing", "menu_management"]'::jsonb,
    true,
    1
  ),
  (
    'basic',
    'Basic',
    19900,
    199000,
    '{"tables": 15, "staff": 5, "devices": 2, "bills_per_month": -1}'::jsonb,
    '["basic_billing", "kot", "khata", "expenses", "daily_reports"]'::jsonb,
    true,
    2
  ),
  (
    'pro',
    'Pro',
    39900,
    399000,
    '{"tables": 40, "staff": 15, "devices": 4, "bills_per_month": -1}'::jsonb,
    '["basic_billing", "kot", "khata", "expenses", "stock", "gst_reports", "multi_device"]'::jsonb,
    true,
    3
  ),
  (
    'hotel',
    'Hotel',
    69900,
    699000,
    '{"tables": -1, "staff": -1, "devices": -1, "bills_per_month": -1}'::jsonb,
    '["basic_billing", "kot", "khata", "expenses", "stock", "gst_reports", "multi_device", "priority_support", "audit_export"]'::jsonb,
    true,
    4
  )
on conflict (id) do nothing;

-- ============================================================
-- 3. Immutable Audit Log Trigger
-- ============================================================

create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'admin_audit_logs is append-only. UPDATE and DELETE are not allowed.';
end;
$$;

drop trigger if exists trg_prevent_admin_audit_log_mutation on public.admin_audit_logs;
create trigger trg_prevent_admin_audit_log_mutation
  before update or delete on public.admin_audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- ============================================================
-- 4. Security Helper
-- ============================================================

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins
    where auth_user_id = auth.uid()
      and active = true
  );
$$;

-- ============================================================
-- 5. Enable RLS & Policies (idempotent)
-- ============================================================

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_events enable row level security;
alter table public.saas_payments enable row level security;
alter table public.free_grants enable row level security;
alter table public.platform_admins enable row level security;
alter table public.webhook_events enable row level security;
alter table public.admin_audit_logs enable row level security;

-- plans: readable by everyone (active) or platform admins; writable only by platform admins
drop policy if exists "plans_select_active_or_admin" on public.plans;
create policy "plans_select_active_or_admin" on public.plans
  for select using (active = true or public.is_platform_admin());

drop policy if exists "plans_admin_write" on public.plans;
create policy "plans_admin_write" on public.plans
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- subscriptions: restaurant owners can read their own; admins have full access
drop policy if exists "subscriptions_owner_select" on public.subscriptions;
create policy "subscriptions_owner_select" on public.subscriptions
  for select using (restaurant_id = public.current_restaurant_id() or public.is_platform_admin());

drop policy if exists "subscriptions_admin_write" on public.subscriptions;
create policy "subscriptions_admin_write" on public.subscriptions
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- saas_payments: restaurant owners can read their own; admins have full access
drop policy if exists "saas_payments_owner_select" on public.saas_payments;
create policy "saas_payments_owner_select" on public.saas_payments
  for select using (restaurant_id = public.current_restaurant_id() or public.is_platform_admin());

drop policy if exists "saas_payments_admin_write" on public.saas_payments;
create policy "saas_payments_admin_write" on public.saas_payments
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- subscription_events: platform admins only
drop policy if exists "subscription_events_admin_only" on public.subscription_events;
create policy "subscription_events_admin_only" on public.subscription_events
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- free_grants: platform admins only
drop policy if exists "free_grants_admin_only" on public.free_grants;
create policy "free_grants_admin_only" on public.free_grants
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- platform_admins: platform admins only
drop policy if exists "platform_admins_admin_only" on public.platform_admins;
create policy "platform_admins_admin_only" on public.platform_admins
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- webhook_events: platform admins read-only (edge functions use service_role)
drop policy if exists "webhook_events_admin_select" on public.webhook_events;
create policy "webhook_events_admin_select" on public.webhook_events
  for select using (public.is_platform_admin());

-- admin_audit_logs: platform admins read & insert only (UPDATE/DELETE blocked by trigger too)
drop policy if exists "admin_audit_logs_admin_select" on public.admin_audit_logs;
create policy "admin_audit_logs_admin_select" on public.admin_audit_logs
  for select using (public.is_platform_admin());

drop policy if exists "admin_audit_logs_admin_insert" on public.admin_audit_logs;
create policy "admin_audit_logs_admin_insert" on public.admin_audit_logs
  for insert with check (public.is_platform_admin());

-- ============================================================
-- 6. Single Entitlement Function
-- Priority:
--   1. suspended -> read_only
--   2. active free_grant (ends_at > now) -> free grant plan
--   3. paid (active, past_due within 7-day grace, or cancelled before valid_till) -> paid plan
--   4. trial (valid_till > now) -> trial plan
--   5. otherwise -> read_only (data is NEVER deleted)
-- ============================================================

create or replace function public.get_entitlement(p_restaurant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_sub public.subscriptions%rowtype;
  v_grant public.free_grants%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_free_limits jsonb := '{}'::jsonb;
  v_plan_limits jsonb := '{}'::jsonb;
  v_grace_end timestamptz;
  v_days_left integer := 0;
begin
  if not (
    coalesce(auth.role(), '') = 'service_role'
    or public.is_platform_admin()
    or p_restaurant_id = public.current_restaurant_id()
  ) then
    raise exception 'Not authorized to access entitlement for this restaurant.';
  end if;

  select limits into v_free_limits from public.plans where id = 'free';
  v_free_limits := coalesce(v_free_limits, '{}'::jsonb);

  select * into v_sub
  from public.subscriptions
  where restaurant_id = p_restaurant_id
  limit 1;

  -- 1. Suspended always wins -> read_only
  if found and v_sub.status = 'suspended' then
    select limits into v_plan_limits from public.plans where id = v_sub.plan_id;
    return jsonb_build_object(
      'status', 'suspended',
      'plan_id', v_sub.plan_id,
      'source', 'suspended',
      'days_left', 0,
      'valid_till', null,
      'read_only', true,
      'limits', coalesce(v_plan_limits, v_free_limits)
    );
  end if;

  -- 2. Active free_grant (not revoked, started, ends_at > now)
  select * into v_grant
  from public.free_grants
  where restaurant_id = p_restaurant_id
    and revoked_at is null
    and starts_at <= v_now
    and ends_at > v_now
  order by ends_at desc
  limit 1;

  if found then
    select limits into v_plan_limits from public.plans where id = v_grant.plan_id;
    v_days_left := greatest(0, ceil(extract(epoch from (v_grant.ends_at - v_now)) / 86400.0)::integer);
    return jsonb_build_object(
      'status', 'active',
      'plan_id', v_grant.plan_id,
      'source', 'free_grant',
      'days_left', v_days_left,
      'valid_till', v_grant.ends_at,
      'read_only', false,
      'limits', coalesce(v_plan_limits, v_free_limits)
    );
  end if;

  -- 3. Paid subscription states
  if v_sub.id is not null then
    select limits into v_plan_limits from public.plans where id = v_sub.plan_id;
    v_plan_limits := coalesce(v_plan_limits, v_free_limits);

    -- 3a. active
    if v_sub.status = 'active' and (v_sub.valid_till is null or v_sub.valid_till > v_now) then
      if v_sub.valid_till is not null then
        v_days_left := greatest(0, ceil(extract(epoch from (v_sub.valid_till - v_now)) / 86400.0)::integer);
      else
        v_days_left := 0;
      end if;
      return jsonb_build_object(
        'status', 'active',
        'plan_id', v_sub.plan_id,
        'source', 'paid',
        'days_left', v_days_left,
        'valid_till', v_sub.valid_till,
        'read_only', false,
        'limits', v_plan_limits
      );
    end if;

    -- 3b. past_due within 7-day grace window
    if v_sub.status = 'past_due' then
      v_grace_end := coalesce(v_sub.past_due_since, v_sub.updated_at, v_now) + interval '7 days';
      if v_grace_end > v_now then
        v_days_left := greatest(0, ceil(extract(epoch from (v_grace_end - v_now)) / 86400.0)::integer);
        return jsonb_build_object(
          'status', 'past_due',
          'plan_id', v_sub.plan_id,
          'source', 'paid',
          'days_left', v_days_left,
          'valid_till', v_grace_end,
          'read_only', false,
          'limits', v_plan_limits
        );
      end if;
    end if;

    -- 3c. cancelled before valid_till
    if v_sub.status = 'cancelled' and v_sub.valid_till is not null and v_sub.valid_till > v_now then
      v_days_left := greatest(0, ceil(extract(epoch from (v_sub.valid_till - v_now)) / 86400.0)::integer);
      return jsonb_build_object(
        'status', 'cancelled',
        'plan_id', v_sub.plan_id,
        'source', 'paid',
        'days_left', v_days_left,
        'valid_till', v_sub.valid_till,
        'read_only', false,
        'limits', v_plan_limits
      );
    end if;

    -- 4a. trial from subscriptions table
    if v_sub.status = 'trial' and v_sub.valid_till is not null and v_sub.valid_till > v_now then
      v_days_left := greatest(0, ceil(extract(epoch from (v_sub.valid_till - v_now)) / 86400.0)::integer);
      return jsonb_build_object(
        'status', 'trial',
        'plan_id', v_sub.plan_id,
        'source', 'trial',
        'days_left', v_days_left,
        'valid_till', v_sub.valid_till,
        'read_only', false,
        'limits', v_plan_limits
      );
    end if;
  else
    -- 4b. Fallback trial from restaurants table when no subscription row exists yet
    select * into v_restaurant from public.restaurants where id = p_restaurant_id;
    if found and v_restaurant.trial_ends_at > v_now then
      select limits into v_plan_limits from public.plans where id = v_restaurant.plan_id;
      v_days_left := greatest(0, ceil(extract(epoch from (v_restaurant.trial_ends_at - v_now)) / 86400.0)::integer);
      return jsonb_build_object(
        'status', 'trial',
        'plan_id', v_restaurant.plan_id,
        'source', 'trial',
        'days_left', v_days_left,
        'valid_till', v_restaurant.trial_ends_at,
        'read_only', false,
        'limits', coalesce(v_plan_limits, v_free_limits)
      );
    end if;
  end if;

  -- 5. Fallback: read_only (data is NEVER deleted)
  return jsonb_build_object(
    'status', 'read_only',
    'plan_id', 'free',
    'source', 'read_only',
    'days_left', 0,
    'valid_till', null,
    'read_only', true,
    'limits', v_free_limits
  );
end;
$$;
