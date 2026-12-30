# Dhaba Dost — Complete Deployment Guide (Simple Hinglish)

Yeh guide bilkul beginner-friendly hai. Hum **Supabase** (database + auth + edge functions) aur **Netlify** (2 alag sites: **Main POS App** aur **Super Admin Panel**) par Dhaba Dost live karenge.

> **Safety Rules:**
> - Kabhi bhi `service_role` key, database password, ya Dodo/API secret **chat mein paste mat karo** aur **Git mein commit mat karo**.
> - Frontend (Netlify) mein sirf **public** variables jayenge (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, support/billing public config).
> - Koi error aaye to **wahi ruk jao**. Kabhi bhi database reset ya delete mat karo.

---

## Step 1 — Pre-Check (Local + GitHub)

### Kya kar rahe hain
Check karte hain ki latest code pulled hai, koi `.env` file Git mein tracked nahi hai, saare checks (`typecheck`, `tests`, dono `build`) pass ho rahe hain, GitHub CI green hai, aur `npm audit` clean hai.

### Exact commands (PowerShell, project root mein)
```powershell
git pull origin main
git ls-files | Select-String "\.env$"
npm run typecheck
npm test
npm run build
Push-Location "admin"; npm run typecheck; npm run build; Pop-Location
npm audit --omit=dev
Push-Location "admin"; npm audit --omit=dev; Pop-Location
```

### Kya dikhna chahiye
- `git ls-files | Select-String "\.env$"` → **khali output** (koi `.env` tracked nahi).
- `typecheck` → bina kisi error ke exit `0`.
- `npm test` → saare test files green (**15/15 files, 120/120 tests passed**).
- Dono builds (`dist/` aur `admin/dist/`) success.
- GitHub repo → **Actions** tab → latest **CI** run green tick ✅.
- `npm audit --omit=dev` → **0 vulnerabilities** dono apps mein.

### Common errors & fixes
- **`git pull` conflict:** pehle `git status` dekho aur uncommitted changes commit/stash karo.
- **`.env` git mein dikh rahi ho:** turant `git rm --cached .env` chalao aur Supabase keys rotate karo.
- **Dev-only audit warnings (`vitest`/`jsdom`):** yeh sirf local testing tools ke hain, production bundle mein nahi jaate. `npm audit fix --force` **mat** chalana (breaking upgrade hai).

---

## Step 2 — Code Prep (`VITE_ENABLE_DODO` + `.env.example`)

### Kya kar rahe hain
- `"Pay with Dodo (TEST MODE)"` button ko `VITE_ENABLE_DODO` flag ke peeche hide karte hain (default `false`), taaki live users ko sirf ready payment option dikhe.
- `.env.example` mein saare public variables list karte hain:
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_BILLING_UPI_ID`, `VITE_BILLING_PAYEE_NAME`, `VITE_SUPPORT_PHONE`, `VITE_DEMO_MODE`, `VITE_ENABLE_DODO`.

### Exact commands
*(Code change approve hone ke baad)*
```powershell
npm run typecheck
npm test
npm run build
git add .env.example src/lib/appConfig.ts src/pages/OnboardingPage.tsx
git commit -m "Gate Dodo checkout behind VITE_ENABLE_DODO and finalize .env.example"
git push origin main
```

### Kya dikhna chahiye
- Default (`VITE_ENABLE_DODO=false`) par Onboarding mein Dodo button **hidden** rahega.
- `.env.example` mein saare 7 public variable names dikhenge (bina kisi real secret ke).

### Common errors & fixes
- **Button abhi bhi dikh raha hai:** check karo local `.env` mein `VITE_ENABLE_DODO=true` to nahi hai; change karne ke baad dev server restart karo.

---

## Step 3 — Supabase CLI Setup, Backup, Migrations & `admin-action`

### Kya kar rahe hain
Apna local repo Supabase project se link karte hain, pending migrations dekhte hain, backup lete hain (agar data hai), migrations push karte hain, aur **sirf `admin-action`** edge function deploy karte hain (Dodo aur Razorpay functions abhi deploy **nahi** karne).

### Exact commands
```powershell
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase db push --dry-run
# Agar live data hai to pehle backup lo (Supabase Dashboard > Database > Backups, ya pg_dump):
npx supabase db push
npx supabase functions deploy admin-action
```

### Kya dikhna chahiye
- `db push --dry-run` mein sirf pending migrations (`0001`–`0016` mein se jo abhi run nahi hui hain) dikhengi.
- `db push` ke baad: `Finished supabase db push.`
- `functions deploy admin-action` ke baad: `Deployed Function admin-action`.

### Common errors & fixes
- **`policy already exists` / `relation already exists`:** woh migration pehle hi Dashboard SQL Editor se run ho chuki hogi. **Database reset mat karo** — migration status `npx supabase migration list` se check karke confirm karo.
- **Docker not running (agar local DB error aaye):** `db push` remote project par chalta hai; `--linked` flag use karo.
- **Wrong password error:** Supabase Dashboard → **Project Settings → Database** se apna DB password verify karo (chat mein kabhi paste mat karo).

---

## Step 4 — Supabase Dashboard Configuration

### Kya kar rahe hain
Auth hooks, Email OTP ke liye custom SMTP, Google Login, aur URLs configure karte hain.

### Exact clicks (Supabase Dashboard)
1. **Custom Access Token Hook:**
   - **Authentication → Hooks (Beta)** → **Customize Access Token (JWT) Claims** → **Enable**
   - Postgres Function select karo: **`public.custom_access_token_hook`** → **Save**.
2. **Custom SMTP (Email OTP ke liye zaroori):**
   - **Authentication → Email → SMTP Settings** → **Enable Custom SMTP**
   - Apne SMTP provider (Resend / Brevo / Zoho / Gmail App Password) ki host, port, username, password aur sender email dalo → **Save**.
3. **Google Login:**
   - **Authentication → Sign In / Providers → Google** → **Enable**
   - Google Cloud Console ke **OAuth Client ID** aur **Client Secret** paste karo.
   - Authorized Redirect URI Google Cloud mein Supabase ka callback URL rakho:
     `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
