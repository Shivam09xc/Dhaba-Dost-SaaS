# Dhaba Dost — Subscription Control System

Additive SaaS billing, entitlement, and platform-admin control plane. Existing tenant POS tables from `0001_initial_schema.sql` are untouched.

## Core Principles

1. **Integer paise only** — All subscription and payment amounts are stored as `BIGINT` paise (`₹199 = 19900`).
2. **Never delete restaurant data** — Expired, cancelled, or suspended tenants move to `read_only` mode; historical bills, orders, menu, and khata stay intact.
3. **Single source of truth for entitlement** — Postgres `public.get_entitlement(p_restaurant_id)` and its offline TypeScript mirror in `src/lib/entitlement.ts`.
4. **Immutable audit trail** — `admin_audit_logs` is append-only; a Postgres trigger blocks all `UPDATE` and `DELETE` operations.
5. **No secrets in frontend** — `RAZORPAY_WEBHOOK_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` live exclusively in Supabase Edge Function env vars.

## Status & Lifecycle Flow

```text
trial (14d default)
  ├── payment captured ──────────────────► active
  └── valid_till elapsed ────────────────► read_only (data preserved)

active
  ├── renewal payment failed ────────────► past_due (7-day grace period)
  │     ├── payment captured ────────────► active
  │     └── 7 days elapsed ──────────────► read_only
  ├── cancelled by owner/admin ──────────► cancelled (access until valid_till, then read_only)
  └── suspended by platform admin ───────► suspended (immediate read_only)

free_grant (time-bound admin override)
  └── active while revoked_at IS NULL AND starts_at <= now < ends_at
        (overrides paid/trial/read_only, but NOT suspended)
```

## Entitlement Priority (`get_entitlement`)

Evaluated strictly in this order:

1. **`suspended`** — `subscriptions.status = 'suspended'` → `read_only: true`
2. **Active `free_grant`** — non-revoked grant with `starts_at <= now < ends_at` → grant's `plan_id`, `read_only: false`
3. **Paid subscription** —
   - `active` (when `valid_till` is null or `> now`) → `read_only: false`
   - `past_due` within 7-day grace (`coalesce(past_due_since, updated_at) + 7 days > now`) → `read_only: false`
   - `cancelled` before `valid_till` (`valid_till > now`) → `read_only: false`
4. **`trial`** — `subscriptions.status = 'trial'` with `valid_till > now` (or fallback to `restaurants.trial_ends_at > now` if no subscription row exists) → `read_only: false`
5. **`read_only`** — fallback when none of the above apply → `plan_id: 'free'`, `read_only: true`

Return shape (`jsonb`):

```json
{
  "status": "active",
  "plan_id": "pro",
  "source": "paid",
  "days_left": 24,
  "valid_till": "2027-01-20T00:00:00.000Z",
  "read_only": false,
  "limits": { "tables": 40, "staff": 15, "devices": 4 }
}
```

## Schema (8 Tables in `0002_subscription_control.sql`)

| Table | Purpose | Restaurant Owner Access |
|---|---|---|
| `plans` | Plan catalog & pricing in paise (`free` ₹0, `basic` ₹199, `pro` ₹399, `hotel` ₹699) | Read active plans |
| `subscriptions` | Current subscription state per restaurant (1:1) | Read own row only |
| `subscription_events` | Lifecycle event log (`razorpay_webhook`, `admin`, `system`) | None (admin only) |
| `saas_payments` | Razorpay and manual SaaS payment records in paise | Read own rows only |
| `free_grants` | Time-bound complimentary plan overrides | None (admin only) |
| `platform_admins` | Authorized internal operators checked via `is_platform_admin()` | None (admin only) |
| `webhook_events` | Idempotency ledger keyed by unique `event_id` | None (admin read / service write) |
| `admin_audit_logs` | Append-only audit trail (trigger blocks `UPDATE`/`DELETE`) | None (admin read / append only) |

## Edge Functions

### `razorpay-webhook` (`supabase/functions/razorpay-webhook/index.ts`)
- Verifies `x-razorpay-signature` header using HMAC-SHA256 against raw request body and `RAZORPAY_WEBHOOK_SECRET` (constant-time compare).
- Deduplicates events via unique `webhook_events.event_id`.
- Handles `subscription.activated`, `subscription.charged`, `payment.captured`, `payment.failed`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`.
- Updates `saas_payments`, `subscriptions`, and appends to `subscription_events`.
- Always returns `200` on already-processed duplicate events to stop unnecessary retries.

### `admin-action` (`supabase/functions/admin-action/index.ts`)
- Authenticates caller JWT via Supabase Auth and verifies an active row in `platform_admins`.
- Requires a non-empty `reason` string on every mutating action.
- Supported actions: `grant_free`, `extend_trial`, `change_plan`, `cancel`, `reactivate`, `suspend`, `manual_payment`, `update_plan`.
- Writes `before_state` / `after_state` snapshot to append-only `admin_audit_logs` and emits `subscription_events` where applicable.

## Offline Caching (`src/lib/entitlement.ts`)

The owner app caches the latest resolved entitlement in `localStorage` with an explicit `expires_at` timestamp (default 24h TTL). `readCachedEntitlement` returns `null` when missing, corrupted, or expired so the app fails safely back to server refresh or conservative handling.
