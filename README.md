# ELENORM — Official Storefront & Admin Platform

[![Production](https://img.shields.io/badge/Storefront-elenormbd.shop-black?style=flat-square)](https://www.elenormbd.shop)
[![Admin](https://img.shields.io/badge/Admin-admin.elenormbd.shop-black?style=flat-square)](https://admin.elenormbd.shop)
[![CI](https://img.shields.io/github/actions/workflow/status/greygrudge/elenorm-official/ci.yml?branch=main&style=flat-square)](https://github.com/greygrudge/elenorm-official/actions)

Production e-commerce storefront and operations admin platform for **ELENORM** (Bangladesh), built on **TanStack Start (React 19 + Vite)**, **Supabase** (Postgres, Row Level Security, Auth), **Cloudflare R2** (`assets.elenormbd.shop`), and **Vercel**.

---

## Tech Stack

- **Framework & Routing:** TanStack Start + TanStack Router + TanStack Query (`src/routes/`)
- **UI & Styling:** Tailwind CSS v4 + Radix UI primitives + switchable Appearance System (`classic`, `soft`, `astryx`, `uiverse`) in `src/lib/appearance/`
- **Backend & Database:** Supabase Postgres with strict RLS, RPCs, and server functions (`src/lib/*.functions.ts`, `supabase/migrations/`)
- **Media & CDN:** Cloudflare R2 (`assets.elenormbd.shop`)
- **Fulfillment & Messaging:** Pathao & Steadfast courier webhooks, Brevo/Resend email, Web Push notifications
- **Deployment:** Vercel (`elenorm`) with dedicated `admin.elenormbd.shop` host isolation

---

## Key Scripts

```bash
npm run dev                  # Start local Vite dev server
npm run build                # Build production bundle
npm run audit:types          # TypeScript typecheck (tsc --noEmit)
node scripts/verify-security.mjs  # Run 17-point penetration & security suite
npm run audit                # Full type, system, and admin-domain audit
```

---

## Repository Conventions

- **Design Baseline:** `classic` theme tokens (`#000000` / `#ffffff`, `Poppins`, `0px` radius) remain preserved as the switchable baseline.
- **Database Migrations:** Local migration filenames in `supabase/migrations/` must match the exact UTC version timestamp recorded in `supabase_migrations.schema_migrations`.
- **Version Log:** Significant changes append a semantic release entry to `public.version_logs`.
