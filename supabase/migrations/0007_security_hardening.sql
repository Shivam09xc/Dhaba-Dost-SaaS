-- Dhaba Dost — Security Hardening Migration (Additive & Idempotent)
-- Does NOT edit existing migrations (0001–0006).
--
-- Fixes:
--   1. Adds custom access token hook setting `restaurant_id` & `dhaba_role` JWT claims from public.users.
--   2. Adds security definer RPC `create_restaurant_with_owner` (one restaurant per auth user, server-set trial/plan).
--   3. Blocks client tampering with `restaurants.plan_id`, `restaurants.trial_ends_at`, and `users.role` self-escalation.
--   4. Replaces blanket `tenant_isolation_*` policies with per-role, per-operation policies.
--   5. Enforces same-tenant foreign keys across all tenant child tables.

-- ============================================================
-- 1. Role & Tenant Helper Functions
-- ============================================================

create or replace function public.current_restaurant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'restaurant_id', '')::uuid,
    (
      select u.restaurant_id
      from public.users u
      where u.auth_user_id = auth.uid()
        and u.active = true
      limit 1
    )
  );
$$;

create or replace function public.current_dhaba_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.role
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.restaurant_id = public.current_restaurant_id()
    and u.active = true
  limit 1;
$$;

create or replace function public.is_service_or_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
    or current_user in ('postgres', 'supabase_admin')
    or exists (
      select 1
      from public.platform_admins pa
      where pa.auth_user_id = auth.uid()
        and pa.active = true
    );
$$;

-- ============================================================
-- 2. Custom Access Token Hook (sets restaurant_id & dhaba_role)
-- ============================================================

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_claims jsonb;
  v_user_id uuid;
  v_restaurant_id uuid;
  v_role text;
begin
  v_claims := coalesce(event -> 'claims', '{}'::jsonb);

  begin
    v_user_id := (event ->> 'user_id')::uuid;
  exception when others then
    return event;
  end;

  select u.restaurant_id, u.role
  into v_restaurant_id, v_role
  from public.users u
  where u.auth_user_id = v_user_id
    and u.active = true
  limit 1;

  if v_restaurant_id is not null then
    v_claims := jsonb_set(v_claims, '{restaurant_id}', to_jsonb(v_restaurant_id::text), true);
    v_claims := jsonb_set(v_claims, '{dhaba_role}', to_jsonb(v_role), true);
  else
    v_claims := v_claims - 'restaurant_id' - 'dhaba_role';
  end if;

  return jsonb_set(event, '{claims}', v_claims, true);
end;
$$;

-- Strict grants required by Supabase Auth Hooks
grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

grant select on table public.users to supabase_auth_admin;
drop policy if exists "users_auth_hook_read" on public.users;
create policy "users_auth_hook_read" on public.users
  for select
  to supabase_auth_admin
  using (true);

-- ============================================================
-- 3. Atomic Owner Signup RPC (one restaurant per auth user)
-- ============================================================

create or replace function public.create_restaurant_with_owner(
  p_name text,
  p_owner_name text default '',
  p_phone text default '',
  p_address text default '',
  p_pin_hash text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing_id uuid;
  v_restaurant_id uuid;
  v_owner_id uuid;
  v_trial_ends_at timestamptz := now() + interval '14 days';
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_owner text := trim(coalesce(p_owner_name, ''));
  v_clean_pin_hash text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if length(v_clean_name) < 2 then
    raise exception 'Restaurant name must be at least 2 characters';
  end if;

  -- Enforce one restaurant per auth user
  select u.id
  into v_existing_id
  from public.users u
  where u.auth_user_id = v_uid
  limit 1;

  if v_existing_id is not null then
    raise exception 'User already belongs to a restaurant';
  end if;

  -- Never store plaintext PIN; fall back to random non-guessable hash placeholder
  v_clean_pin_hash := case
    when length(trim(coalesce(p_pin_hash, ''))) >= 32 then trim(p_pin_hash)
    else encode(digest(gen_random_uuid()::text, 'sha256'), 'hex')
  end;

  insert into public.restaurants (
    name,
    address,
    phone,
    plan_id,
    trial_ends_at
  )
  values (
    v_clean_name,
    trim(coalesce(p_address, '')),
    trim(coalesce(p_phone, '')),
    'free',          -- Server-controlled default plan
    v_trial_ends_at  -- Server-controlled 14-day trial
  )
  returning id into v_restaurant_id;

  insert into public.users (
    restaurant_id,
    auth_user_id,
    name,
    phone,
    role,
    pin_hash,
    active
  )
  values (
    v_restaurant_id,
    v_uid,
    case when length(v_clean_owner) > 0 then v_clean_owner else 'Owner' end,
    trim(coalesce(p_phone, '')),
    'owner',
    v_clean_pin_hash,
    true
  )
  returning id into v_owner_id;

  -- Initialize 14-day trial subscription row if subscriptions table exists
  if to_regclass('public.subscriptions') is not null then
    insert into public.subscriptions (
      restaurant_id,
      plan_id,
      status,
      started_at,
      valid_till
    )
    values (
      v_restaurant_id,
      'pro',
      'trial',
      now(),
      v_trial_ends_at
    )
    on conflict (restaurant_id) do nothing;
  end if;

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
    v_owner_id,
    'create_restaurant',
    'restaurant',
    v_restaurant_id,
    'Created restaurant with owner and 14-day trial'
  );

  return jsonb_build_object(
    'restaurant_id', v_restaurant_id,
    'owner_id', v_owner_id,
    'plan_id', 'free',
    'trial_ends_at', v_trial_ends_at
  );
