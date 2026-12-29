<div align="center">

<img src="docs/assets/banner.svg" alt="Dhaba Dost SaaS — Animated Hero Banner" width="100%" />

<br/>

[![React 19](https://img.shields.io/badge/React-19-C2410C?style=for-the-badge&logo=react&logoColor=white)](https://react.dev)
[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-1C1917?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-EA580C?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Offline First](https://img.shields.io/badge/Offline--First-Dexie_IndexedDB-15803D?style=for-the-badge&logo=indexeddb&logoColor=white)](https://dexie.org)
[![Supabase RLS](https://img.shields.io/badge/Supabase-Postgres_+_RLS-1C1917?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![Tests](https://img.shields.io/badge/Vitest-103%2F103_Passing-15803D?style=for-the-badge&logo=vitest&logoColor=white)](https://vitest.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-B45309?style=for-the-badge)](LICENSE)

<br/>

**Mobile-first, offline-first, bilingual (हिंदी + English) billing, kitchen KOT, UPI QR, khata & SaaS subscription management built for Indian dhabas and small restaurants.**

[📸 Screenshots](#-live-screenshots) · [🧠 Deep Architecture Analysis](#-deep-architecture-analysis) · [🛡️ Security & RBAC](#️-security--rbac-matrix) · [⚡ Quick Start](#-quick-start-local) · [🚀 Free Deploy Guide](docs/DEPLOY_FREE.md)

</div>

---

## 🎯 Product Vision & 4 Design Rules

Most restaurant POS software is expensive, English-only, breaks when highway internet drops, and forces hardware purchases. **Dhaba Dost** is engineered around four strict rules:

1. **3–4 taps per bill** — fast enough for peak Friday-night rush hour.
2. **Budget Android & slow 3G friendly** — code-split Vite bundle, minimal runtime overhead.
3. **Never stops offline** — every write commits to local IndexedDB first (`Dexie`) and syncs idempotently when back online.
4. **Zero mandatory hardware** — share bills straight via WhatsApp, or optionally print on **58mm / 80mm thermal printers**.

<div align="center">
  <img src="docs/assets/workflow.svg" alt="Dhaba Dost Order-to-Hisaab Animated Workflow" width="100%" />
</div>

---

## 📸 Live Screenshots

### Desktop Experience

| Landing & Pricing Page (`/pricing`) | POS Home Dashboard (`/`) |
| :---: | :---: |
| <img src="docs/screenshots/pricing-desktop.png" alt="Landing and Pricing Page" width="100%" /> | <img src="docs/screenshots/home-desktop.png" alt="POS Home Dashboard" width="100%" /> |
| *Kinetic hero, interactive live Mini-POS, scrollable tour, dynamic spotlight, Monthly/Yearly toggle & UPI QR checkout.* | *Live KPIs, low-stock & pending-sync alert banners, one-tap New Order / New Parcel & recent bills.* |

| Owner Google/OTP & Staff PIN Login (`/login`) | Standalone Super Admin Panel (`admin/`) |
| :---: | :---: |
| <img src="docs/screenshots/login-desktop.png" alt="Login Screen" width="100%" /> | <img src="docs/screenshots/admin-desktop.png" alt="Super Admin Dashboard" width="100%" /> |
| *Shared-device 4-digit PIN pad + Owner Continue with Google / Email OTP + First-login profile & Privacy consent.* | *Separate control app for Subscriptions, Leads CRM, Plans, Payments CSV, Append-only Audit Log & Platform Admins.* |

### Mobile-First POS (`360px` Verified)

<div align="center">

| Kitchen Display System (KDS) | Mobile Responsive Layout |
| :---: | :---: |
| <img src="docs/screenshots/kitchen-mobile.png" alt="Kitchen Display Mobile" width="290" /> | <img src="docs/screenshots/app-preview-mobile.png" alt="Mobile App Preview" width="290" /> |
| *Live ticking KOT timer, status tabs (`सभी`, `नया`, `बन रहा है`, `तैयार`), sound alert & one-tap status advance.* | *Clean 48px+ touch targets, crisp warm-stone `#FAFAF9` cards & bottom nav bar.* |

</div>

---

## 🧠 Deep Architecture Analysis

**Dhaba Dost SaaS** is structured as **two decoupled React 19 + Vite apps** sharing one **multi-tenant Supabase Postgres** backend:

```mermaid
flowchart TB
    subgraph Client["Dhaba Dost POS PWA (Root App)"]
        UI["React 19 + Tailwind v4 UI<br/>(HI/EN i18n · Code-Split Routes)"]
        DL["Single Data Layer<br/>(src/lib/dataLayer.ts)"]
        Math["Pure Integer-Paise Billing<br/>(src/lib/billing.ts)"]
        Dexie[("Dexie IndexedDB<br/>Offline-First DB + Sync Queue")]
        Mapper["Strict Column Mapper<br/>(src/lib/syncMapper.ts)"]
    end

    subgraph Admin["Super Admin App (admin/)"]
        AUI["Dashboard · Leads · Customers<br/>Plans · Payments · Audit · Admins"]
    end

    subgraph Cloud["Supabase (Shared Multi-Tenant Backend)"]
        Auth["Supabase Auth<br/>Google OAuth · Email OTP · TOTP 2FA"]
        PG[("Postgres + Row Level Security<br/>restaurant_id Isolation")]
        RPC["Server Functions<br/>get_entitlement · Role Triggers"]
        Edge["Edge Functions<br/>dodo-create-checkout · dodo-webhook"]
    end

    UI --> Math
    UI --> DL
    DL <--> Dexie
    Dexie --> Mapper
    Mapper -->|HTTPS Idempotent Upsert| PG
    UI -.->|Owner Sign-In| Auth
    AUI -->|Mandatory 2FA| Auth
    AUI --> PG
    PG --> RPC
    Edge --> PG
```

### Key Architectural Decisions

| Layer | Design Choice | Why It Matters |
| :--- | :--- | :--- |
| **Money Math** | Integer **paise** (`100 paise = ₹1`) in `src/lib/billing.ts` | Eliminates floating-point rounding drift (`0.1 + 0.2 ≠ 0.3`). |
| **Bill Immutability** | Postgres trigger blocks `DELETE`; cancel only with reason → `audit_logs` | Protects GST audit integrity and prevents silent cashier tampering. |
| **Offline Collisions** | Client UUIDs + per-device Indian FY bill series (`A/26-27/00001`) | Multiple devices can bill offline without duplicate bill numbers. |
| **Database Safety** | `db.dining_tables` (avoids Dexie reserved `db.tables` property) | Guarantees zero runtime shadowing errors in IndexedDB. |
| **Sync Decoupling** | UI screens never call Supabase directly — always via `dataLayer.ts` | Keeps offline-first queue, retries, and column mapping in one place. |
| **3G Performance** | `React.lazy` + `Suspense` route code-splitting | Keeps Framer Motion (`82 kB` gzip) completely off the POS cold load. |
| **Payment Abstraction** | `PaymentProvider` interface (`LocalUpiQrProvider`) | Lets you swap or add webhook gateways (e.g. Dodo Payments) cleanly. |
| **Entitlement Source** | Single `get_entitlement(restaurant_id)` priority resolver + offline cache | Priority: `suspended` → `free_grant` → `paid` (7-day grace) → `trial` → `read_only`. Data is never deleted. |

---

## ✨ Feature Breakdown

### Core POS App (`/`)
- **Authentication & Onboarding**: Google OAuth (primary), Email OTP (backup), shared-device Staff PIN pad (hashed PIN + 5-attempt lockout), draft-persisted first-login profile with Privacy consent, and **5-Step Setup Wizard** (*Choose Plan → Dhaba Details & GST → Menu Template → Tables → Done & Staff Roles*).
- **Tables & Ordering**: Area-grouped sorted table grid (`Free`, `Occupied`, `Bill Pending`), Parcel orders, Half/Full variants, Veg/Non-Veg FSSAI marks, item notes, desktop shortcuts (`F2` search, `Ctrl+Enter` bill).
- **Kitchen Display (KDS)**: Real-time KOT cards (newly added items only), ticking elapsed timers, optional Web Audio chime, one-tap `New → Cooking → Ready → Served`.
- **Billing & Payments**: Configurable GST (`off` / `exclusive` / `inclusive`, rate in bps), discount with cashier cap, round-off, **Cash change calculator**, **on-device exact-amount UPI QR** with manual `"Paisa mila"` confirmation metadata (`reference_id`, `confirmed_by`, `confirmed_at`), **Split Cash + UPI**, **Udhaar (Khata)**, **58mm / 80mm thermal print**, **unpaid bill QR print**, and **WhatsApp receipt share**.
- **Hisaab & Operations**: Daily/monthly sales KPIs, payment mode split, item-wise sales, expenses, **Day Closing cash tally + WhatsApp summary**, simple stock in/out with **low-stock alerts**, and CSV export.
- **Public Pages**: High-energy bilingual `/pricing` Landing Page (Framer Motion scroll parallax, interactive live Mini-POS playground, 3D tilt tour cards, cursor spotlight), `/payment-status` receipt screen, `/privacy`, and `/terms`.

### Standalone Super Admin App (`admin/`)
- **Dashboard**: Active Paid, Trial, Free Grants, Expiring Soon, Cancelled/Read-only, MRR, and Recent Audit feed.
- **Leads CRM**: Track signups (`Signed up → Viewed plans → Payment pending → Paid → Expired`), search, status/source filters, last login, editable follow-up date, notes, WhatsApp link, CSV export.
- **Customer Detail**: Plan, days left, `get_entitlement` badge, timeline, payment history, and reason-required actions (**Grant Free Membership, Extend Trial, Change Plan, Cancel immediate/period-end, Reactivate, Suspend, Manual UPI Payment**).
- **Plans, Payments & Immutable Audit Log**: Edit prices in integer paise, filter Razorpay/Manual UPI payments with CSV export, and review append-only logs (`UPDATE` & `DELETE` blocked by Postgres trigger).
- **Platform Admins**: `Super Admin` / `Support` / `Viewer` roles, invite by existing or new email, mandatory TOTP 2FA indicator, and **last Super Admin protection**.

---

## 🛡️ Security & RBAC Matrix

### Platform Roles (`admin_audit_logs` enforced)
| Capability | Super Admin | Support | Viewer |
| :--- | :---: | :---: | :---: |
| View Dashboard, Leads, Customers, Payments | ✅ | ✅ | ✅ |
| Update Lead Notes, Status & Follow-up | ✅ | ✅ | ❌ |
| Grant Free / Cancel / Suspend / Edit Plans | ✅ | ❌ | ❌ |
| Assign / Change / Remove Platform Roles | ✅ | ❌ | ❌ |
| Mandatory Authenticator App 2FA (TOTP) | ✅ (Locked ON) | ✅ (Locked ON) | ✅ (Locked ON) |

### Dhaba Roles (Strict `restaurant_id` RLS Isolation)
| Action | Owner | Cashier | Waiter | Kitchen |
| :--- | :---: | :---: | :---: | :---: |
| Take Orders & Parcel | ✅ | ✅ | ✅ | ❌ |
| Update KOT Status | ✅ | ✅ | View | ✅ |
| Generate Bills & Collect Payment | ✅ | ✅ | ❌ | ❌ |
| Cancel Bill (with reason) / Discount Limit | ✅ | Up to limit | ❌ | ❌ |
| Menu, Reports, Staff & UPI Settings | ✅ | ❌ | ❌ | ❌ |

> **Built-in Guards:** Users can never change or escalate their own role · Dhaba owners can never assign platform roles · The **last active Super Admin** and **last active Owner** cannot be deleted or demoted (enforced in both UI and Postgres triggers).

---

## 💰 Pricing Plans

| Plan | Monthly | Yearly (2 mo free) | Target | Highlights |
| :--- | :---: | :---: | :--- | :--- |
| **Free** | ₹0 | ₹0 | Chhoti tapri | 1 user, 30 bills/day, basic report |
| **Basic** | ₹199 | ₹1,990 | Dhaba | 3 users, unlimited bills, KOT & Khata |
| **Pro** | ₹399 | ₹3,990 | Busy restaurant | 10 users, stock, expenses, day closing & CSV |
| **Hotel** | ₹699 | ₹6,990 | Rooms wale | Everything in Pro + room module add-on |

---

## 🗂️ Repository Structure

```text
Dhaba-Dost-SaaS/
├── src/                        # Main Dhaba Dost POS PWA + Landing Page
│   ├── components/             # AppShell, Primitives, PrintReceiptModal, LandingEffects, ScreenLockOverlay
│   ├── lib/                    # billing, billNumber, db, dataLayer, paymentProvider, rbac, screenLock, entitlement, syncMapper, i18n
│   │   └── __tests__/          # 6 Vitest test suites (76 passing tests)
│   ├── pages/                  # Landing, Login, Onboarding, Home, Tables, Order, Payment, Kitchen, Bills, Menu, Reports, More, Legal
│   └── store/                  # Zustand session/preferences store
├── admin/                      # Standalone Super Admin Control Panel (React + Vite + Tailwind v4)
│   └── src/pages/              # Dashboard, Leads, Customers, CustomerDetail, Plans, Payments, AuditLog, Admins
├── supabase/
│   ├── migrations/             # Additive, idempotent SQL migrations (0001 → 0013)
│   ├── tests/                  # SQL verification tests (security, manual UPI, admin approval)
│   └── functions/              # Edge Functions (admin-action, dodo-create-checkout, dodo-webhook; razorpay-webhook disabled)
└── docs/
    ├── blueprint.md            # Source of truth product & system blueprint
    ├── subscription.md         # Subscription control architecture
    ├── DEPLOY_FREE.md          # Free Cloudflare Pages + custom domain deploy guide
    ├── assets/                 # Animated gradient SVGs (banner.svg, workflow.svg)
    └── screenshots/            # Real live desktop & mobile screenshots
```

---

## ⚡ Quick Start (Local)

### Prerequisites
- Node.js `v20+` (tested on `v24.13.0`)
- Supabase account (optional for local offline-only testing)

### 1. Run Main Dhaba Dost App
```bash
npm install
cp .env.example .env   # Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (public publishable key only)
npm run dev            # Opens http://127.0.0.1:5173
```
**Demo Mode (Opt-in):** Set `VITE_DEMO_MODE=true` in `.env` (or `localStorage.setItem('dd_demo_mode', 'true')`) to seed sample data and demo PINs (Owner `1234` · Cashier `2222` · Waiter `3333` · Kitchen `4444`). Real mode starts clean with a unique UUID and Owner login.

### 2. Run Super Admin Panel (`admin/`)
```bash
cd admin
npm install
cp .env.example .env   # Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (publishable key only)
npm run dev            # Opens http://127.0.0.1:5174
```

### 3. Run Checks & Tests
```bash
npm run typecheck      # Strict TypeScript check
npm test               # 103/103 unit, RBAC, sync, webhook & PBKDF2 PIN tests
npm run build          # Code-split production build (dist/)
```

---

## 🧪 Test Suite Status

| Test File | Coverage | Status |
| :--- | :--- | :---: |
| `billing.test.ts` | GST off/exclusive/inclusive, odd-paisa split, discounts, round-off, UPI/WhatsApp URLs | ✅ 25/25 |
| `authRolesLeads.test.ts` | Platform/Dhaba RBAC, wrong PIN lockout, removed user, cross-tenant block, last admin/owner guards | ✅ 17/17 |
| `paymentProvider.test.ts` | UPI ID/payee validation, integer paise formatting, unique alphanumeric `tr`, owner-only audit log | ✅ 12/12 |
| `entitlement.test.ts` | Priority order, free grant expiry, 7-day grace period, offline cache TTL | ✅ 12/12 |
| `dataLayer.test.ts` | FY boundary, tenant isolation, 20 offline bills, cancel udhaar reversal, atomic counters, double-tap races, exact payment sums | ✅ 12/12 |
| `syncComplete.test.ts` | Migration 0013 columns, parent→child flush order, backoff, unconfigured safety, UUID migration | ✅ 6/6 |
| `adminPermissions.test.ts` | Server-side admin role matrix (`viewer` / `support` / legacy `admin` / `super_admin`) | ✅ 5/5 |
| `dodoWebhook.test.ts` | Sample Dodo payloads, failed-webhook retry, amount/currency check, `current_period_start` | ✅ 4/4 |
| `manualUpiPayment.test.ts` | UTR normalization, validation & duplicate Hindi/English error mapping | ✅ 4/4 |
| `pinHash.test.ts` | Per-user salted PBKDF2 hashing, legacy SHA-256 detection & auto-upgrade on login | ✅ 3/3 |
| `syncMapper.test.ts` | Local Dexie → Postgres column mapping & `dining_tables` → `tables` mapping | ✅ 3/3 |
| **Total** | **All Core Logic, Sync, Payment & Security Suites** | **✅ 103/103** |

---

## 🚀 Deploy Free on Your Own Domain

Want to host both **`yourdomain.com`** and **`admin.yourdomain.com`** with **free SSL and unlimited bandwidth**?

👉 **Follow the complete step-by-step Hinglish guide:** **[docs/DEPLOY_FREE.md](docs/DEPLOY_FREE.md)**

---

<div align="center">
  <p>Built with ❤️ for Indian Dhabas &amp; Small Restaurants · <b>Dhaba Dost SaaS</b></p>
  <p><sub><a href="docs/blueprint.md">Blueprint</a> · <a href="docs/subscription.md">Subscription Design</a> · <a href="docs/DEPLOY_FREE.md">Free Deploy Guide</a> · <a href="LICENSE">MIT License</a></sub></p>
</div>
