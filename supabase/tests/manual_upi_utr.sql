-- Dhaba Dost — SQL Verification Test for Manual UPI UTR Submission RPC
-- Entire script runs inside a rolled-back transaction (zero data persisted).
-- Uses boolean `v_raised` and always re-raises `FAIL:%` so failures can never be swallowed.

begin;

do $$
declare
  v_owner_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_cashier_uid uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_rest_res jsonb;
  v_rest_id uuid;
  v_pay_res jsonb;
  v_plan_before text;
  v_sub_status_before text;
  v_plan_after text;
  v_sub_status_after text;
  v_raised boolean;
begin
  -- 1. Create restaurant + owner
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_rest_res := public.create_restaurant_with_owner('UTR Test Dhaba', 'Owner Test', '9999911111', 'Jaipur', '');
  v_rest_id := (v_rest_res ->> 'restaurant_id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated', 'restaurant_id', v_rest_id)::text, true);

  select plan_id into v_plan_before from public.restaurants where id = v_rest_id;
  select status into v_sub_status_before from public.subscriptions where restaurant_id = v_rest_id;

  -- 2. Submit valid UTR for Pro monthly (server takes 39900 paise from public.plans)
  v_pay_res := public.submit_manual_upi_payment('pro', 'monthly', 'abc123456789', 'Ref test');
  assert (v_pay_res ->> 'amount_paise')::bigint = 39900, 'FAIL: Amount must come from public.plans (39900 paise)';
  assert (v_pay_res ->> 'status') = 'created', 'FAIL: Status must be created';
  assert (v_pay_res ->> 'verification_state') = 'verification_pending', 'FAIL: verification_state must be verification_pending';
  assert (v_pay_res ->> 'utr') = 'ABC123456789', 'FAIL: UTR must be uppercased & trimmed';

  -- 3. Plan MUST NOT be activated by UTR submission
  select plan_id into v_plan_after from public.restaurants where id = v_rest_id;
  select status into v_sub_status_after from public.subscriptions where restaurant_id = v_rest_id;
  assert v_plan_after = v_plan_before, 'FAIL: UTR submission must never change restaurants.plan_id';
  assert v_sub_status_after = v_sub_status_before, 'FAIL: UTR submission must never change subscriptions.status';

  -- 4. Duplicate UTR (different casing) MUST FAIL
  v_raised := false;
  begin
    perform public.submit_manual_upi_payment('pro', 'monthly', 'ABC123456789', 'Dup test');
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%DUPLICATE_UTR%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: Duplicate UTR was accepted';

  -- 5. Cashier cannot submit payment
  insert into public.users (restaurant_id, auth_user_id, name, phone, role, pin_hash, active)
  values (v_rest_id, v_cashier_uid, 'Cashier Test', '9999911112', 'cashier', repeat('b', 64), true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_uid, 'role', 'authenticated', 'restaurant_id', v_rest_id)::text, true);
  v_raised := false;
  begin
    perform public.submit_manual_upi_payment('basic', 'monthly', 'XYZ987654321', 'Cashier try');
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm like '%OWNER_REQUIRED%' then
      v_raised := true;
    else
      raise;
    end if;
  end;
  assert v_raised, 'FAIL: Cashier submitted subscription payment';

  reset role;
  raise notice 'ALL MANUAL UPI UTR SQL TESTS PASSED!';
end $$;

rollback;