end;
$$;

revoke execute on function public.create_restaurant_with_owner(text, text, text, text, text) from public, anon;
grant execute on function public.create_restaurant_with_owner(text, text, text, text, text) to authenticated;

-- ============================================================
-- 4. Triggers Blocking Plan/Trial Tampering & Role Escalation
-- ============================================================

create or replace function public.protect_restaurant_billing_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_service_or_platform_admin() then
    if new.plan_id is distinct from old.plan_id then
      raise exception 'Only the server or platform admin can change plan_id';
    end if;
    if new.trial_ends_at is distinct from old.trial_ends_at then
      raise exception 'Only the server or platform admin can change trial_ends_at';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_restaurant_billing_fields on public.restaurants;
create trigger trg_protect_restaurant_billing_fields
  before update on public.restaurants
  for each row execute function public.protect_restaurant_billing_fields();

create or replace function public.protect_user_role_self_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_or_platform_admin() then
    return new;
  end if;

  if new.restaurant_id is distinct from old.restaurant_id then
    raise exception 'Cannot move user to another restaurant';
  end if;

  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'Cannot reassign auth_user_id';
  end if;

  -- Never allow a user to change their own role or reactivate themselves
  if old.auth_user_id = auth.uid() and (new.role is distinct from old.role or new.active is distinct from old.active) then
    raise exception 'Users cannot change their own role or active status';
  end if;

  -- Only active owner of the same restaurant can edit staff roles
  if (new.role is distinct from old.role or new.active is distinct from old.active)
     and not public.is_dhaba_owner(old.restaurant_id) then
    raise exception 'Only restaurant owner can manage staff roles';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_user_role_self_escalation on public.users;
create trigger trg_protect_user_role_self_escalation
  before update on public.users
  for each row execute function public.protect_user_role_self_escalation();

-- ============================================================
-- 5. Same-Tenant Foreign Key Enforcement
-- ============================================================

-- Composite unique keys on parent tables so child tables can reference (id, restaurant_id)
do $$
declare
  tbl text;
begin
  for tbl in select unnest(array[
    'categories', 'menu_items', 'item_variants', 'tables',
    'orders', 'kots', 'bills', 'customers', 'stock_items', 'users'
  ]) loop
    begin
      execute format(
        'alter table public.%I add constraint %I unique (id, restaurant_id);',
        tbl, tbl || '_id_restaurant_id_key'
      );
    exception when duplicate_table or duplicate_object then
      null;
    end;
  end loop;
end $$;

