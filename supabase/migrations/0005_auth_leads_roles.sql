-- Dhaba Dost — Auth, Leads, Pending Role Invites & Screen Locks (Additive & Idempotent)
-- Rule: Do NOT modify or drop existing tables.
-- Rule: All create policy statements are preceded by drop policy if exists.
-- Rule: Store only PIN hashes (NEVER plaintext PINs).

-- ============================================================
-- 1. Safely update platform_admins.role constraint
-- ============================================================

do $$
begin
  alter table public.platform_admins
    drop constraint if exists platform_admins_role_check;

  alter table public.platform_admins
    add constraint platform_admins_role_check
    check (role in ('super_admin', 'support', 'viewer', 'admin'));
exception
  when undefined_table then
    null;
end;
$$;

-- ============================================================
-- 2. Tables
-- ============================================================

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,
  email text not null,
  name text not null default '',
  phone text not null default '',
  dhaba_name text not null default '',
  city text not null default '',
  source text not null default 'google' check (source in ('google', 'email_otp', 'pricing', 'manual')),
  status text not null default 'signed_up' check (status in ('signed_up', 'viewed_plans', 'payment_pending', 'paid', 'expired')),
  privacy_accepted_at timestamptz,
  last_login_at timestamptz,
  notes text not null default '',
  follow_up_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pending_role_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  scope text not null check (scope in ('platform', 'dhaba')),
  role text not null check (role in ('super_admin', 'support', 'viewer', 'owner', 'cashier', 'waiter', 'kitchen')),
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  assigned_by uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pending_role_invites_scope_role_check check (
    (scope = 'platform' and role in ('super_admin', 'support', 'viewer') and restaurant_id is null)
    or
    (scope = 'dhaba' and role in ('owner', 'cashier', 'waiter', 'kitchen') and restaurant_id is not null)
  )
);

