-- Fix 42501: grant SELECT on public.subscriptions and public.plans to authenticated
-- Row Level Security remains strictly enforced (owners can read only their own subscription row
-- and active plans; zero client INSERT/UPDATE/DELETE granted).
-- Additive migration — does NOT modify 0001–0010.

grant select on public.subscriptions to authenticated;
grant select on public.plans to authenticated;