-- Validation trigger ensuring every child FK (including nullable FKs) stays inside the same restaurant_id
create or replace function public.enforce_same_tenant_fk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent_rest uuid;
begin
  if tg_table_name = 'menu_items' then
    select restaurant_id into v_parent_rest from public.categories where id = new.category_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: menu_items.category_id';
    end if;

  elsif tg_table_name = 'item_variants' then
    select restaurant_id into v_parent_rest from public.menu_items where id = new.item_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: item_variants.item_id';
    end if;

  elsif tg_table_name = 'orders' then
    if new.table_id is not null then
      select restaurant_id into v_parent_rest from public.tables where id = new.table_id;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: orders.table_id';
      end if;
    end if;
    if new.created_by is not null then
      select restaurant_id into v_parent_rest from public.users where id = new.created_by;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: orders.created_by';
      end if;
    end if;

  elsif tg_table_name = 'kots' then
    select restaurant_id into v_parent_rest from public.orders where id = new.order_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: kots.order_id';
    end if;

  elsif tg_table_name = 'order_items' then
    select restaurant_id into v_parent_rest from public.orders where id = new.order_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: order_items.order_id';
    end if;
    select restaurant_id into v_parent_rest from public.item_variants where id = new.variant_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: order_items.variant_id';
    end if;
    if new.kot_id is not null then
      select restaurant_id into v_parent_rest from public.kots where id = new.kot_id;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: order_items.kot_id';
      end if;
    end if;

  elsif tg_table_name = 'bills' then
    select restaurant_id into v_parent_rest from public.orders where id = new.order_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: bills.order_id';
    end if;

  elsif tg_table_name = 'payments' then
    select restaurant_id into v_parent_rest from public.bills where id = new.bill_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: payments.bill_id';
    end if;

  elsif tg_table_name = 'khata_entries' then
    select restaurant_id into v_parent_rest from public.customers where id = new.customer_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: khata_entries.customer_id';
    end if;
    if new.bill_id is not null then
      select restaurant_id into v_parent_rest from public.bills where id = new.bill_id;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: khata_entries.bill_id';
      end if;
    end if;

  elsif tg_table_name = 'expenses' then
    if new.created_by is not null then
      select restaurant_id into v_parent_rest from public.users where id = new.created_by;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: expenses.created_by';
      end if;
    end if;

  elsif tg_table_name = 'stock_moves' then
    select restaurant_id into v_parent_rest from public.stock_items where id = new.stock_item_id;
    if v_parent_rest is distinct from new.restaurant_id then
      raise exception 'Cross-tenant FK violation: stock_moves.stock_item_id';
    end if;

  elsif tg_table_name = 'day_closings' then
    if new.closed_by is not null then
      select restaurant_id into v_parent_rest from public.users where id = new.closed_by;
      if v_parent_rest is distinct from new.restaurant_id then
        raise exception 'Cross-tenant FK violation: day_closings.closed_by';
      end if;
    end if;
  end if;

  return new;
end;
$$;

do $$
declare
  tbl text;
begin
  for tbl in select unnest(array[
    'menu_items', 'item_variants', 'orders', 'kots', 'order_items',
    'bills', 'payments', 'khata_entries', 'expenses', 'stock_moves', 'day_closings'
  ]) loop
    execute format('drop trigger if exists trg_same_tenant_fk_%I on public.%I;', tbl, tbl);
    execute format(
      'create trigger trg_same_tenant_fk_%I before insert or update on public.%I for each row execute function public.enforce_same_tenant_fk();',
      tbl, tbl
    );
  end loop;
end $$;

-- ============================================================
-- 6. Grants & Per-Role, Per-Operation RLS Policies
-- ============================================================

grant usage on schema public to authenticated;
revoke all on all tables in schema public from anon;

grant select, update on public.restaurants to authenticated;
grant select, insert, update, delete on public.users, public.categories, public.menu_items, public.item_variants, public.tables to authenticated;
grant select, insert, update on public.orders, public.order_items, public.kots, public.bills, public.payments, public.customers, public.khata_entries, public.expenses, public.stock_items, public.stock_moves, public.day_closings to authenticated;
grant select, insert on public.audit_logs to authenticated;

-- Drop all old blanket tenant_isolation_* policies
drop policy if exists "tenant_isolation_restaurants" on public.restaurants;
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
  end loop;
end $$;

-- restaurants: all members read own row; ONLY owner can update (billing trigger blocks plan_id/trial_ends_at)
drop policy if exists "restaurants_select_member" on public.restaurants;
create policy "restaurants_select_member" on public.restaurants
  for select to authenticated
  using (id = public.current_restaurant_id());

drop policy if exists "restaurants_update_owner" on public.restaurants;
create policy "restaurants_update_owner" on public.restaurants
  for update to authenticated
  using (id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner')
  with check (id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

-- users: all active members read own staff; ONLY owner can insert/update/delete staff
drop policy if exists "users_select_member" on public.users;
create policy "users_select_member" on public.users
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id());

drop policy if exists "users_insert_owner" on public.users;
create policy "users_insert_owner" on public.users
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "users_update_owner" on public.users;
create policy "users_update_owner" on public.users
  for update to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner')
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "users_delete_owner" on public.users;
create policy "users_delete_owner" on public.users
  for delete to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

-- categories / menu_items / item_variants: all members read; ONLY owner writes
do $$
declare
  tbl text;
begin
  for tbl in select unnest(array['categories', 'menu_items', 'item_variants']) loop
    execute format('drop policy if exists "%s_select_member" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_select_member" on public.%I for select to authenticated using (restaurant_id = public.current_restaurant_id());',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_insert_owner" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_insert_owner" on public.%I for insert to authenticated with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'');',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_update_owner" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_update_owner" on public.%I for update to authenticated using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'') with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'');',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_delete_owner" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_delete_owner" on public.%I for delete to authenticated using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'');',
      tbl, tbl
    );
  end loop;
end $$;

-- tables: all read; owner insert/delete; owner/cashier/waiter update status
drop policy if exists "tables_select_member" on public.tables;
create policy "tables_select_member" on public.tables
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id());