4. **Site URL & Redirect URLs:**
   - **Authentication → URL Configuration**
   - Abhi local testing ke liye `http://localhost:5173` rakho (Step 7 mein dono live Netlify URLs add karenge).

### Kya dikhna chahiye
- Hook **Enabled** dikhega (`public.custom_access_token_hook`).
- Google provider **Enabled** dikhega.
- SMTP save karne par bina error success toast aayega.

### Common errors & fixes
- **OTP email nahi aa raha:** Supabase built-in email rate limit bahut kam hota hai (sirf ~3–4/hour). Custom SMTP lagane ke baad reliability 100% ho jati hai.
- **`redirect_uri_mismatch` on Google login:** Google Cloud Console mein exact `https://<PROJECT_REF>.supabase.co/auth/v1/callback` copy-paste karo.

---

## Step 5 — Netlify Main Site (POS App)

### Kya kar rahe hain
Main Dhaba Dost app (`/` root folder) ko Netlify par deploy karte hain.

### Exact clicks (Netlify Dashboard)
1. **Add new site → Import an existing project → GitHub** → `Dhaba-Dost-SaaS` select karo.
2. **Build settings:**
   - **Base directory:** *(khali chhodo / root)*
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
3. **Environment variables** (**Site configuration → Environment variables → Add a variable**):
   - `VITE_SUPABASE_URL` = `https://<YOUR_PROJECT_REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = *(apni public anon/publishable key)*
   - `VITE_BILLING_UPI_ID` = *(apni asli UPI ID jahan subscription payment chahiye)*
   - `VITE_BILLING_PAYEE_NAME` = *(apna business/payee naam)*
   - `VITE_SUPPORT_PHONE` = `917974292642`
   - `VITE_DEMO_MODE` = `false`
   - `VITE_ENABLE_DODO` = `false`
4. **Deploy site** click karo.

### Kya dikhna chahiye
- Deploy log green hoga (`Site is live`).
- `https://<site-name>.netlify.app/login`, `/pricing`, `/contact` seedha open honge (no 404 — `public/_redirects` SPA fallback handle karta hai).

### Common errors & fixes
- **Refresh karne par 404:** check karo `public/_redirects` mein `/* /index.html 200` maujood hai.
- **Env variable change ka effect nahi:** Netlify mein env var change ke baad **Deploys → Trigger deploy → Clear cache and deploy site** zaroori hota hai.

---

## Step 6 — Netlify Admin Site (`admin/`) + First `super_admin`

### Kya kar rahe hain
Super Admin panel (`admin/` folder) ko **ek alag Netlify site** par deploy karte hain aur pehla `super_admin` SQL se banate hain.

