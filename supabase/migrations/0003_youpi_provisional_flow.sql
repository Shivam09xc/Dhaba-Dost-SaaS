-- Dhaba Dost — YouPI-PG Provisional Payment Verification Flow (Additive & Idempotent)
-- Rule: Do NOT modify or drop existing tables in 0001_initial_schema.sql or 0002_subscription_control.sql.
-- Rule: Store all money as BIGINT integer paise (never float/numeric decimal).

-- ============================================================
-- 1. Extend public.saas_payments for YouPI verification lifecycle
-- ============================================================

alter table public.saas_payments
  add column if not exists provider text not null default 'manual',
  add column if not exists verification_state text not null default 'pending'
    check (verification_state in ('pending', 'provisional', 'confirmed', 'manual_review', 'rejected', 'revoked')),
  add column if not exists utr text,
  add column if not exists delivery_id text,
  add column if not exists currency text not null default 'INR',
  add column if not exists review_reason text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by uuid,
  add column if not exists revoke_reason text;

-- Prevent reused UTR across distinct payments
create unique index if not exists idx_saas_payments_utr_unique
  on public.saas_payments (utr)
  where utr is not null and length(trim(utr)) > 0;

-- Prevent duplicate webhook delivery processing on saas_payments
create unique index if not exists idx_saas_payments_delivery_id_unique
  on public.saas_payments (delivery_id)
  where delivery_id is not null;

-- ============================================================
-- 2. Extend public.subscriptions with verification_state
-- ============================================================

alter table public.subscriptions
  add column if not exists verification_state text not null default 'confirmed'
    check (verification_state in ('provisional', 'confirmed', 'revoked'));

-- ============================================================
-- 3. Observer Health Table (for YouPI payment observer heartbeat)
-- ============================================================

create table if not exists public.observer_health (
  device_id text primary key,
  label text,
  last_heartbeat_at timestamptz not null default now(),
  status text not null default 'online',
  meta jsonb not null default '{}'::jsonb
);

alter table public.observer_health enable row level security;

drop policy if exists "observer_health_admin_select" on public.observer_health;
create policy "observer_health_admin_select" on public.observer_health
  for select using (public.is_platform_admin());

drop policy if exists "observer_health_admin_write" on public.observer_health;
create policy "observer_health_admin_write" on public.observer_health
  for all using (public.is_platform_admin())
  with check (public.is_platform_admin());
