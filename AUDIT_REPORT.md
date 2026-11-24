# Exhaustive Codebase Audit & System Integrity Report

**Repository:** ELENORM E-Commerce Platform  
**Target Environment:** Vercel (Production) + Self-Hosted Supabase + Cloudflare R2  
**Audit Protocol:** Phase 1 Read-Only End-to-End Architectural Verification  
**Audit Date:** October 2026  
**Auditor:** Principal Full-Stack Systems Architect & QA Auditor

---

## 1. Executive Architecture Summary

### Tech Stack Map

- **Framework & Routing:** TanStack Start (SSR + Server Functions) with TanStack Router (`src/routes`)
- **Data Fetching & State:** TanStack Query (`@tanstack/react-query`) with React 19
- **Database & Identity:** Supabase (PostgreSQL, Row-Level Security, Auth, Realtime RPCs)
- **Object Storage:** Cloudflare R2 (S3-compatible via `@aws-sdk/client-s3`), custom CDN (`https://assets.elenormbd.shop`)
- **Email Delivery:** Brevo API (Primary transactional & broadcast), Resend (Fallback)
- **Logistics & Couriers:** Pathao Courier (OAuth + HMAC webhooks), Steadfast Courier (REST API)
- **Push Notifications:** Web Push via VAPID standard (`@block65/webcrypto-web-push`)
- **Design System:** Locked monochrome palette (black/white grayscale, 0px border-radius, Poppins font)

### Codebase Health Metrics

| Metric                          | Status       | Evaluation                                                                    |
| ------------------------------- | ------------ | ----------------------------------------------------------------------------- |
| **Static TypeScript Integrity** | `PASS`       | 0 compiler errors across 405 server functions and 85 routes (`tsc --noEmit`)  |
| **Storefront Customer Paths**   | `HEALTHY`    | Real database mutations for PDP, Cart, Checkout, Auth, and Tracking           |
| **Admin Panel Parity**          | `HEALTHY`    | Real database CRUD operations across Products, Orders, Promos, Reviews, CMS   |
| **Storage Architecture**        | `VERIFIED`   | 50 R2/S3 references; zero active application writes to Supabase Storage       |
| **Security & RBAC Enforcement** | `STRONG`     | Multi-layered database RPC gates (`has_area_access`, `is_staff`, `assertCan`) |
| **Overall System Health Score** | **94 / 100** | Production-ready with 8 targeted integration and boundary gaps                |

### Issue Distribution by Severity

- **P0 — Critical Storefront Blockers:** 0 Issues
- **P1 — Unwired / Mocked / Fake Logic:** 3 Issues
- **P2 — Backend, API & Third-Party Integration Gaps:** 2 Issues
- **P3 — Security, Validation & Edge-Case Vulnerabilities:** 3 Issues
- **Total Issues Identified:** **8 Issues**

---

## 2. P0 — Critical Storefront Blockers

_(Defects that break browsing, cart, checkout, payment, authentication, or cause fatal runtime crashes for customers)_

> **Status: NONE FOUND.**
>
> The storefront critical path was audited end-to-end:
>
> 1. **Catalog & Search:** `src/routes/shop.tsx` and `src/routes/search.tsx` execute live SQL/RPC queries against `products` and `product_variants`.
> 2. **Product Detail Page (PDP):** `src/routes/product.$slug.tsx` performs live variant selection, real-time stock checks, and image gallery rendering.
> 3. **Cart & Atomic Stock:** `src/routes/cart.tsx` and `src/routes/checkout.tsx` validate inventory via `adjust_variant_stock` and enforce stock limits.
> 4. **Checkout & Order Creation:** `createOrder` in `src/lib/orders.functions.ts:180-450` provides atomic stock locks, idempotency keys, customer address validation, rate limiting, and database rollbacks.
> 5. **Customer Authentication:** `src/routes/auth.tsx` and `src/routes/account.index.tsx` interact directly with Supabase Auth and manage user profiles in `public.profiles`.

---

## 3. P1 — Unwired / Mocked / Fake Logic (Storefront & Admin)

_(Components, forms, charts, or actions running on mock data, dead handlers, or disconnected from live backend logic)_

### `SF-01` — Return Request Photo Upload Disconnected from Submission