drop policy if exists "tables_insert_owner" on public.tables;
create policy "tables_insert_owner" on public.tables
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "tables_update_floor" on public.tables;
create policy "tables_update_floor" on public.tables
  for update to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'waiter'))
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'waiter'));

drop policy if exists "tables_delete_owner" on public.tables;
create policy "tables_delete_owner" on public.tables
  for delete to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

-- orders & order_items: all read; owner/cashier/waiter insert/update
do $$
declare
  tbl text;
begin
  for tbl in select unnest(array['orders', 'order_items']) loop
    execute format('drop policy if exists "%s_select_member" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_select_member" on public.%I for select to authenticated using (restaurant_id = public.current_restaurant_id());',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_insert_staff" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_insert_staff" on public.%I for insert to authenticated with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in (''owner'', ''cashier'', ''waiter''));',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_update_staff" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_update_staff" on public.%I for update to authenticated using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in (''owner'', ''cashier'', ''waiter'')) with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in (''owner'', ''cashier'', ''waiter''));',
      tbl, tbl
    );
  end loop;
end $$;

-- kots: all read; owner/cashier/waiter insert; owner/cashier/kitchen update status
drop policy if exists "kots_select_member" on public.kots;
create policy "kots_select_member" on public.kots
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id());

drop policy if exists "kots_insert_floor" on public.kots;
create policy "kots_insert_floor" on public.kots
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'waiter'));

drop policy if exists "kots_update_kitchen" on public.kots;
create policy "kots_update_kitchen" on public.kots
  for update to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'kitchen'))
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'kitchen'));

-- bills & payments: owner/cashier select/insert; bills update ONLY for cancel-with-reason; NO delete
drop policy if exists "bills_select_billing" on public.bills;
create policy "bills_select_billing" on public.bills
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier'));

drop policy if exists "bills_insert_billing" on public.bills;
create policy "bills_insert_billing" on public.bills
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier'));

drop policy if exists "bills_update_cancel_billing" on public.bills;
create policy "bills_update_cancel_billing" on public.bills
  for update to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier'))
  with check (
    restaurant_id = public.current_restaurant_id()
    and public.current_dhaba_role() in ('owner', 'cashier')
    and status = 'cancelled'
    and length(trim(coalesce(cancel_reason, ''))) > 0
  );

drop policy if exists "payments_select_billing" on public.payments;
create policy "payments_select_billing" on public.payments
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier'));

drop policy if exists "payments_insert_billing" on public.payments;
create policy "payments_insert_billing" on public.payments
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier'));

-- customers, khata_entries, expenses, day_closings: owner/cashier
do $$
declare
  tbl text;
begin
  for tbl in select unnest(array['customers', 'khata_entries', 'expenses', 'day_closings']) loop
    execute format('drop policy if exists "%s_select_billing" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_select_billing" on public.%I for select to authenticated using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in (''owner'', ''cashier''));',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_insert_billing" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_insert_billing" on public.%I for insert to authenticated with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in (''owner'', ''cashier''));',
      tbl, tbl
    );
    execute format('drop policy if exists "%s_update_owner" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_update_owner" on public.%I for update to authenticated using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'') with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = ''owner'');',
      tbl, tbl
    );
  end loop;
end $$;

-- stock_items & stock_moves: owner/cashier/kitchen select; owner manages items; owner/kitchen record moves
drop policy if exists "stock_items_select_ops" on public.stock_items;
create policy "stock_items_select_ops" on public.stock_items
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'kitchen'));

drop policy if exists "stock_items_insert_owner" on public.stock_items;
create policy "stock_items_insert_owner" on public.stock_items
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "stock_items_update_owner" on public.stock_items;
create policy "stock_items_update_owner" on public.stock_items
  for update to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner')
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "stock_moves_select_ops" on public.stock_moves;
create policy "stock_moves_select_ops" on public.stock_moves
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'cashier', 'kitchen'));

drop policy if exists "stock_moves_insert_ops" on public.stock_moves;
create policy "stock_moves_insert_ops" on public.stock_moves
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() in ('owner', 'kitchen'));

-- audit_logs: ONLY owner reads; active members insert own restaurant logs; NO update/delete
drop policy if exists "audit_logs_select_owner" on public.audit_logs;
create policy "audit_logs_select_owner" on public.audit_logs
  for select to authenticated
  using (restaurant_id = public.current_restaurant_id() and public.current_dhaba_role() = 'owner');

drop policy if exists "audit_logs_insert_member" on public.audit_logs;
create policy "audit_logs_insert_member" on public.audit_logs
  for insert to authenticated
  with check (restaurant_id = public.current_restaurant_id());
