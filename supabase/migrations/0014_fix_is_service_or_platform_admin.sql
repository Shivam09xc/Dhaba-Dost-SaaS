-- Dhaba Dost — Fix public.is_service_or_platform_admin() Security Bypass
-- Additive & idempotent. Does NOT edit existing migrations (0001–0013).
--
-- BUG FIXED:
--   0007_security_hardening.sql defined is_service_or_platform_admin() as SECURITY DEFINER
--   with `or current_user in ('postgres', 'supabase_admin')`.
--   Because a SECURITY DEFINER function owned by postgres ALWAYS has current_user = 'postgres',
--   it returned TRUE for EVERY authenticated caller — silently bypassing
--   protect_restaurant_billing_fields() and protect_user_role_self_escalation() triggers!
--
-- FIX:
--   Remove the current_user check completely. Allow ONLY:
--     1. Empty/null request.jwt.claims (direct SQL Editor / internal DB maintenance), OR
--     2. request.jwt.claims ->> 'role' = 'service_role', OR
--     3. An active row in public.platform_admins matching auth.uid().

create or replace function public.is_service_or_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    nullif(trim(coalesce(current_setting('request.jwt.claims', true), '')), '') is null
    or coalesce(
      nullif(trim(coalesce(current_setting('request.jwt.claims', true), '')), '')::jsonb ->> 'role',
      ''
    ) = 'service_role'
    or exists (
      select 1
      from public.platform_admins pa
      where pa.auth_user_id = auth.uid()
        and pa.active = true
    );
$$;
