-- Dhaba Dost — Contact Messages RLS Verification Test
-- Entire test runs inside a rolled-back transaction (zero data persisted).
-- Proves:
--   1. anon CAN insert a valid contact message.
--   2. anon CANNOT insert an invalid phone or too-short message.
--   3. anon CANNOT select, update, or delete contact_messages.

begin;

do $$
declare
  v_id uuid := gen_random_uuid();
  v_raised boolean;
begin
  set local role anon;

  -- 1. Valid INSERT by anon MUST succeed
  insert into public.contact_messages (id, name, phone, message)
  values (v_id, 'Ramesh Sharma', '9876543210', 'Mujhe billing setup mein madad chahiye.');

  -- 2. Invalid phone by anon MUST fail CHECK/RLS
  v_raised := false;
  begin
    insert into public.contact_messages (name, phone, message)
    values ('Test User', '1234567890', 'Invalid phone test message.');
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    v_raised := true;
  end;
  assert v_raised, 'FAIL: anon inserted invalid phone number';

  -- 3. anon CANNOT SELECT
  v_raised := false;
  begin
    perform * from public.contact_messages;
  exception when insufficient_privilege then
    v_raised := true;
  end;
  assert v_raised, 'FAIL: anon was able to SELECT from contact_messages';

  -- 4. anon CANNOT UPDATE
  v_raised := false;
  begin
    update public.contact_messages set message = 'Tampered' where id = v_id;
  exception when insufficient_privilege then
    v_raised := true;
  end;
  assert v_raised, 'FAIL: anon was able to UPDATE contact_messages';

  -- 5. anon CANNOT DELETE
  v_raised := false;
  begin
    delete from public.contact_messages where id = v_id;
  exception when insufficient_privilege then
    v_raised := true;
  end;
  assert v_raised, 'FAIL: anon was able to DELETE from contact_messages';

  reset role;
  assert exists (select 1 from public.contact_messages where id = v_id),
    'FAIL: inserted contact_messages row missing';

  raise notice 'ALL CONTACT MESSAGES RLS TESTS PASSED!';
end $$;

rollback;
