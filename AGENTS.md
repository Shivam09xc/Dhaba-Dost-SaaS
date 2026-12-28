# AGENTS.md — Dhaba Dost Engineering Rules

Read `docs/blueprint.md` as the source of truth before making architectural changes.

## Stack
- React 19 + Vite + TypeScript (strict)
- Tailwind CSS v4
- Dexie (IndexedDB) for offline-first storage & idempotent sync queue
- Supabase (Postgres + Auth + RLS + Realtime) — abstracted via `src/lib/dataLayer.ts`
- Vitest for unit & repository tests
- Lucide React for icons (every icon MUST have a visible text label)

## Non-Negotiable Rules
1. Every business table has `restaurant_id` and RLS policies enforcing tenant isolation.
2. Store all money as integer **paise** (`100 paise = ₹1`). All bill maths lives in `src/lib/billing.ts` with tests.
3. Finalised bills are immutable; only cancel with a required reason and write to `audit_logs`.
4. Bill numbers are unique per Indian financial year (Apr–Mar), per device series (e.g. `A/26-27/00001`).
5. Client-generated UUIDs (`crypto.randomUUID()`) for offline-safe idempotent creation.
6. GST mode (`off` | `exclusive` | `inclusive`) and GST rate (bps / percent) come from restaurant settings, never hard-coded.
7. All UI strings go through `src/lib/i18n.ts` supporting Hindi (`hi`) and English (`en`).
8. No secret keys in frontend code. Validate inputs on the server (and client).
9. No AI slop UI: strictly follow the warm stone & deep orange (`#C2410C`) design tokens, `Noto Sans`, 48px+ touch targets, high contrast, minimal shadow, no gratuitous gradients or animations.
