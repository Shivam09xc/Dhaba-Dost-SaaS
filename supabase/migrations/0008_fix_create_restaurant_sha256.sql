-- Fix: Use core Postgres sha256() instead of unqualified pgcrypto digest()
-- Reason: Supabase installs pgcrypto in the `extensions` schema, so `set search_path = public`
-- cannot find unqualified `digest(text, unknown)`. Core `sha256(bytea)` has zero schema dependency.
-- Additive migration — does NOT modify 0007_security_hardening.sql.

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

  select u.id
  into v_existing_id
  from public.users u
  where u.auth_user_id = v_uid
  limit 1;

  if v_existing_id is not null then
    raise exception 'User already belongs to a restaurant';
  end if;

  -- Built-in pg_catalog sha256() avoids pgcrypto schema lookup errors
  v_clean_pin_hash := case
    when length(trim(coalesce(p_pin_hash, ''))) >= 32 then trim(p_pin_hash)
    else encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex')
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
    'free',
    v_trial_ends_at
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
