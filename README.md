# ELENORM — Official Storefront & Admin Platform

[![Storefront](https://img.shields.io/badge/Storefront-www.elenormbd.shop-000000?style=flat-square)](https://www.elenormbd.shop)
[![Admin](https://img.shields.io/badge/Admin-admin.elenormbd.shop-000000?style=flat-square)](https://admin.elenormbd.shop)
[![CI](https://img.shields.io/github/actions/workflow/status/greygrudge/elenorm-official/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/greygrudge/elenorm-official/actions)
[![Security Policy](https://img.shields.io/badge/Security-Policy-111111?style=flat-square)](./SECURITY.md)

Production e-commerce storefront and operations admin platform for **ELENORM** (Bangladesh), built on **TanStack Start (React 19 + Vite)**, **Supabase** (Postgres, Row Level Security, Auth), **Cloudflare R2** (`assets.elenormbd.shop`), and **Vercel**.

---

## Architecture Overview

```text
src/
├── routes/              # File-based TanStack Router pages (Storefront, API & _authenticated Admin)
├── components/
│   ├── ui/              # Token-driven UI primitives (Button, Input, Card, Sheet, Dialog, BrandLoader)
│   ├── admin/           # Pro Appearance Studio, Multi-Surface Preview & operations panels
│   └── patterns/        # Reusable storefront & admin layout patterns (PageHero, SectionHeader)
├── lib/
│   ├── appearance/      # Theme registry (classic, soft, astryx, uiverse), CSS engine & validator
│   └── *.functions.ts   # Typed TanStack Start server functions & Supabase queries
└── styles/              # Modular CSS layers (uiverse-primitives.css)
supabase/migrations/     # Postgres schema, RLS policies, RPCs & version_logs
scripts/                 # Automated type, security (17-point suite), E2E & admin-domain audits
```

---

## Key Capabilities

- **Switchable Appearance Studio:** Supports `Classic Monochrome` (`0px` radius, `Poppins`, monochrome baseline), `Soft`, `Astryx`, and `Uiverse Studio` with zero-FOUC SSR style injection, independent Light/Dark overrides, custom preset CRUD, 10-snapshot rollback history, and WCAG AA/AAA contrast checking.
- **Host-Isolated Admin Portal:** Dedicated `admin.elenormbd.shop` routing and PWA manifest with role-based access control (`has_area_access`).
- **Bangladesh Commerce & Fulfillment:** Cash on Delivery checkout, Pathao & Steadfast courier integrations/webhooks, Brevo & Resend transactional email, and Web Push alerts.
- **Hardened Security:** Strict Supabase RLS, allow-list CSS override sanitization (`src/lib/appearance/validate.ts`), sliding-window rate limiting, and canonical server-side pricing.

---

## Local Setup & Scripts

1. Copy `.env.example` to `.env` and configure your Supabase, R2, and courier environment variables.
2. Install dependencies and run the dev server:

```bash
npm ci
npm run dev
```

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite + TanStack Start dev server |
| `npm run build` | Build production bundle |
| `npm run audit:types` | Run TypeScript compiler check (`tsc --noEmit`) |
| `node scripts/verify-security.mjs` | Run 17-point penetration & security test suite |
| `npm run audit` | Run typecheck, live system audit & admin-domain audit |

---

## Documentation

- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [Project Snapshot](./PROJECT_SNAPSHOT.md)
- [Architecture & Docs](./docs/)
