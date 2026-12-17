# ROYAL STAY HOTEL — Unified Supabase Platform

**Tagline:** *"Your Comfort, Our Royal Hospitality."*

Two connected React + Tailwind applications use the same Supabase project per environment. Development and production must use separate projects, credentials, and deployment targets:

1. **`client/`** — Internal Receptionist, Housekeeping, Accounting & Admin Management System (18 modules + Online Booking Requests & Website CMS)
2. **`customer-website/`** — Public Customer Commercial Booking Website (14 routes/sections reading live availability, rates, facilities, gallery, and booking tracking directly from Supabase)
3. **`supabase/`** — Reproducible PostgreSQL migrations (`202612110001`–`202612110008`), `seed.sql`, 5 Deno Edge Functions, and deploy scripts
4. **`migration/`** — Archival snapshots, ObjectId → UUID migration scripts (`export-and-backup.mjs`, `migrate-to-supabase.mjs`, `migrate-staff-auth.mjs`), and live test harness (`run-supabase-tests.mjs`)

---

## Local Development

### 1. Environment Variables
Existing `client/.env.local` and `customer-website/.env.local` are ignored local files and must not be overwritten as part of development setup. They may contain production configuration. For development, copy each committed example to `.env.development.local` and fill it with the **RoyalStay-Development** project URL and publishable key:

```powershell
Copy-Item client/.env.development.example client/.env.development.local
Copy-Item customer-website/.env.development.example customer-website/.env.development.local
```

The development URL must be the project origin only; do not append `/rest/v1`. Vite loads `.env.development.local` for `npm run dev`. Both applications must use the same development project. The app clients refuse to start against the known production project in development mode.

The expected browser-safe variables are:

```env
VITE_SUPABASE_URL=https://<development-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
VITE_SUPABASE_DEV_PROJECT_REF=<development-project-ref>
```
Never place `SUPABASE_SERVICE_ROLE_KEY`, database passwords, CLI access tokens, or payment secrets in frontend `.env` files.

### 2. Run Frontends
```powershell
# Terminal 1: Receptionist Management Portal (http://localhost:5173)
cd client
npm run dev

# Terminal 2: Commercial Customer Website (http://localhost:5174)
cd customer-website
npm run dev
```

---

## Development Supabase Setup

The Supabase CLI must be authenticated locally with access to the development project. Do not paste database passwords, service-role keys, or CLI tokens into chat or frontend files.

1. Set `SUPABASE_DEV_PROJECT_REF` to the verified development project ID in the PowerShell session. The database script rejects the known production reference, links only the explicit development reference, verifies the linked target, and runs a dry-run first:
   ```powershell
   npx --yes supabase login
   $env:SUPABASE_DEV_PROJECT_REF = "<development-project-ref>"
   .\supabase\apply-dev-migrations.ps1
   ```
2. Review migration output before applying. Migration `202612110008` still requires a concurrency-safe pending-inventory fix and must not be applied until that review is complete. After review, set `SUPABASE_CONFIRM_DEV_PROJECT_REF` to the same development reference and run the script with `-Apply`.
3. Use synthetic seed data only. Do not run archival export/import scripts or migrate live customers, bookings, payments, or staff identities into development.
4. Deploy the repository's five Edge Functions only to the explicit development reference:
   ```powershell
   .\supabase\deploy-functions.ps1
   ```
   The deploy script no longer disables JWT verification for every function. Configure optional Razorpay test credentials and email provider credentials directly in the development project's function secrets; never reuse production secrets.
5. The Supabase verification script reads `client/.env.development.local`, requires a matching `SUPABASE_TEST_PROJECT_REF`, and refuses the known production project. Its service-role mutation fixture remains separately opt-in.

The legacy `server/` directory remains a separate local/legacy backend and is not the Supabase database. Do not use it as the source of development customer or financial fixtures.

---

## Keyboard Shortcuts (Receptionist Portal)
- `Ctrl + N` — New Booking
- `Ctrl + F` — Global Guest / Booking / Room Search
- `Ctrl + P` — Billing & Invoices
