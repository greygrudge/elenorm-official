---
name: website-auditor
description: Specialized automated auditing skill for the ELENORM e-commerce platform. Use when auditing site performance, Core Web Vitals, Supabase RLS policies, courier webhook idempotency, SEO metadata, and Vercel production health.
---

# ELENORM Website Auditor Skill

This skill provides an automated, zero-cost auditing protocol for the ELENORM e-commerce application.

## 1. Quick Audit Commands

Run any of the following commands in the terminal:

- `npm run audit`: Runs complete zero-trust audit (TypeScript + runtime secrets + Supabase REST + Cloudflare R2 + production routes + analytics).
- `npm run audit:types`: Verifies zero TypeScript compilation regressions (`tsc --noEmit`).
- `npm run audit:system`: Executes live health checks across Supabase DB, R2 CDN, live endpoints, and webhooks.
- `npm run build:analyze`: Builds production bundle and emits visual treemap audit to `dist/bundle-analysis.html`.

## 2. Mandatory Audit Checkpoints

Whenever performing a system audit, verify the following 6 pillars:

1. **Storefront Performance & CWV**:
   - Check LCP (Largest Contentful Paint) <= 2.5s.
   - Verify Poppins fonts are preloaded in `src/routes/__root.tsx`.
   - Ensure `@vercel/speed-insights` and `@vercel/analytics` are reporting live.

2. **Security & Access Control (RBAC)**:
   - Verify admin routes (`/_authenticated/admin/*`) require `is_staff` RPC.
   - Verify RLS policies are active on `orders`, `profiles`, `return_requests`, and `api_keys`.

3. **Storage & Media Pipeline**:
   - Verify uploads go to Cloudflare R2 bucket (`assets.elenormbd.shop`), never Supabase storage for global assets.
   - Enforce 5MB limit and MIME type validation (`image/jpeg`, `image/png`, `image/webp`).

4. **Courier & Logistics Parity**:
   - Verify Pathao webhook at `/api/public/webhooks/pathao`.
   - Verify Steadfast webhook at `/api/public/webhooks/steadfast`.
   - Confirm constant-time secret comparison and idempotent restock safeguards.

5. **Storefront <-> Database Sync**:
   - Cart additions must validate against actual stock in `product_variants`.
   - Orders must atomically deduct stock.
   - Returns must store proof photos in Cloudflare R2 and reflect in admin.

6. **Automated Deployment & CI/CD**:
   - Verify commits pushed to `main` auto-deploy on Vercel without manual intervention.