create table if not exists public.user_locks (
  user_id uuid primary key,
  pin_hash text,
  lock_type text not null default 'pin' check (lock_type in ('pin', 'passkey')),
  idle_minutes integer not null default 5 check (idle_minutes in (2, 5, 15, 30)),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_leads_status on public.leads(status, created_at desc);
create index if not exists idx_leads_follow_up_date on public.leads(follow_up_date) where follow_up_date is not null;
create index if not exists idx_leads_email on public.leads(lower(email));
create index if not exists idx_pending_role_invites_email on public.pending_role_invites(email) where claimed_at is null;
create index if not exists idx_pending_role_invites_restaurant on public.pending_role_invites(restaurant_id) where scope = 'dhaba';

-- Normalize pending invite emails to lowercase on write
create or replace function public.normalize_pending_invite_email()
returns trigger
language plpgsql
as $$
begin
  new.email := lower(trim(new.email));
  return new;
end;
$$;

drop trigger if exists trg_normalize_pending_invite_email on public.pending_role_invites;
create trigger trg_normalize_pending_invite_email
  before insert or update on public.pending_role_invites
  for each row execute function public.normalize_pending_invite_email();

-- ============================================================
-- 3. Security-Definer Helpers
-- ============================================================

create or replace function public.platform_admin_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when role = 'admin' then 'support'
    else role
  end
  from public.platform_admins
  where auth_user_id = auth.uid()
    and active = true
  limit 1;
$$;

create or replace function public.is_dhaba_owner(p_restaurant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users
    where auth_user_id = auth.uid()
      and restaurant_id = p_restaurant_id
      and role = 'owner'
      and active = true
  );
$$;

-- ============================================================
-- 4. Last Super Admin & Last Owner Protection Triggers
-- ============================================================

create or replace function public.prevent_last_super_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining integer;
begin
  if old.role = 'super_admin' and old.active = true then
    if tg_op = 'DELETE'
       or (tg_op = 'UPDATE' and (new.role <> 'super_admin' or new.active = false)) then
      select count(*)::integer
      into v_remaining
      from public.platform_admins
      where role = 'super_admin'
        and active = true
        and id <> old.id;

      if v_remaining = 0 then
        raise exception 'Cannot remove, deactivate, or demote the last active super_admin.';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_last_super_admin_removal on public.platform_admins;
create trigger trg_prevent_last_super_admin_removal
  before update or delete on public.platform_admins
  for each row execute function public.prevent_last_super_admin_removal();

create or replace function public.prevent_last_owner_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining integer;
begin
  if old.role = 'owner' and old.active = true then
    if tg_op = 'DELETE'
       or (tg_op = 'UPDATE' and (new.role <> 'owner' or new.active = false or new.restaurant_id <> old.restaurant_id)) then
      select count(*)::integer
      into v_remaining
      from public.users
      where restaurant_id = old.restaurant_id
        and role = 'owner'
        and active = true
        and id <> old.id;

      if v_remaining = 0 then
        raise exception 'Cannot remove, deactivate, or demote the last active owner for restaurant %.', old.restaurant_id;
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_last_owner_removal on public.users;
create trigger trg_prevent_last_owner_removal
  before update or delete on public.users
  for each row execute function public.prevent_last_owner_removal();

-- ============================================================
-- 5. Enable RLS & Strict Policies (idempotent)
-- ============================================================

alter table public.leads enable row level security;
alter table public.pending_role_invites enable row level security;
alter table public.user_locks enable row level security;

-- leads: platform admins can read all; super_admin & support can update; viewer is read-only;
-- authenticated users can insert only their own initial 'signed_up' lead.
drop policy if exists "leads_platform_admin_select" on public.leads;
create policy "leads_platform_admin_select" on public.leads
  for select using (
    public.platform_admin_role() in ('super_admin', 'support', 'viewer')
  );

drop policy if exists "leads_self_insert" on public.leads;
create policy "leads_self_insert" on public.leads
  for insert with check (
    auth.uid() is not null
    and auth_user_id = auth.uid()
    and status = 'signed_up'
  );

drop policy if exists "leads_platform_staff_update" on public.leads;
create policy "leads_platform_staff_update" on public.leads
  for update using (
    public.platform_admin_role() in ('super_admin', 'support')
  )
  with check (
    public.platform_admin_role() in ('super_admin', 'support')
  );

drop policy if exists "leads_super_admin_delete" on public.leads;
create policy "leads_super_admin_delete" on public.leads
  for delete using (
    public.platform_admin_role() = 'super_admin'
  );

-- pending_role_invites:
-- only super_admin can manage platform invites;
-- dhaba owner can manage ONLY scope = 'dhaba' invites for their own restaurant_id.
drop policy if exists "pending_invites_super_admin_platform" on public.pending_role_invites;
create policy "pending_invites_super_admin_platform" on public.pending_role_invites
  for all using (
    scope = 'platform'
    and public.platform_admin_role() = 'super_admin'
  )
  with check (
    scope = 'platform'
    and public.platform_admin_role() = 'super_admin'
  );

drop policy if exists "pending_invites_dhaba_owner" on public.pending_role_invites;
create policy "pending_invites_dhaba_owner" on public.pending_role_invites
  for all using (
    scope = 'dhaba'
    and restaurant_id is not null
    and public.is_dhaba_owner(restaurant_id)
  )
  with check (
    scope = 'dhaba'
    and restaurant_id is not null
    and public.is_dhaba_owner(restaurant_id)
  );

-- user_locks: users can read/insert/update only their own row.
drop policy if exists "user_locks_self_select" on public.user_locks;
create policy "user_locks_self_select" on public.user_locks
  for select using (user_id = auth.uid());

drop policy if exists "user_locks_self_insert" on public.user_locks;
create policy "user_locks_self_insert" on public.user_locks
  for insert with check (user_id = auth.uid());

drop policy if exists "user_locks_self_update" on public.user_locks;
create policy "user_locks_self_update" on public.user_locks
  for update using (user_id = auth.uid())
  with check (user_id = auth.uid());
