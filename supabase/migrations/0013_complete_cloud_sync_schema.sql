-- Dhaba Dost — Complete Cloud Sync Schema, Bill Counters & Ledger-Safe Triggers
-- Additive & idempotent. Does NOT edit existing migrations (0001–0012).
--
-- Fixes every Dexie <-> Supabase column mismatch:
--   - restaurants: upi_payee_name, onboarded, updated_at
--   - tables: active_order_id
--   - orders: table_label, created_by_name, updated_at
--   - order_items: item_id, name_hi_snapshot, variant_label
--   - kots: table_label, items jsonb, updated_at
--   - bills: table_label, order_type, items jsonb, discount_label, taxable_paise,
--            gst_rate_bps, gst_mode, cash_tendered_paise, change_paise,
--            cancelled_by, cancelled_at, created_by_name
--   - payments: customer_id, customer_name, reference_id, confirmed_by, confirmed_at
--   - expenses: created_by_name
--   - day_closings: closed_by_name
--   - audit_logs: user_name
--   - bill_counters: new table for per-(restaurant, FY, device_series) counters
--
-- Ledger-safe multi-device triggers:
--   - khata_entries AFTER INSERT/UPDATE/DELETE recomputes customers.balance_paise
--   - stock_moves AFTER INSERT/UPDATE/DELETE recomputes stock_items.qty

-- ============================================================
-- 1. Missing columns across existing tables
-- ============================================================

alter table public.restaurants
  add column if not exists upi_payee_name text not null default '',
  add column if not exists onboarded boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

alter table public.tables
  add column if not exists active_order_id uuid;

alter table public.orders
  add column if not exists table_label text not null default '',
  add column if not exists created_by_name text not null default '',
  add column if not exists updated_at timestamptz not null default now();

alter table public.order_items
  add column if not exists item_id uuid,
  add column if not exists name_hi_snapshot text not null default '',
  add column if not exists variant_label text not null default '';

alter table public.kots
  add column if not exists table_label text not null default '',
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

alter table public.bills
  add column if not exists table_label text not null default '',
  add column if not exists order_type text not null default 'dine_in',
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists discount_label text not null default '',
  add column if not exists taxable_paise bigint not null default 0,
  add column if not exists gst_rate_bps integer not null default 0,
  add column if not exists gst_mode text not null default 'off',
  add column if not exists cash_tendered_paise bigint,
  add column if not exists change_paise bigint,
  add column if not exists cancelled_by text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists created_by_name text not null default '';

alter table public.bills
  drop constraint if exists bills_order_type_check;
alter table public.bills
  add constraint bills_order_type_check check (order_type in ('dine_in', 'parcel'));

alter table public.bills
  drop constraint if exists bills_gst_mode_check;
alter table public.bills
  add constraint bills_gst_mode_check check (gst_mode in ('off', 'exclusive', 'inclusive'));

alter table public.payments
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists customer_name text,
  add column if not exists reference_id text,
  add column if not exists confirmed_by text,
  add column if not exists confirmed_at timestamptz;

alter table public.expenses
  add column if not exists created_by_name text not null default '';

alter table public.day_closings
  add column if not exists closed_by_name text not null default '';

alter table public.audit_logs
  add column if not exists user_name text not null default '';

-- ============================================================
-- 2. bill_counters table (per restaurant, FY, device_series)
-- ============================================================

create table if not exists public.bill_counters (
  id text primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  financial_year text not null,
  device_series text not null,
  last_number integer not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, financial_year, device_series)
);

alter table public.bill_counters enable row level security;

drop policy if exists "bill_counters_tenant_select" on public.bill_counters;
create policy "bill_counters_tenant_select" on public.bill_counters
  for select
  to authenticated
  using (restaurant_id = public.current_restaurant_id() or public.is_platform_admin());

drop policy if exists "bill_counters_tenant_write" on public.bill_counters;
create policy "bill_counters_tenant_write" on public.bill_counters
  for all
  to authenticated
  using (restaurant_id = public.current_restaurant_id())
  with check (restaurant_id = public.current_restaurant_id());

-- ============================================================
-- 3. Explicit grants for authenticated sync/restore
-- ============================================================

grant usage on schema public to authenticated;
grant select, insert, update on public.categories to authenticated;
grant select, insert, update on public.menu_items to authenticated;
grant select, insert, update on public.item_variants to authenticated;
grant select, insert, update on public.tables to authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update on public.order_items to authenticated;
grant select, insert, update on public.kots to authenticated;
grant select, insert, update on public.bills to authenticated;
grant select, insert, update on public.payments to authenticated;
grant select, insert, update on public.customers to authenticated;
grant select, insert, update on public.khata_entries to authenticated;
grant select, insert, update on public.expenses to authenticated;
grant select, insert, update on public.stock_items to authenticated;
grant select, insert, update on public.stock_moves to authenticated;
grant select, insert, update on public.day_closings to authenticated;
grant select, insert, update on public.bill_counters to authenticated;
grant select, insert on public.audit_logs to authenticated;

-- ============================================================
-- 4. Multi-device ledger triggers (safe on duplicate upserts!)
-- ============================================================

create or replace function public.recompute_customer_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid := coalesce(new.customer_id, old.customer_id);
  v_balance bigint;
begin
  if v_customer_id is null then
    return coalesce(new, old);
  end if;

  select coalesce(
    sum(case when type = 'debit' then amount_paise else -amount_paise end),
    0
  )::bigint
  into v_balance
  from public.khata_entries
  where customer_id = v_customer_id;

  update public.customers
  set balance_paise = v_balance
  where id = v_customer_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_recompute_customer_balance on public.khata_entries;
create trigger trg_recompute_customer_balance
  after insert or update or delete on public.khata_entries
  for each row execute function public.recompute_customer_balance();

create or replace function public.recompute_stock_item_qty()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock_item_id uuid := coalesce(new.stock_item_id, old.stock_item_id);
  v_qty numeric;
begin
  if v_stock_item_id is null then
    return coalesce(new, old);
  end if;

  select greatest(
    0,
    coalesce(sum(case when type = 'in' then qty else -qty end), 0)
  )
  into v_qty
  from public.stock_moves
  where stock_item_id = v_stock_item_id;

  update public.stock_items
  set qty = v_qty, updated_at = now()
  where id = v_stock_item_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_recompute_stock_item_qty on public.stock_moves;
create trigger trg_recompute_stock_item_qty
  after insert or update or delete on public.stock_moves
  for each row execute function public.recompute_stock_item_qty();

-- Indexes for fast restore & parent-child sync lookups
create index if not exists idx_payments_bill_id on public.payments(bill_id);
create index if not exists idx_payments_customer_id on public.payments(customer_id) where customer_id is not null;
create index if not exists idx_bill_counters_restaurant on public.bill_counters(restaurant_id, financial_year);
