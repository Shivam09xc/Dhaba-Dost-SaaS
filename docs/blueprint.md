# Dhaba Dost — System Design & Blueprint

Working name: **Dhaba Dost** · Version 1 · 27 December 2026

## Product Idea
Mobile-first billing and management app for small Indian dhabas and restaurants — affordable, runs in Hindi & English, and learnable in 10 minutes.
Core product is for dhabas/restaurants. Room booking ("hotel" part) is an optional add-on (Phase 8).

## 4 Design Rules
1. One bill completes in 3 to 4 taps.
2. Runs smoothly on budget Android phones and slow internet.
3. Billing never stops when internet is offline.
4. No extra hardware required. Thermal printer (58mm/80mm) is optional.

## Visual System
- Primary: Deep Orange `#C2410C` (hover `#9A3412`)
- Success: Green `#15803D`
- Danger: Red `#B91C1C`
- Warning: Amber `#B45309`
- Background: `#FAFAF9`
- Cards: `#FFFFFF`
- Border: `#E7E5E4`
- Text: `#1C1917` (muted `#57534E`)
- Font: `Noto Sans` (Devanagari + Latin), body 16px min, prices and totals large & bold with `tabular-nums`.
- 8px spacing grid, 12px rounded cards, light borders, minimal shadow, zero decorative animation.
- Touch targets >= 48px. Every icon has a text label. Status uses color + text.

## Core Modules (V1)
- **Login & Staff**: Owner, Cashier, Waiter, Kitchen roles + shared-device staff PIN login.
- **Menu**: Category, item (EN + HI name), Half/Full variants, Veg/Non-Veg, available toggle, quick North Indian template import.
- **Tables & Orders**: Table grid (Free, Occupied, Bill Pending), Parcel orders, item notes, order edit.
- **KOT / Kitchen**: Kitchen screen (New → Cooking → Ready), sound alert, KOT for newly added items only, cancel item with reason.
- **Billing & Payment**: GST off/on (CGST+SGST configurable from settings), discount with role limit, round-off, split payment, dynamic UPI QR (manual confirmation), Cash change calculator, Card, Udhaar (Khata), 58mm/80mm thermal print, WhatsApp share link.
- **Hisaab**: Daily & monthly sales, payment mode split, item-wise sales, expenses, day closing with cash difference, simple stock in/out with low stock alert, CSV export.
- **SaaS Plans**: Free (₹0), Basic (₹199), Pro (₹399), Hotel (₹699) per month, 14-day Pro trial.

## Non-Negotiable Technical Rules
1. Every business table has `restaurant_id` and Row Level Security (RLS). One restaurant can never read/write another's data.
2. Money is ALWAYS stored as integer **paise** (never floating point). All bill maths lives in one tested module (`src/lib/billing.ts`).
3. Finalised bills are immutable; cancel only with a reason, logged in `audit_logs`.
4. Bill numbers are unique per financial year with one series per device (e.g. `A/26-27/00001`).
5. Client-generated UUIDs so records created offline sync cleanly without duplicates.
6. GST rate and mode are restaurant settings, never hard-coded.
7. All UI text goes through i18n (Hindi and English).
8. Never put secret keys in frontend code. Validate input on the server.
9. Screens never call Supabase directly — always go through `src/lib/dataLayer.ts` (backed by Dexie offline DB + idempotent sync queue).
