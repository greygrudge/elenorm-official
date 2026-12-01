<div align="center">

# ELENORM

**Official Storefront & Operations Admin Platform — Bangladesh**

[![Storefront](https://img.shields.io/badge/Storefront-www.elenormbd.shop-000000?style=flat-square)](https://www.elenormbd.shop)
[![Admin](https://img.shields.io/badge/Admin-admin.elenormbd.shop-000000?style=flat-square)](https://admin.elenormbd.shop)
[![Release](https://img.shields.io/badge/Release-v2.8.3-111111?style=flat-square)](https://github.com/greygrudge/elenorm-official/releases/tag/v2.8.3)
[![CI](https://github.com/greygrudge/elenorm-official/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/greygrudge/elenorm-official/actions/workflows/ci.yml)
[![Security Policy](https://img.shields.io/badge/Security-Policy-111111?style=flat-square)](./SECURITY.md)

</div>

---

Production e-commerce storefront and operations admin platform for **ELENORM** (`www.elenormbd.shop`), built on **TanStack Start (React 19 + Vite)**, **Supabase** (Postgres, Row Level Security, Auth), **Cloudflare R2** (`assets.elenormbd.shop`), and **Vercel**.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework & Routing** | TanStack Start, TanStack Router, TanStack Query, React 19, Vite |
| **UI & Styling** | Tailwind CSS v4, Radix UI primitives, Modular Appearance System |
| **Database & Auth** | Supabase Postgres with Row Level Security (RLS), RPCs & Auth |
| **Media & CDN** | Cloudflare R2 (`assets.elenormbd.shop`) |
| **Fulfillment & Messaging** | Pathao & Steadfast courier webhooks, Brevo & Resend email, Web Push |
| **Hosting & CI** | Vercel (`elenorm`) with isolated `admin.elenormbd.shop` routing + GitHub Actions |

---

## Repository Structure

| Path | Responsibility |
| :--- | :--- |
| `src/routes/` | File-based TanStack Router pages (Storefront, API routes & `_authenticated` Admin) |
| `src/components/ui/` | Token-driven UI primitives (`Button`, `Input`, `Card`, `Sheet`, `Dialog`, `BrandLoader`) |
| `src/components/admin/` | Pro Appearance Studio, Multi-Surface Live Preview & operations panels |
| `src/components/patterns/` | Reusable storefront and admin layout patterns (`PageHero`, `SectionHeader`) |
| `src/lib/appearance/` | Appearance registry (`classic`, `soft`, `astryx`, `uiverse`), CSS engine & sanitizer |
| `src/lib/*.functions.ts` | Typed TanStack Start server functions & Supabase queries |
| `src/styles/` | Scoped CSS layers (`uiverse-primitives.css`) |
| `supabase/migrations/` | Postgres schema, RLS policies, RPCs & `version_logs` releases |
| `scripts/` | Type, 17-point security, E2E & admin-domain audit scripts |

---

## Core Capabilities

- **Pro Appearance Studio:** Switchable presets (`Classic Monochrome` with `0px` radius / `Poppins` preserved as baseline, plus `Soft`, `Astryx`, and `Uiverse Studio`) with zero-FOUC SSR style injection, independent Light/Dark overrides, custom preset CRUD, 10-snapshot rollback history, and real-time WCAG AA/AAA contrast checks.
- **Host-Isolated Admin Portal:** Dedicated `admin.elenormbd.shop` routing, custom PWA manifest, and role-based permissions (`has_area_access`).
- **Bangladesh Commerce & Logistics:** Cash on Delivery checkout, live Pathao/Steadfast tracking & webhooks, and automated customer notifications.
- **Security Hardening:** Strict Supabase RLS, allow-list CSS sanitization (`src/lib/appearance/validate.ts`), sliding-window rate limiting, and canonical server-side pricing.

---

## Local Development & Verification

1. Copy `.env.example` to `.env` and populate your Supabase, Cloudflare R2, and courier keys.
2. Install dependencies and start the development server:

```bash
npm ci
npm run dev
```

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite + TanStack Start development server |
| `npm run build` | Build production client and server bundles |
| `npm run audit:types` | Run TypeScript compiler check (`tsc --noEmit`) |
| `node scripts/verify-security.mjs` | Run the 17-point penetration & security audit suite |
| `npm run audit` | Run typecheck, live system audit & admin-domain audit |

---

## Documentation

- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [License (Proprietary)](./LICENSE)
- [Project Snapshot](./PROJECT_SNAPSHOT.md)
- [Architecture & Docs](./docs/)
