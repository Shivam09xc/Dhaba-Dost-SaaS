-- Dhaba Dost — Initial Multi-Tenant Postgres Schema with Row Level Security (RLS)
-- Rule: Every business table has restaurant_id and RLS enforcing tenant isolation.
-- Rule: Money is stored as BIGINT integer paise (never float/numeric decimal).

create extension if not exists "pgcrypto";

create or replace function public.current_restaurant_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'restaurant_id', '')::uuid;
$$;

create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  phone text not null default '',
  gstin text not null default '',
  gst_mode text not null default 'off' check (gst_mode in ('off', 'exclusive', 'inclusive')),
  gst_rate_bps integer not null default 500 check (gst_rate_bps >= 0 and gst_rate_bps <= 2800),
  upi_id text not null default '',
  device_series text not null default 'A',
  cashier_max_discount_pct integer not null default 10 check (cashier_max_discount_pct between 0 and 100),
  plan_id text not null default 'pro' check (plan_id in ('free', 'basic', 'pro', 'hotel')),
  trial_ends_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  auth_user_id uuid unique,
  name text not null,
  phone text not null default '',
  role text not null check (role in ('owner', 'cashier', 'waiter', 'kitchen')),
  pin_hash text not null,
  active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  name_hi text not null default '',
  sort_order integer not null default 0
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  name text not null,
  name_hi text not null default '',
  veg boolean not null default true,
  available boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.item_variants (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id uuid not null references public.menu_items(id) on delete cascade,
  label text not null,
  price_paise bigint not null check (price_paise >= 0)
);

create table if not exists public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  area text not null default 'Hall',
  seats integer not null default 4,
  status text not null default 'free' check (status in ('free', 'occupied', 'bill_pending'))
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid references public.tables(id) on delete set null,
  type text not null check (type in ('dine_in', 'parcel')),
  status text not null default 'open' check (status in ('open', 'billed', 'cancelled')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.kots (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  number integer not null,
  status text not null default 'new' check (status in ('new', 'cooking', 'ready', 'served')),
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  variant_id uuid not null references public.item_variants(id),
  name_snapshot text not null,
  price_snapshot_paise bigint not null check (price_snapshot_paise >= 0),
  qty integer not null check (qty > 0),
  note text not null default '',
  kot_id uuid references public.kots(id) on delete set null,
  cancelled boolean not null default false,
  cancel_reason text
);

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_id uuid not null references public.orders(id),
  financial_year text not null,
  bill_no text not null,
  subtotal_paise bigint not null check (subtotal_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  cgst_paise bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise bigint not null default 0 check (sgst_paise >= 0),
  round_off_paise bigint not null default 0,
  total_paise bigint not null check (total_paise >= 0),
  status text not null default 'final' check (status in ('final', 'cancelled')),
  cancel_reason text,
  created_at timestamptz not null default now(),
  unique (restaurant_id, financial_year, bill_no)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  bill_id uuid not null references public.bills(id) on delete cascade,
  mode text not null check (mode in ('cash', 'upi', 'card', 'udhaar')),
  amount_paise bigint not null check (amount_paise > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  phone text not null default '',
  balance_paise bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.khata_entries (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  type text not null check (type in ('debit', 'credit')),
  amount_paise bigint not null check (amount_paise > 0),
  note text not null default '',
  bill_id uuid references public.bills(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category text not null,
  amount_paise bigint not null check (amount_paise > 0),
  note text not null default '',
  date date not null default current_date,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  unit text not null,
  qty numeric not null default 0,
  low_limit numeric not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  stock_item_id uuid not null references public.stock_items(id) on delete cascade,
  type text not null check (type in ('in', 'out')),
  qty numeric not null check (qty > 0),
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.day_closings (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  date date not null,
  expected_cash_paise bigint not null,
  actual_cash_paise bigint not null,
  difference_paise bigint not null,
  note text not null default '',
  closed_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid,
  action text not null,
  record_type text not null,
  record_id uuid not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

-- Enable Row Level Security on every table
alter table public.restaurants enable row level security;
alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.item_variants enable row level security;
alter table public.tables enable row level security;
alter table public.orders enable row level security;
alter table public.kots enable row level security;
alter table public.order_items enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;
alter table public.customers enable row level security;
alter table public.khata_entries enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_items enable row level security;
alter table public.stock_moves enable row level security;
alter table public.day_closings enable row level security;
alter table public.audit_logs enable row level security;

-- Tenant isolation policies (idempotent)
drop policy if exists "tenant_isolation_restaurants" on public.restaurants;
create policy "tenant_isolation_restaurants" on public.restaurants
  using (id = public.current_restaurant_id())
  with check (id = public.current_restaurant_id());

do $$
declare
  tbl text;
begin
  for tbl in select unnest(array[
    'users','categories','menu_items','item_variants','tables',
    'orders','kots','order_items','bills','payments',
    'customers','khata_entries','expenses','stock_items','stock_moves',
    'day_closings','audit_logs'
  ]) loop
    execute format('drop policy if exists "tenant_isolation_%I" on public.%I;', tbl, tbl);
    execute format(
      'create policy "tenant_isolation_%I" on public.%I using (restaurant_id = public.current_restaurant_id()) with check (restaurant_id = public.current_restaurant_id());',
      tbl, tbl
    );
  end loop;
end $$;

-- Prevent DELETE on finalised bills at database level
create or replace function public.prevent_bill_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Finalised bills cannot be deleted. Cancel with reason instead.';
end;
$$;

drop trigger if exists trg_prevent_bill_delete on public.bills;
create trigger trg_prevent_bill_delete
  before delete on public.bills
  for each row execute function public.prevent_bill_delete();
