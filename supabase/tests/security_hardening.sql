-- Dhaba Dost — SQL Security Hardening Verification Suite
-- Run inside Supabase SQL Editor or `psql`. Entire test runs inside a ROLLBACK transaction
-- so zero test data is ever persisted.
--
-- SAFE EXCEPTION PATTERN:
--   Uses a boolean `v_raised` flag and ALWAYS re-raises `FAIL:%` exceptions so a test's
--   own failure assertion can NEVER be swallowed by `when others`.

begin;

do $$
declare
  v_owner_a_uid uuid := '11111111-1111-4111-8111-111111111111';
  v_cashier_a_uid uuid := '22222222-2222-4222-8222-222222222222';
  v_owner_b_uid uuid := '33333333-3333-4333-8333-333333333333';

  v_res_a jsonb;
  v_res_b jsonb;
  v_rest_a uuid;
  v_rest_b uuid;
  v_table_b uuid;
  v_cashier_a_id uuid;
  v_hook_out jsonb;
  v_count integer;
  v_raised boolean;
begin
  -- ── 1. Owner A creates Restaurant A atomically via RPC ──────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_a_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_res_a := public.create_restaurant_with_owner('Dhaba A', 'Owner A', '9999900001', 'NH-8', '');
  v_rest_a := (v_res_a ->> 'restaurant_id')::uuid;
  assert (v_res_a ->> 'plan_id') = 'free', 'FAIL: Server must force free plan_id on signup';

  -- Second restaurant by same auth user must fail
  v_raised := false;
  begin
    perform public.create_restaurant_with_owner('Duplicate Dhaba', 'Owner A');
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%already belongs%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: same auth user created two restaurants';

  reset role;

  -- ── 2. Custom access token hook injects restaurant_id & dhaba_role ──────────
  v_hook_out := public.custom_access_token_hook(
    jsonb_build_object('user_id', v_owner_a_uid::text, 'claims', '{}'::jsonb)
  );
  assert (v_hook_out -> 'claims' ->> 'restaurant_id')::uuid = v_rest_a, 'FAIL: Hook must set restaurant_id claim';
  assert (v_hook_out -> 'claims' ->> 'dhaba_role') = 'owner', 'FAIL: Hook must set dhaba_role=owner claim';

  -- ── 3. Owner B creates Restaurant B + table B ───────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_b_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_res_b := public.create_restaurant_with_owner('Dhaba B', 'Owner B', '9999900002', 'GT Road', '');
  v_rest_b := (v_res_b ->> 'restaurant_id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_b_uid, 'role', 'authenticated', 'restaurant_id', v_rest_b)::text, true);
  insert into public.tables (restaurant_id, name, area, seats)
  values (v_rest_b, 'B-T1', 'Hall', 4)
  returning id into v_table_b;

  reset role;

  -- ── 4. Normal Owner A work succeeds ─────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_a_uid, 'role', 'authenticated', 'restaurant_id', v_rest_a)::text, true);
  set local role authenticated;

  update public.restaurants set name = 'Dhaba A Updated', upi_id = 'dhabaa@upi' where id = v_rest_a;

  insert into public.users (restaurant_id, auth_user_id, name, phone, role, pin_hash, active)
  values (v_rest_a, v_cashier_a_uid, 'Cashier A', '9999900003', 'cashier', repeat('a', 64), true)
  returning id into v_cashier_a_id;

  insert into public.tables (restaurant_id, name, area, seats) values (v_rest_a, 'A-T1', 'Hall', 4);

  -- ── 5. Self-upgrade (plan_id / trial_ends_at) MUST FAIL ─────────────────────
  v_raised := false;
  begin
    update public.restaurants set plan_id = 'hotel' where id = v_rest_a;
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%Only the server or platform admin can change plan_id%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: owner changed own plan_id';

  v_raised := false;
  begin
    update public.restaurants set trial_ends_at = now() + interval '365 days' where id = v_rest_a;
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%Only the server or platform admin can change trial_ends_at%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: owner changed own trial_ends_at';

  -- ── 6. Cross-restaurant access MUST FAIL ────────────────────────────────────
  select count(*) into v_count from public.restaurants where id = v_rest_b;
  assert v_count = 0, 'FAIL: Owner A could read Restaurant B';

  v_raised := false;
  begin
    insert into public.orders (restaurant_id, table_id, type, status)
    values (v_rest_a, v_table_b, 'dine_in', 'open');
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%Cross-tenant FK%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: Owner A inserted order referencing Restaurant B table';

  reset role;

  -- ── 7. Cashier role escalation & owner-only writes MUST FAIL ────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_a_uid, 'role', 'authenticated', 'restaurant_id', v_rest_a)::text, true);
  set local role authenticated;

  v_raised := false;
  v_count := -1;
  begin
    update public.users set role = 'owner' where id = v_cashier_a_id;
    get diagnostics v_count = row_count;
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%own role%' or sqlerrm like '%row-level security%' or sqlerrm like '%Only restaurant owner%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  -- Blocked either by trigger/RLS exception OR by RLS filtering out the row (0 rows updated)
  assert (v_raised or v_count = 0), 'FAIL: cashier escalated own role to owner';

  -- Double-check persisted role under reset role
  reset role;
  assert (select role from public.users where id = v_cashier_a_id) = 'cashier',
    'FAIL: cashier role in DB changed from cashier';
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_a_uid, 'role', 'authenticated', 'restaurant_id', v_rest_a)::text, true);
  set local role authenticated;

  update public.restaurants set name = 'Hacked' where id = v_rest_a;
  get diagnostics v_count = row_count;
  assert v_count = 0, 'FAIL: cashier updated restaurant settings';

  reset role;

  raise notice 'ALL SECURITY HARDENING SQL TESTS PASSED!';
end $$;

rollback;
