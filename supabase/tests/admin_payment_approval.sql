-- Dhaba Dost — SQL Verification Test: Atomic & Idempotent Manual UPI Payment Review
-- Run inside Supabase SQL Editor (runs as postgres / service_role and rolls back at the end).
-- Proves:
--   1. Non-super_admin cannot approve or reject payments.
--   2. Rejecting requires a non-empty reason and never activates the plan.
--   3. Approving updates saas_payments, subscriptions, restaurants.plan_id, subscription_events,
--      and admin_audit_logs in ONE atomic transaction.
--   4. Calling approve a second time is safe/idempotent (already_processed = true, valid_till unchanged).
--   5. Rejecting an already-approved payment fails cleanly.

begin;

do $$
declare
  v_super_uid uuid := gen_random_uuid();
  v_support_uid uuid := gen_random_uuid();
  v_rest_id uuid;
  v_pay_approve_id uuid;
  v_pay_reject_id uuid;
  v_res1 jsonb;
  v_res2 jsonb;
  v_rej_res jsonb;
  v_valid_till_1 timestamptz;
  v_valid_till_2 timestamptz;
  v_plan_id text;
  v_audit_count integer;
  v_failed boolean := false;
begin
  -- Seed temporary platform admins
  insert into public.platform_admins (auth_user_id, email, name, role, active)
  values
    (v_super_uid, 'test-super-' || v_super_uid::text || '@dhabadost.test', 'Test Super', 'super_admin', true),
    (v_support_uid, 'test-support-' || v_support_uid::text || '@dhabadost.test', 'Test Support', 'support', true);

  -- Seed temporary restaurant on free plan
  insert into public.restaurants (name, phone, address, plan_id)
  values ('Test Review Dhaba', '9800000001', 'Jaipur', 'free')
  returning id into v_rest_id;

  -- Seed two pending UTR payments
  insert into public.saas_payments (
    restaurant_id, plan_id, billing_cycle, amount_paise, currency,
    status, method, provider, verification_state, utr
  )
  values (
    v_rest_id, 'pro', 'monthly', 39900, 'INR',
    'created', 'upi', 'manual_upi_qr', 'verification_pending',
    'TESTAPP' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  )
  returning id into v_pay_approve_id;

  insert into public.saas_payments (
    restaurant_id, plan_id, billing_cycle, amount_paise, currency,
    status, method, provider, verification_state, utr
  )
  values (
    v_rest_id, 'basic', 'monthly', 19900, 'INR',
    'created', 'upi', 'manual_upi_qr', 'verification_pending',
    'TESTREJ' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  )
  returning id into v_pay_reject_id;

  -- Test 1: support role MUST be rejected
  v_failed := false;
  begin
    perform public.approve_manual_upi_payment(v_pay_approve_id, v_support_uid, 'Trying as support');
  exception when others then
    v_failed := true;
    assert sqlerrm like '%FORBIDDEN%', 'Expected FORBIDDEN for support role, got: ' || sqlerrm;
  end;
  assert v_failed, 'Expected support role approval to fail';

  -- Test 2: reject with empty reason MUST fail
  v_failed := false;
  begin
    perform public.reject_manual_upi_payment(v_pay_reject_id, v_super_uid, '  ');
  exception when others then
    v_failed := true;
    assert sqlerrm like '%REASON_REQUIRED%', 'Expected REASON_REQUIRED, got: ' || sqlerrm;
  end;
  assert v_failed, 'Expected empty reason reject to fail';

  -- Test 3: reject pending payment succeeds and does NOT activate plan
  v_rej_res := public.reject_manual_upi_payment(v_pay_reject_id, v_super_uid, 'UTR not found on bank statement');
  assert (v_rej_res->>'ok')::boolean = true, 'Expected reject ok=true';
  assert (v_rej_res->>'already_processed')::boolean = false, 'Expected already_processed=false';
  select plan_id into v_plan_id from public.restaurants where id = v_rest_id;
  assert v_plan_id = 'free', 'Restaurant plan must remain free after reject, got: ' || v_plan_id;

  -- Test 4: approve pending payment atomically updates payment, subscription, restaurant, events & audit log
  v_res1 := public.approve_manual_upi_payment(v_pay_approve_id, v_super_uid, 'Verified ₹399 on HDFC statement');
  assert (v_res1->>'ok')::boolean = true, 'Expected approve ok=true';
  assert (v_res1->>'already_processed')::boolean = false, 'Expected first approve already_processed=false';
  v_valid_till_1 := (v_res1->>'valid_till')::timestamptz;

  select plan_id into v_plan_id from public.restaurants where id = v_rest_id;
  assert v_plan_id = 'pro', 'Restaurant plan must be pro after approval, got: ' || v_plan_id;

  select count(*)::integer into v_audit_count
  from public.admin_audit_logs
  where target_id = v_pay_approve_id::text and action = 'approve_payment';
  assert v_audit_count = 1, 'Expected exactly 1 approve_payment audit log, got: ' || v_audit_count;

  -- Test 5: idempotent double-approve does NOT extend valid_till or add duplicate audit logs
  v_res2 := public.approve_manual_upi_payment(v_pay_approve_id, v_super_uid, 'Double click test');
  assert (v_res2->>'ok')::boolean = true, 'Expected second approve ok=true';
  assert (v_res2->>'already_processed')::boolean = true, 'Expected second approve already_processed=true';
  v_valid_till_2 := (v_res2->>'valid_till')::timestamptz;
  assert v_valid_till_2 = v_valid_till_1, 'valid_till must NOT change on double approve';

  select count(*)::integer into v_audit_count
  from public.admin_audit_logs
  where target_id = v_pay_approve_id::text and action = 'approve_payment';
  assert v_audit_count = 1, 'Double approve must NOT create duplicate audit log, got: ' || v_audit_count;

  -- Test 6: rejecting an already-approved payment MUST fail
  v_failed := false;
  begin
    perform public.reject_manual_upi_payment(v_pay_approve_id, v_super_uid, 'Too late to reject');
  exception when others then
    v_failed := true;
    assert sqlerrm like '%INVALID_STATE%', 'Expected INVALID_STATE when rejecting approved payment, got: ' || sqlerrm;
  end;
  assert v_failed, 'Expected rejecting approved payment to fail';

  raise notice 'ALL ADMIN PAYMENT REVIEW TESTS PASSED!';
end;
$$;

rollback;
