-- Additive migration: Manual UPI QR plan payment verification flow
-- Does NOT delete existing data or modify earlier migrations.

alter table public.saas_payments
  add column if not exists provider text not null default 'manual_upi_qr',
  add column if not exists verification_state text not null default 'verification_pending',
  add column if not exists utr text,
  add column if not exists currency text not null default 'INR',
  add column if not exists review_reason text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid;

-- Normalize check constraint cleanly for manual UPI QR verification states
alter table public.saas_payments
  drop constraint if exists saas_payments_verification_state_check;

alter table public.saas_payments
  add constraint saas_payments_verification_state_check
  check (verification_state in (
    'pending',
    'verification_pending',
    'provisional',
    'confirmed',
    'approved',
    'manual_review',
    'rejected',
    'revoked'
  ));

-- Prevent duplicate UTR reuse across plan payments
create unique index if not exists idx_saas_payments_utr_unique
  on public.saas_payments (utr)
  where utr is not null and length(trim(utr)) > 0;
