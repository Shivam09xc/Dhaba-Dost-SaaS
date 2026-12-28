-- Fix 403 (42501: permission denied for table leads) on Supabase Postgres
-- Additive, idempotent migration.

grant usage on schema public to authenticated;
grant select, insert, update on public.leads to authenticated;
grant select, insert, update on public.user_locks to authenticated;

-- Allow authenticated user to read their own lead row (needed for upsert on_conflict)
drop policy if exists "leads_self_select" on public.leads;
create policy "leads_self_select" on public.leads
  for select
  to authenticated
  using (auth_user_id = auth.uid());

-- Allow authenticated user to insert their own initial lead row (only signed_up)
drop policy if exists "leads_self_insert" on public.leads;
create policy "leads_self_insert" on public.leads
  for insert
  to authenticated
  with check (auth_user_id = auth.uid() and status = 'signed_up');

-- Allow authenticated user to update their own basic profile details (cannot self-mark paid)
drop policy if exists "leads_self_update" on public.leads;
create policy "leads_self_update" on public.leads
  for update
  to authenticated
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid() and status in ('signed_up', 'viewed_plans', 'payment_pending'));
