-- Dhaba Dost — Public Contact Messages Table (Insert-Only for anon & authenticated)
-- Additive & idempotent. Does NOT edit existing migrations (0001–0015).

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  message text not null check (char_length(trim(message)) between 5 and 1000),
  created_at timestamptz not null default now()
);

alter table public.contact_messages enable row level security;

-- Lock down privileges: anon & authenticated may ONLY INSERT (no read, update, or delete)
revoke all on public.contact_messages from public, anon, authenticated;
grant insert on public.contact_messages to anon, authenticated;
grant select on public.contact_messages to service_role;

drop policy if exists "contact_messages_insert_public" on public.contact_messages;
create policy "contact_messages_insert_public" on public.contact_messages
  for insert
  to anon, authenticated
  with check (
    char_length(trim(name)) between 2 and 80
    and phone ~ '^[6-9][0-9]{9}$'
    and char_length(trim(message)) between 5 and 1000
  );

drop policy if exists "contact_messages_select_platform_admin" on public.contact_messages;
create policy "contact_messages_select_platform_admin" on public.contact_messages
  for select
  to authenticated
  using (public.is_platform_admin());