### Exact clicks (Netlify Dashboard)
1. **Add new site → Import an existing project → GitHub** → same repo `Dhaba-Dost-SaaS`.
2. **Build settings:**
   - **Base directory:** `admin`
   - **Build command:** `npm run build`
   - **Publish directory:** `dist` *(Netlify base directory `admin` ke relative leta hai → `admin/dist`)*
3. **Environment variables:**
   - `VITE_SUPABASE_URL` = `https://<YOUR_PROJECT_REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = *(same public anon/publishable key — kabhi `service_role` nahi!)*
4. **Deploy site** click karo.
5. **First `super_admin` banao** (**Supabase Dashboard → SQL Editor → New query**):
   ```sql
   insert into public.platform_admins (auth_user_id, email, name, role, active)
   select id, email, coalesce(raw_user_meta_data->>'full_name', email), 'super_admin', true
   from auth.users
   where lower(email) = lower('YOUR_ADMIN_EMAIL@gmail.com')
   on conflict (auth_user_id) do update
   set role = 'super_admin', active = true, updated_at = now();
   ```

### Kya dikhna chahiye
- Admin live URL kholne par login screen aayegi.
- Apne `super_admin` account se login karne par live Supabase data (Dashboard, Leads, Customers, Payments, Plans, Audit Log, Admins) dikhega.

### Common errors & fixes
- **`Access denied: ... is not an active platform admin`:** upar wala SQL apne exact login email se run karo (`Authentication → Users` mein email verify karo).
- **Build fails with `Cannot find module`:** Base directory exact `admin` set hai na? Check karo aur **Clear cache and deploy site**.

---

## Step 7 — Live Redirect URLs & `admin-action` CORS Check

### Kya kar rahe hain
Dono live Netlify URLs (aur custom domain agar ho) ko Supabase Redirect URLs mein add karte hain aur verify karte hain ki `admin-action` Edge Function live Admin site se bina CORS error ke chal raha hai.

### Exact clicks
1. **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://<YOUR_MAIN_NETLIFY_URL>`
   - **Redirect URLs** mein add karo:
     - `https://<YOUR_MAIN_NETLIFY_URL>/**`
     - `https://<YOUR_ADMIN_NETLIFY_URL>/**`
   - **Save** click karo.
2. Admin live site par login karke ek harmless action test karo (e.g. kisi test lead ka note update karo ya Refresh check karo) aur browser DevTools (`F12 → Network`) mein confirm karo ki `admin-action` ko `200` mil raha hai (koi CORS error nahi).

### Common errors & fixes
- **Google login ke baad `localhost:5173` par redirect ho raha hai:** Site URL ko apne live Netlify URL se replace karke **Save** karo.
- **CORS error on `admin-action`:** confirm karo ki latest `admin-action` deployed hai (`OPTIONS` preflight returns `204` with `access-control-allow-origin`).

---

## Step 8 — Live End-to-End Test Checklist (Phone + Desktop)

Har item ek-ek karke test karo aur tick ✅ lagao:

- [ ] **Signup & Onboarding:** naye account se Google/OTP signup → profile + 4-digit Owner PIN → restaurant create hota hai (no 400 error).
- [ ] **PIN Login:** logout karke apne 4-digit Owner PIN se dubara login hota hai.
- [ ] **Menu & Tables:** category/item add karo, table add karo.
- [ ] **Order → KOT → Bill:** table order lo, KOT bhejo, bill banao (`A/26-27/00001`).
- [ ] **Udhaar & Cancel:** udhaar/split bill banao → balance badhta hai → reason ke saath cancel karo → balance wapas ghatta hai + audit log dikhta hai.
- [ ] **Offline Bill → Sync:** phone ka internet band karo → 1 bill banao → internet on karo → Sync button green aur pending count `0`.
- [ ] **Restore on 2nd Phone:** doosre phone par same owner email se login karo → saara data (menu, bills, khata) restore hota hai.
- [ ] **Contact Form (`/contact`):** logged-out aur logged-in dono states mein message submit karo → success dikhega (aur `contact_messages` mein save hoga).
- [ ] **WhatsApp Button:** landing footer aur `/contact` ka WhatsApp button **`https://wa.me/917974292642`** kholta hai exact prefilled message ke saath.
- [ ] **Subscription Plan QR (Phone Scan):** **pay mat karna!** Sirf PhonePe/GPay se plan QR scan karke screen par **apna sahi payee name aur UPI ID** confirm karo.
- [ ] **Admin Panel (`admin/`):** live admin URL se pending UTR approve/reject (test row) aur role check (`viewer` read-only) verify karo.
