-- Dhaba Dost — Real-RLS Verification for Insert-Only Sync Retries & Owner Bill Cancellation
-- Run inside Supabase SQL Editor. Entire test runs inside a rolled-back transaction.
-- Proves:
--   1. Duplicate INSERT ... ON CONFLICT (id) DO NOTHING succeeds under authenticated RLS
--      for bills, payments, audit_logs, and khata_entries (no forbidden UPDATE attempt!).
--   2. Explicit UPDATE by owner can cancel a bill (status = 'cancelled', cancel_reason).
--   3. Non-owner (waiter) cannot update a finalised bill under real RLS.

begin;

do $$
declare
  v_owner_uid uuid := '55555555-5555-4555-8555-555555555555';
  v_waiter_uid uuid := '66666666-6666-4666-8666-666666666666';
  v_res jsonb;
  v_rest_id uuid;
  v_order_id uuid := gen_random_uuid();
  v_bill_id uuid := gen_random_uuid();
  v_pay_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_khata_id uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_rows integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_res := public.create_restaurant_with_owner('RLS Sync Retry Dhaba', 'Owner', '9999922222', 'Jaipur', '');
  v_rest_id := (v_res ->> 'restaurant_id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated', 'restaurant_id', v_rest_id)::text, true);

  insert into public.orders (id, restaurant_id, type, status)
  values (v_order_id, v_rest_id, 'parcel', 'billed');

  insert into public.customers (id, restaurant_id, name, phone, balance_paise)
  values (v_cust_id, v_rest_id, 'Test Customer', '9999922223', 0);

  -- First insert + duplicate retry (ON CONFLICT DO NOTHING) for all 4 insert-only tables
  insert into public.bills (id, restaurant_id, order_id, financial_year, bill_no, subtotal_paise, total_paise, status)
  values (v_bill_id, v_rest_id, v_order_id, '26-27', 'A/26-27/00001', 10000, 10000, 'final')
  on conflict (id) do nothing;

  insert into public.bills (id, restaurant_id, order_id, financial_year, bill_no, subtotal_paise, total_paise, status)
  values (v_bill_id, v_rest_id, v_order_id, '26-27', 'A/26-27/00001', 10000, 10000, 'final')
  on conflict (id) do nothing;

  insert into public.payments (id, restaurant_id, bill_id, mode, amount_paise)
  values (v_pay_id, v_rest_id, v_bill_id, 'udhaar', 10000)
  on conflict (id) do nothing;

  insert into public.payments (id, restaurant_id, bill_id, mode, amount_paise)
  values (v_pay_id, v_rest_id, v_bill_id, 'udhaar', 10000)
  on conflict (id) do nothing;

  insert into public.khata_entries (id, restaurant_id, customer_id, type, amount_paise, note, bill_id)
  values (v_khata_id, v_rest_id, v_cust_id, 'debit', 10000, 'Bill A/26-27/00001', v_bill_id)
  on conflict (id) do nothing;

  insert into public.khata_entries (id, restaurant_id, customer_id, type, amount_paise, note, bill_id)
  values (v_khata_id, v_rest_id, v_cust_id, 'debit', 10000, 'Bill A/26-27/00001', v_bill_id)
  on conflict (id) do nothing;

  insert into public.audit_logs (id, restaurant_id, user_id, action, record_type, record_id, detail)
  values (v_audit_id, v_rest_id, v_owner_uid, 'create_bill', 'bill', v_bill_id, 'Initial')
  on conflict (id) do nothing;

  insert into public.audit_logs (id, restaurant_id, user_id, action, record_type, record_id, detail)
  values (v_audit_id, v_rest_id, v_owner_uid, 'create_bill', 'bill', v_bill_id, 'Initial')
  on conflict (id) do nothing;

  -- Verify explicit UPDATE by owner cancels the bill
  update public.bills
  set status = 'cancelled', cancel_reason = 'Wrong table'
  where id = v_bill_id and restaurant_id = v_rest_id;
  get diagnostics v_rows = row_count;
  assert v_rows = 1, 'FAIL: Owner could not cancel bill via explicit UPDATE';

  -- Verify waiter CANNOT update a bill under real RLS
  insert into public.users (restaurant_id, auth_user_id, name, phone, role, pin_hash, active)
  values (v_rest_id, v_waiter_uid, 'Waiter', '9999922224', 'waiter', repeat('c', 64), true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_waiter_uid, 'role', 'authenticated', 'restaurant_id', v_rest_id)::text, true);
  update public.bills set cancel_reason = 'Tampered' where id = v_bill_id;
  get diagnostics v_rows = row_count;
  assert v_rows = 0, 'FAIL: Waiter tampered with bill under RLS';

  reset role;
  raise notice 'ALL REAL-RLS SYNC RETRY TESTS PASSED!';
end $$;

rollback;
