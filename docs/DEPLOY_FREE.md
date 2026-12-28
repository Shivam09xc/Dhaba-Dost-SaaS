# 🚀 Free Custom-Domain Deployment Guide — Dhaba Dost SaaS

Is guide se aap **Dhaba Dost POS App** aur **Super Admin Panel (`admin/`)** dono ko **100% FREE** mein **Cloudflare Pages** par apne custom domain (e.g. `dhabadost.in` aur `admin.dhabadost.in`) ke saath deploy kar sakte ho — unlimited bandwidth aur free HTTPS/SSL ke saath!

---

## Architecture (Deploy hone ke baad)

| App | Domain | Folder | Build Command | Output Dir |
| :--- | :--- | :--- | :--- | :--- |
| **Dhaba Dost POS + Landing Page** | `https://yourdomain.com` | `/` (root) | `npm run build` | `dist` |
| **Super Admin Control Panel** | `https://admin.yourdomain.com` | `admin` | `npm run build` | `dist` |
| **Database + Auth + RLS** | Supabase Cloud (Free Tier) | `supabase/migrations/` | SQL Editor | Postgres |

---

## Step 1: Supabase Database Ready Karo (5 min)

1. Apna [Supabase Dashboard](https://supabase.com/dashboard) kholo → project select karo.
2. **SQL Editor → + New query** mein ye migrations **order mein** run karo (sab safe aur idempotent hain):
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_subscription_control.sql`
   3. `supabase/migrations/0004_manual_upi_verification.sql`
   4. `supabase/migrations/0005_auth_leads_roles.sql`
   5. `supabase/migrations/0006_leads_grants_and_self_update.sql`
3. Har query par **`Success. No rows returned`** aana chahiye.
4. **Database Settings** mein jakar apna DB password rotate kar lena agar kahin share hua ho.

---

## Step 2: Apna Domain Cloudflare par Connect Karo (5 min — FREE)

1. [Cloudflare](https://dash.cloudflare.com/) par free account banao.
2. **Add a site** → apna domain name daalo (e.g. `dhabadost.in`) → **Free Plan** select karo.
3. Cloudflare aapko **2 Nameservers** dega.
4. Apne domain registrar (GoDaddy / Namecheap / Hostinger / BigRock) mein jakar purane nameservers hata kar Cloudflare ke 2 nameservers save kar do.
5. 5–15 minute mein status **Active** ho jayega.

---

## Step 3: Main App Deploy Karo (`yourdomain.com`)

1. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Apna GitHub repo **`Shivam09xc/Dhaba-Dost-SaaS`** select karo.
3. Build settings bharao:
   - **Project name:** `dhaba-dost`
   - **Production branch:** `main`
   - **Framework preset:** `Vite`
   - **Root directory:** *(blank chhodo)*
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. **Environment variables** (Production) mein add karo:
   ```env
   VITE_SUPABASE_URL=https://twkhuwadeljyfnsqlzkq.supabase.co
   VITE_SUPABASE_ANON_KEY=<aapka_public_publishable_key>
   VITE_SUPPORT_PHONE=91XXXXXXXXXX
   VITE_BILLING_UPI_ID=yourupi@bank
   VITE_BILLING_PAYEE_NAME=Dhaba Dost
   ```
   > **Security:** Kabhi bhi `service_role` key, DB password, ya Dodo secret key frontend `VITE_*` variables mein mat dalna!
5. **Save and Deploy** dabao! (1–2 minute mein live ho jayega.)
6. Live hone ke baad → **Custom domains → Set up a custom domain** → `yourdomain.com` add karo (aur optional `www.yourdomain.com`). Cloudflare automatic SSL laga dega!

---

## Step 4: Super Admin Panel Deploy Karo (`admin.yourdomain.com`)

1. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Same repo **`Shivam09xc/Dhaba-Dost-SaaS`** select karo.
3. Build settings bharao:
   - **Project name:** `dhaba-dost-admin`
   - **Production branch:** `main`
   - **Framework preset:** `Vite`
   - **Root directory:** `admin`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. **Save and Deploy** dabao.
5. **Custom domains → Set up a custom domain** → `admin.yourdomain.com` add karo.

---

## Step 5: SPA Routing Fix (`_redirects`)

Kyunki React Router client-side routes (`/pricing`, `/login`, `/tables`, `/kitchen`, `/privacy`, etc.) use karta hai, isliye **`public/_redirects`** file already repo mein add kar di hai:
```txt
/*    /index.html   200
```
Isse koi bhi page refresh karne par **404 nahi aayega**!

---

## Step 6: Production Google OAuth & Supabase URLs Update Karo (3 min)

1. **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://yourdomain.com`
   - **Redirect URLs** mein add karo:
     ```
     https://yourdomain.com/**
     https://admin.yourdomain.com/**
     http://127.0.0.1:5173/**
     ```
2. **Google Cloud Console → Credentials → OAuth client ID**:
   - Check karo **Authorized redirect URIs** mein ye exact URL ho:
     ```
     https://twkhuwadeljyfnsqlzkq.supabase.co/auth/v1/callback
     ```
   - **OAuth consent screen** ko **Testing** se **Publish app** kar dena taaki koi bhi dhaba owner Google se login kar sake!

---

## Step 7: Optional — Automated Billing (Dodo Payments Edge Functions)

Manual UPI QR + UTR flow bina kisi extra setup ke kaam karta hai. Agar automated recurring billing chahiye:
```bash
supabase functions deploy dodo-create-checkout
supabase functions deploy dodo-webhook
supabase secrets set DODO_PAYMENTS_API_KEY=dodo_test_... DODO_PAYMENTS_WEBHOOK_KEY=whsec_... DODO_PAYMENTS_ENVIRONMENT=test_mode
```
Webhook URL Dodo dashboard mein set karo:
`https://twkhuwadeljyfnsqlzkq.supabase.co/functions/v1/dodo-webhook`

---

## Step 8: Go-Live Checklist ✅

- [ ] `https://yourdomain.com/pricing` khul raha hai aur refresh par 404 nahi aata.
- [ ] Google Login → First-login Profile Save → 5-Step Setup Wizard (Plan → Details → Menu → Tables → Done) smooth chal raha hai.
- [ ] `https://admin.yourdomain.com` par Leads & Customers sahi dikh rahe hain.
- [ ] Phone ko **Airplane mode** mein daal kar bill banao → net chalu karo → koi data lose nahi hona chahiye.
- [ ] Asli **58mm / 80mm thermal printer** par ek test bill print karke dekho.
- [ ] Apne **CA** se restaurant GST setting (`off` / `5%` / `18%`) confirm kara lo.
- [ ] 2–3 asli dhabon par 2 hafte ka free pilot chalao!

**Auto-Deploy Magic:** Ab jab bhi aap GitHub par `git push` karoge, Cloudflare Pages **automatically** nayi site build aur live kar dega! 🎉