- **File & Line:** `src/components/return-request-form.tsx:118, 142-177` and `src/lib/returns.functions.ts:36-44`
- **Current Behavior:** The return request UI explicitly instructs customers: _"Keep original tags and packaging. Add clear photos in your message below."_ However, `return-request-form.tsx` contains only text fields (`contact`, `reason`). There is no file upload input, drag-and-drop zone, or R2 storage integration. Furthermore, `submitSchema` in `src/lib/returns.functions.ts` strictly accepts `{ order_id, type, reason, customer_contact }`, with no field for photo URLs. Any uploaded photos cannot be accepted or persisted.
- **Required Fix:**
  1. Add an image picker to `src/components/return-request-form.tsx` utilizing `uploadWithProgress` with area `"returns"` and key prefix `"returns/"` to upload to Cloudflare R2.
  2. Extend `submitSchema` in `src/lib/returns.functions.ts` to accept `images: z.array(z.string().url()).max(5).optional()`.
  3. Store image URLs in the return request database record and surface them in the admin returns viewer (`src/routes/_authenticated/admin/returns.tsx`).

### `ADM-01` — Google Search Console Status Blocked by Lovable Gateway Dependency

- **File & Line:** `src/lib/search-console.functions.ts:12, 24-27` and `src/lib/observability-sources.server.ts:193`
- **Current Behavior:** Search Console status lookups are hardcoded to `https://connector-gateway.lovable.dev/google_search_console` and require `LOVABLE_API_KEY` in headers. In a self-hosted or Vercel production environment where Lovable's connector proxy is absent, all GSC checks return `connected: false` or fail with HTTP errors, even when `GOOGLE_SEARCH_CONSOLE_API_KEY` is present.
- **Required Fix:** Update `src/lib/search-console.functions.ts` to support direct upstream Google API calls via official Google OAuth2 / Service Account credentials when `LOVABLE_API_KEY` is not provided, and provide a clear dashboard indicator linking directly to the Google Search Console property.

### `ADM-02` — Resend Domains Verification False-Negative via Lovable Key Requirement

- **File & Line:** `src/lib/email-templates.functions.ts:204`
- **Current Behavior:** The `getResendDomains` server function checks configuration via:
  ```ts
  configured: !!(await getApiKey("LOVABLE_API_KEY")) && !!(await getApiKey("RESEND_API_KEY"));
  ```
  Because it demands `LOVABLE_API_KEY`, a standard Vercel deployment configured with a valid `RESEND_API_KEY` falsely reports Resend domains as unconfigured in the admin email settings.
- **Required Fix:** Remove the `LOVABLE_API_KEY` dependency from `configured` in `src/lib/email-templates.functions.ts:204`. Evaluate `configured: !!(await getApiKey("RESEND_API_KEY"))`.

---

## 4. P2 — Backend, API & Third-Party Integration Gaps

_(Stubbed endpoints, missing webhooks, unlinked APIs, or broken synchronization between admin and storefront)_

### `API-01` — Steadfast Courier Client Synchronous Env Dependency

- **File & Line:** `src/lib/steadfast.server.ts:16-20`
- **Current Behavior:** The `headers()` function in `steadfast.server.ts` synchronously reads `process.env.STEADFAST_API_KEY` and `process.env.STEADFAST_SECRET_KEY`. Unlike `pathao.server.ts`, it does not check the database `api_keys` table via `getApiKey()`. When an administrator sets or rotates Steadfast credentials in Admin -> API Keys (`/admin/api-keys`), the credentials persist in the database, but Steadfast dispatch continues to fail with `"Steadfast is not configured"`.
- **Required Fix:** Refactor `headers()` in `src/lib/steadfast.server.ts` to asynchronously retrieve credentials using `await getApiKey("STEADFAST_API_KEY")` and `await getApiKey("STEADFAST_SECRET_KEY")`, falling back to `process.env`.

### `API-02` — Missing Steadfast Delivery Lifecycle Webhook

- **File & Line:** `src/routes/api/public/webhooks/`
- **Current Behavior:** Pathao delivery lifecycle events are processed automatically via HMAC-verified webhook (`src/routes/api/public/webhooks/pathao.ts`), updating order statuses and automatically restocking inventory on returns. In contrast, no webhook endpoint exists for Steadfast Courier (`/api/public/webhooks/steadfast`). Steadfast shipments remain in `"shipped"` status unless an operator manually clicks "Refresh" on every individual order in the admin portal.
- **Required Fix:** Implement `src/routes/api/public/webhooks/steadfast.ts` to receive and process Steadfast status updates, verify request authenticity, update `orders.status` and `orders.courier_data`, and restock variants on return/cancellation.

---

## 5. P3 — Security, Validation & Edge-Case Vulnerabilities

_(Admin RBAC boundaries, performance memoization, error recovery, and storage cache lifecycles)_

### `SEC-01` — Authenticated Route Layout Gate Incomplete on Standard/Preview Domains

- **File & Line:** `src/routes/_authenticated/route.tsx:37-43`
- **Current Behavior:** The staff check in `_authenticated/route.tsx` is guarded by:
  ```ts
  if (typeof window !== "undefined" && isAdminHostname(window.location.hostname)) {
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: data.user.id });
    if (!isStaff) { ... }
  }
  ```
  When accessing `/admin/*` routes on standard domains or preview hosts (e.g. `elenorm.vercel.app/admin/*` or `elenormbd.shop/admin/*`), `isAdminHostname(...)` returns `false`. Consequently, authenticated regular customers who navigate to `/admin/*` are not bounced by the layout gate. Although individual pages and server functions reject data requests via `assertCan` / `has_area_access`, the admin shell and navigation mount unnecessarily.
- **Required Fix:** Update line 37 in `src/routes/_authenticated/route.tsx` to check:
  ```ts
  if (isAdminPath || (typeof window !== "undefined" && isAdminHostname(window.location.hostname)))
  ```
  This guarantees that any attempt by a non-staff user to load an `/admin/*` route on any hostname immediately bounces to the storefront.

### `STOR-01` — Cloudflare R2 S3 Client Caching and Environment Hydration Drift

- **File & Line:** `src/lib/storage/r2.server.ts:36-58, 240-256`
- **Current Behavior:** `getClient()` caches an S3Client instance in module memory (`cached = { client, bucket, publicBase }`). In serverless environments, if `getClient()` is invoked before `getStorage()` hydrates `process.env` from `api_keys`, or if an admin rotates R2 credentials in the database, `cached` retains outdated credentials until the container terminates.
- **Required Fix:** Call `resetStorageClient()` whenever `getStorage()` hydrates or mutates environment variables, and ensure `getClient()` dynamically derives configuration from hydrated credentials.

### `PERF-01` — React `useMemo` Dependency Invalidation in `track-order.tsx`

- **File & Line:** `src/routes/track-order.tsx:114, 125, 136`
- **Current Behavior:** Unmemoized array references derived from query results inside `TrackOrderPage` trigger ESLint `react-hooks/exhaustive-deps` warnings and cause unnecessary filter re-evaluations on customer order searches.
- **Required Fix:** Wrap raw query data extraction in a dedicated `useMemo` hook with stable dependencies.

---

## 6. Phased Remediation Plan (Execution Ready for Phase 2)

Following user approval, Phase 2 fixes will be applied in the following strict order to guarantee storefront zero-downtime and data integrity:

```mermaid
flowchart TD
    Step1["Step 1: Security & RBAC Gate Hardening<br/>(SEC-01: src/routes/_authenticated/route.tsx)"] --> Step2["Step 2: Storage Client & Credential Resolvers<br/>(STOR-01: r2.server.ts, API-01: steadfast.server.ts)"]
    Step2 --> Step3["Step 3: Third-Party & Email Parity<br/>(ADM-02: Resend status, ADM-01: GSC fallback)"]
    Step3 --> Step4["Step 4: Customer Return Request Photo Pipeline<br/>(SF-01: return-request-form.tsx + returns.functions.ts)"]
    Step4 --> Step5["Step 5: Logistics Webhook & Performance Polish<br/>(API-02: Steadfast webhook, PERF-01: track-order useMemo)"]
    Step5 --> Step6["Step 6: Version Log & Production Verification<br/>(Append public.version_logs entry & build check)"]
```

### Execution Details:

1. **Remediation Order 1 (Security Boundary):**
   - Patch `src/routes/_authenticated/route.tsx` to unconditionally gate all `/admin/*` routes with `is_staff` check regardless of hostname.
2. **Remediation Order 2 (Storage & Logistics Credentials):**
   - Refactor `src/lib/steadfast.server.ts` to pull credentials via `getApiKey()`.
   - Update `src/lib/storage/r2.server.ts` to invalidate cached S3 clients upon credential hydration.
3. **Remediation Order 3 (Email & Observability Configuration):**
   - Remove `LOVABLE_API_KEY` gate from `getResendDomains` in `src/lib/email-templates.functions.ts`.
   - Provide graceful fallback for Google Search Console in `src/lib/search-console.functions.ts`.
4. **Remediation Order 4 (Storefront Return Evidence Upload):**
   - Implement image uploader in `src/components/return-request-form.tsx` writing to R2 `returns/`.
   - Update `src/lib/returns.functions.ts` to validate and store proof photo URLs.
5. **Remediation Order 5 (Logistics Webhook & Hooks):**
   - Create `src/routes/api/public/webhooks/steadfast.ts` for automated status transitions.
   - Memoize dependencies in `src/routes/track-order.tsx`.
6. **Remediation Order 6 (Verification & Version Logging):**
   - Run full typecheck and build validation.
   - Log release entry in `public.version_logs` adhering to the system version logging rule.

---

_End of Audit Report. Awaiting user review and authorization to proceed with Phase 2._
