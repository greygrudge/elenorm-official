# ELENORM — PROJECT SNAPSHOT

> **Purpose:** Single-source technical onboarding document for an AI co-developer.
> **Generated:** 2026-08-11 · **Brand:** ELENORM · **Market:** Bangladesh · **Currency:** BDT `৳`
> **Golden rule:** This project is _additive_. Existing functionality is LOCKED — never regress, rewrite, or "simplify" a working system without an explicit request.

---

## 1. 🏗️ Tech Stack & System Architecture

### Framework & build

| Concern         | Choice                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- |
| Framework       | **TanStack Start `1.168.26`** (full-stack React, SSR + server functions)                     |
| Router          | `@tanstack/react-router ^1.170.16` (file-based, `src/routes/`, generated `routeTree.gen.ts`) |
| React           | `react ^19.2.0` / `react-dom ^19.2.0`                                                        |
| Build           | **Vite ^8** + `@tailwindcss/vite`, `vite-tsconfig-paths`, custom `vite/lucide-icon-split.ts` |
| Runtime target  | Cloudflare Worker / edge (`wrangler.toml`); Node-only packages are forbidden server-side     |
| Package manager | **Bun** (`bun.lock`, `bunfig.toml`)                                                          |
| Language        | TypeScript ^5.8 (strict; `noPropertyAccessFromIndexSignature` → use `process.env['X']`)      |

### UI & state

- **Tailwind CSS v4** — CSS-first config in `src/styles.css` (`@theme inline`, `@utility`, `@custom-variant`). No `tailwind.config.js`.
- **shadcn/ui** over **Radix UI** (~30 primitives installed) + `class-variance-authority`, `clsx`, `tailwind-merge`.
- Icons: **lucide-react ^0.575** (code-split via custom Vite plugin).
- Charts: **recharts ^3.9**. Carousel: `embla-carousel-react`. Sheets: `vaul`. Toasts: **sonner**. Command palette: `cmdk`.
- Forms: `react-hook-form` + `@hookform/resolvers` + **zod ^4**.
- Data: **@tanstack/react-query ^5.101** (loader `ensureQueryData` + `useSuspenseQuery` / `useQuery`). No Redux/Zustand — server state in Query, UI state in Context/`localStorage` (cart, wishlist, recently-viewed).
- Fonts: `@fontsource/poppins` (brand default), plus Fraunces/Inter for appearance presets.

### Backend

- **Supabase / PostgreSQL** — Auth, RLS, Realtime, Data API.
- **No Supabase Edge Functions.** All app logic is **TanStack `createServerFn`** in `src/lib/**.functions.ts` (thin wrappers) delegating to `*.server.ts`.
- External/webhook/cron HTTP lives in `src/routes/api/public/**` (auth-bypassing prefix, each handler verifies the caller — see `src/lib/cron-auth.server.ts`, `CRON_SECRET_V2`).
- Auth: Supabase email/password + Google OAuth; protected subtree `src/routes/_authenticated/` (`ssr: false` managed gate). Bearer attached by `functionMiddleware` in `src/start.ts`.
- Authorization: role table `user_roles` (`app_role`: `owner|admin|manager|staff|employee|viewer|user`) + `has_role`, `is_staff`, `has_area_access(_user_id,_area,_mode)`. Server guard: `assertCan()` in `src/lib/authz.server.ts`.
- **Owner role** (`mahathiraleef59@gmail.com`) = admin capabilities + unrestricted API-key read (bypasses `SEALED_API_KEYS`).

### Storage

- **Cloudflare R2 is the sole object store** (bucket `elenorm`, public `https://assets.elenormbd.shop`) via `@aws-sdk/client-s3` + presigner, behind a `Storage` provider abstraction. Supabase Storage remains only for legacy/migration.

### Brand & regional config

- Currency symbol is admin-configurable, default `৳`, pushed into `src/lib/format.ts` (`formatBDT`, `setCurrencySymbol`) by `ThemeApplier`.
- Delivery: `dhaka` / `outside` enum with admin-editable fees (defaults ৳70 / ৳130), `shipping_zones` table.
- Couriers: **Pathao** (Merchant API v2/v3, multi-store) and **Steadfast**.
- Design system LOCKED: black/white grayscale, Poppins, `0px` radius baseline — with an additive **Appearance Engine** (`src/lib/appearance/*`) for namespaced storefront/admin presets and token overrides.

---

## 2. 🗄️ Database Schema & Data Models

> 90+ tables in `public`. Every table has RLS enabled plus explicit `GRANT`s. Below are the models named in the brief.

### Customers: registered vs guest

```sql
-- Registered account profile (user-owned, saved primary address)
public.profiles(
  user_id uuid pk,          display_name text, username text,
  phone text, address text, district text, area text, postal_code text,
  pathao_city_id int,  pathao_city_name text,
  pathao_zone_id int,  pathao_zone_name text,
  pathao_area_id int,  pathao_area_name text,
  created_at timestamptz,   updated_at timestamptz
);

-- Staff-side CRM overlay, keyed by email (covers guests too)
public.customer_profiles(
  email text pk, display_name text, phone text,
  notes text, manual_tags text[], loyalty_override text,
  pathao_city_id int, pathao_zone_id int, pathao_area_id int,
  created_at timestamptz, updated_at timestamptz
);
```

> There is **no `customers` table** — a "customer" is a _derived aggregate_: orders grouped by `lower(email)` (fallback `phone`), enriched with `profiles`, `customer_profiles`, `newsletter_signups`, `device_signals`. Guests are simply keys with no linked `user_id`.
> Guest orders are auto-linked on signup by trigger `handle_new_customer()`; `attach_my_orders()` backfills on demand.

### Orders & items

```sql
public.orders(
  id uuid pk, order_number text, invoice_number text,
  customer_name text, phone text, email text, user_id uuid,
  address text, district text, postal_code text, area delivery_area,
  subtotal_bdt int, delivery_fee_bdt int, discount_bdt int, total_bdt int,
  status order_status,            -- pending|confirmed|shipped|delivered|cancelled
  payment_method text, payment_status payment_status, transaction_number text,
  payment_screenshot_url text, promo_code_id uuid, promo_snapshot jsonb,
  shipping_zone_id uuid, notes text, customer_notes text, internal_notes text,
  -- courier
  courier text, courier_data jsonb,
  pathao_consignment_id text, pathao_status text, pathao_tracking_url text,
  pathao_city_id/zone_id/area_id int, pathao_*_name text, pathao_store_id int,
  pathao_merchant_order_id text, pathao_last_synced_at timestamptz,
  -- telemetry + risk
  ip_address text, country text, region text, city text, timezone text,
  browser text, os text, device_type text, user_agent text, session_id text,
  device_fingerprint text, signal_snapshot jsonb,
  risk_score int, risk_level text, risk_factors jsonb, risk_computed_at timestamptz,
  idempotency_key text, review_request_sent_at timestamptz,
  created_at timestamptz, updated_at timestamptz
);

public.order_items(               -- ON DELETE CASCADE from orders
  id uuid pk, order_id uuid, product_id uuid, variant_id uuid,
  name_snapshot text, size_snapshot text, color_snapshot text, sku_snapshot text,
  image_snapshot text, price_snapshot int, qty int,
  custom_design_url text, custom_design_file_path text, custom_design_nobg_path text
);
```

Supporting: `order_timeline_events`, `stock_movements` (+ `adjust_variant_stock` RPC), `return_requests`, `payment_methods`, `promo_codes` / `promo_redemptions`, `abandoned_carts`.

### Device signals & network intelligence

```sql
public.device_signals(
  id uuid pk, fingerprint text unique,
  first_user_id uuid, last_user_id uuid, last_session_id text,
  last_ip text, last_country/region/city/timezone text,
  user_agent text, browser text, browser_version text, os text, device_type text,
  screen text, viewport text, color_depth int, pixel_ratio numeric,
  platform text, languages text, hardware_concurrency int, device_memory numeric,
  touch_points int, timezone_offset int,
  cookies_enabled bool, do_not_track bool, webdriver bool, storage_available bool,
  gpu_vendor text, gpu_renderer text,
  fonts_hash text, canvas_hash text, audio_hash text,
  bot_suspected bool,
  hits int, orders_count int, distinct_emails int, distinct_phones int,
  cancelled_orders int, abuse_score int,
  notes text, raw jsonb,
  first_seen timestamptz, last_seen timestamptz, created_at, updated_at
);
```

> **`network_intelligence` is not a table** — IP intelligence is computed. Sources: `orders.ip_address/city/country`, `geo_ip_cache`, `security_events`, `api_request_events`, plus RPCs `security_ip_intelligence(_ip)`, `security_customer_insights`, `security_customer_score`, `security_customer_timeline`, `security_compute_order_risk`, `security_dashboard_widgets`.
> **Shared-IP counters** are derived at read time in `adminListCustomers` / `adminGetCustomerDetail` by cross-referencing every other customer key seen on the same IP.

### Watchlists & audit

```sql
public.identity_flags(               -- the watchlist
  id uuid pk,
  kind text,        -- ip | phone | email | device | address
  value text, reason text, severity text,
  auto bool, active bool,
  hits int, last_hit_at timestamptz,
  created_by uuid, notes text, created_at, updated_at
);

public.admin_activity_log(           -- immutable staff audit trail
  id uuid pk, user_id uuid, action text, entity text, entity_id text,
  meta jsonb, ip_address text, country/city/region/timezone text,
  browser text, os text, device_type text, user_agent text,
  session_id text, referrer text, created_at timestamptz
);
```

> **All** audit writes must go through `logAdminActivity()` (`src/lib/admin-log.server.ts`) — it captures IP and fires geo enrichment. Never insert directly.
> Related: `security_events`, `trusted_devices`, `audit_settings`, `staff_access_requests`, `api_request_events`, `error_events`.

### TypeScript models worth reading first

- `CustomerRow`, `SavedAddress`, `CustomerIpRow` — `src/lib/customers.functions.ts`
- Manual order zod schema — `src/lib/manual-orders.functions.ts`
- Document/invoice model — `src/lib/documents/model.ts`, `types.ts`
- Appearance tokens — `src/lib/appearance/schema.ts`

---

## 3. 🗺️ Application Route Map

### Storefront (public, SSR)

| Route                                                                                                       | Purpose                                                                                               |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/`                                                                                                         | Homepage — CMS/homepage blocks, hero slider, product rails, editorial + media sections                |
| `/shop`, `/search`                                                                                          | Catalog, filters, `unified_search` (synonyms flag-gated)                                              |
| `/product/$slug`                                                                                            | PDP — variants, zoom, size guide, reviews, back-in-stock, JSON-LD                                     |
| `/cart`, `/checkout`                                                                                        | Cart validation, promo, Pathao address picker, newsletter opt-in (pre-checked), device-signal capture |
| `/order/$id`, `/track-order`                                                                                | Order status + `OrderHelpCard`                                                                        |
| `/account`, `/account/notifications[/preferences]`                                                          | Saved details, past orders, notification prefs                                                        |
| `/auth`, `/forgot-password`, `/reset-password`, `/gate`                                                     | Auth surfaces (email/password + Google broker, username login flag)                                   |
| `/wishlist`, `/about`, `/contact`, `/shipping`, `/privacy`, `/terms`, `/unsubscribe`, `/status`, `/offline` | Support/legal/utility                                                                                 |
| `/p/$slug`                                                                                                  | CMS page renderer                                                                                     |
| `sitemap*.xml`, `manifest.webmanifest`, `admin-manifest.webmanifest`                                        | SEO + PWA                                                                                             |

### Admin (`/_authenticated/admin/**`, RBAC-gated)

- **Core:** `index` (real-time KPI console), `orders/` (`index`, `$id`, `$id/invoice`, **`new`** = manual order), `products/` (`index`, `new`, `$id`, `import`, `from-images`), `customers`, `returns`, `reviews`, `promo-codes`, `abandoned-carts`, `newsletter`, `waitlist`, `support`, `broadcasts`, `notifications`.
- **Unified workspaces (tabbed, legacy paths redirect):**
  - `storage` → Overview · Cleanup · R2 · Migration (`r2`, `migration` redirect in)
  - `platform` → Overview · Health · Reliability · SEO & Performance (`health`, `reliability`, `seo-performance` redirect in)
  - `security` → Overview · Activity · Intelligence · Audit · **Authenticity** (`security-intelligence`, `audit` redirect in)
- **Content:** `homepage`, `pages` + `pages/$id`, `block-templates`, `media`, `experience` (+ `.analytics`), `experiments`, `trust-badges`, `component-registry`.
- **Ops/config:** `settings` (Store, Delivery, Appearance, Documents, Mobile Admin, Customer Tiers…), `payment-methods`, `pathao`, `steadfast`, `features` (flags), `rules`, `emails`, `api-keys`, `admins`, `account`, `backups`, `observability`, `errors`, `pixel-events`, `search`, `semantic-search`, `ai/{assistant,history,settings}`, `pwa` (+ `analytics`, `history`, `screenshots`, `shortcuts`).
- Dedicated admin portal: `/admin/login` + scoped `admin-manifest.webmanifest` + persistent sessions (`src/lib/admin-session.ts`).

### Public API routes (`/api/public/**`)

`security/device-signal`, `support-chat`, `cxp-events`, `errors`, `vitals`, `audit/page-view`, `deployments.record`, `reliability.{run,status}`, `broadcasts.dispatch`, `cms/reconcile-scheduled`, `webhooks/pathao`, `hooks/{abandoned-carts,back-in-stock,send-review-requests,storage-cleanup}`, `manifest.webmanifest`.

### Overlays

- `AdminModal` (mobile-hardened, portaled, safe-area aware), `AdminConfirmDialog`, customer detail **slide-out drawer** (4 tabs), mobile create-action **sheet** (`mobile-create-menu.tsx`), quick-view modal, size guide, welcome offer, cookie consent, document sheet (invoice/packing slip), global + admin command palette, support chat widget.

---

## 4. ⚙️ Module Breakdown & Feature Status

### A. Security & Customer Authenticity — ✅ live

**Capture (non-blocking).** `src/lib/security/device-signals.ts` collects non-invasive hints in the browser (UA/browser/OS/device, screen + viewport, colour depth, DPR, platform, languages, `hardwareConcurrency`, `deviceMemory`, touch points, TZ offset, cookies/DNT/`webdriver`/storage availability, WebGL GPU vendor+renderer, font/canvas/audio hashes) and derives a stable `fingerprint`. Posted fire-and-forget to `POST /api/public/security/device-signal` (rate-limited via `check_rate_limit`); failures are swallowed so **checkout never blocks or slows**. The signal snapshot + fingerprint ride along into the order (`orders.device_fingerprint`, `signal_snapshot`).

**Scoring (post-commit).** `src/lib/security/authenticity.server.ts` runs **after** the order is written, then patches `risk_score` (0–100), `risk_level`, `risk_factors`, `risk_computed_at`. Inputs: active `identity_flags` hits (IP/phone/email/device/address), cancellation history for the customer key, order velocity within a short window, device reuse (`distinct_emails` / `distinct_phones` / `orders_count`), shared-IP breadth, bot/automation hints (`webdriver`, `bot_suspected`), and geo mismatch. **Policy = flag only, never block.**

**Admin tooling.** `security` workspace → **Authenticity** tab (`src/components/admin/security/authenticity-panel.tsx`): flagged-order review queue, device explorer (fingerprint → orders/emails/phones/abuse score), identity lookup, and watchlist CRUD via `src/lib/security-authenticity.functions.ts`. Sibling panels: posture (15+ control audit, `security-posture.functions.ts`), activity, intelligence, audit.

### B. Enterprise Customers Page (`/admin/customers`) — ✅ live

**KPI bar:** Total Customers · Lifetime Revenue (৳) · Average LTV · Repeat Rate (≥2 orders) · Elevated Risk count.

**Filters & search:** segment chips — `All` · `Registered Accounts` · `Guest Checkouts` · `Repeat Buyers` · `Elevated Risk` · `Newsletter Subscribers` · `Lapsed (>90d)`. Global search across name, `@username`, email, phone, saved/shipping address, IP. Sorting: Last Active · Lifetime Spend · Total Orders · Risk Score.

**Table columns:** Customer (name/email/phone) · Account type (Registered vs Guest) · Saved account address (street, area, district, postal) · Network telemetry (last IP, distinct IP + device counts, `⚠️ Shared IP (n)` badge) · Delivered/Cancelled split · LTV (৳) · Loyalty tier · Risk badge.

**Slide-out drawer — 4 tabs**

1. **Overview / Profile & Addresses** — account link + username, saved primary address, every distinct shipping address used (with use counts), internal notes, manual tags, loyalty override.
2. **IP & Security Intelligence** — full IP history (orders count, geo, last seen), automated shared-IP detection listing the crossing emails, captured device signals (browser/OS/GPU/screen/automation hints), watchlist matches. Row actions: **Copy IP**, **Geo lookup**, **Add IP to watchlist**.
3. **Order Performance & Payment Mix** — clickable order history (`#ELN-…` → order page) with status/payment badges, fulfilment split (delivered / cancelled / returned), payment-method mix.
4. **Notes & Audit Trail** — staff notes with timestamps + immutable `admin_activity_log` entries scoped to that customer.

**Server:** `adminListCustomers`, `adminGetCustomerDetail`, `adminGetCustomerOrders`, `adminUpdateCustomerProfile`, `adminDeleteCustomer` — all `requireSupabaseAuth` + `has_area_access('customers', read|write)`; aggregation is single-pass over ≤5000 recent orders (no per-row N+1).

**CSV export:** name, email, phone, username, account type, orders, LTV, AOV, items, first/last order, loyalty, delivered/cancelled/pending, saved address fields, last IP + city/country, distinct IP/device counts, shared-IP user count, risk score/level, newsletter, tags, notes.

### C. Mobile Manual Order Form (`/admin/orders/new`) — ✅ live

- **<768px:** collapsible accordions — _Customer Details_ · _Items & Quantities_ · _Shipping & Delivery Address_ · _Payment Method & Notes_. Desktop keeps every section expanded (no behaviour change).
- **Paired 2-column mobile rows:** `Area` + `District`, `Postal Code` + `District`.
- **Item selection:** variant search (`adminSearchVariants`) rendered as mobile cards / horizontally scrollable rows so BDT prices (`৳609`) never clip; qty & price-override inputs are ≥44px.
- **Containment:** `max-w-full`, `min-w-0`, `overflow-x-hidden` and truncating flex children eliminate horizontal overflow; sticky summary bar (`n UNITS | ৳total | CREATE ORDER`) is width-constrained with `pb-32` body offset and safe-area padding.
- **Real logic:** returning-customer lookup by phone (`adminLookupManualCustomer`), live promo validation, live delivery-fee calc from admin settings, stock decrement via `adjust_variant_stock` with optional backorder, payment/order status selection, audit logging — `assertCan('orders','write')` gated.

### D. Other systems (state)

| System          | State                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature flags   | `feature_flags` + `evaluate_feature_flag_v2`, `useFeatureFlag`, admin `/admin/features`; all active flags wired to real logic                                                                     |
| Analytics       | GA4 + GTM + Meta Pixel (`1703586287828171`) + TikTok + Clarity via `src/lib/analytics/track.ts`; Meta CAPI server mirroring, dedup `metaEventId`, attribution, diagnostics, `/admin/pixel-events` |
| Email           | Brevo + Resend with quota governor (`quota.server.ts`, 25% daily reserve for critical mail), circuit breaker, templates, live diagnostics                                                         |
| Documents       | Invoice / packing slip engine (`src/lib/documents/*`): A4 / label / thermal, QR + barcode, one-click print & PDF                                                                                  |
| Support         | AI chat widget + admin inbox, human hand-off with admin push notification, staff claim/assign, leaderboard RPCs                                                                                   |
| CMS             | `cms_pages` / blocks / versions, block registry, experiments, media library, scheduled publishing                                                                                                 |
| Storage         | R2-only via provider abstraction; cleanup, quarantine, dedupe, reference tracking, migration jobs                                                                                                 |
| PWA             | Storefront + separate admin PWA, push (VAPID), install analytics, shortcuts, screenshots                                                                                                          |
| Mobile Admin v2 | `admin_mobile_experience_v2` flag: card lists, pull-to-refresh, haptics, realtime orders, hamburger drawer (no bottom nav)                                                                        |
| Couriers        | Pathao (multi-store, webhook, reliability cache) + Steadfast                                                                                                                                      |
| Observability   | `error_events`, `web_vitals_events`, `health_checks`, `synthetic_checks`, `observability_alerts`, reliability runner                                                                              |

---

## 5. 📜 Recent Implementation Changelog

> Newest first (recent sessions).

- **Customers CRM (enterprise):** shared-IP detection engine + `⚠️ Shared IP (n)` badges; device-signal surfacing (GPU/screen/automation hints); watchlist matches; returned-order ratios; new **Notes & Audit** tab; per-IP Copy / Geo-lookup / Add-to-watchlist actions; CSV extended with shared-IP, risk and address fields.
- **Manual order form:** mobile accordions, `Area + District` / `Postal + District` pairing, 44px targets, `pb-32` sticky offset, horizontal-overflow hardening.
- **Customer Authenticity engine:** `device_signals` + `identity_flags` tables, order risk columns, ingest endpoint, post-commit scorer, Authenticity dashboard.
- **Manual orders module:** `/admin/orders/new`, `manual-orders.server.ts`, mobile `+` action menu (new product, AI-from-images, manual order) with RBAC + haptics.
- **Mobile Admin v2:** shell, realtime orders, softened radii/shadows, notification bell, bottom nav removed, hamburger restored, filter-chip alignment fix, 60fps scroll suite (GPU accel, momentum, 4px scrollbars, aspect-square thumbs → CLS fix).
- **Buttons audit:** unlayered CSS bridge so every interactive element respects Appearance tokens; all handlers verified against real server fns.
- **Appearance Engine (21 phases):** namespaced tokens, SSR styling, advanced token editor, preset library.
- **Analytics:** SSR-inlined Meta Pixel + `<noscript>`, domain verification token, CAPI for PageView/Purchase, debug mode, `/admin/pixel-events` dashboard.
- **Email:** provider quota governor + circuit breaker + connectivity diagnostics.
- **Documents:** invoice & packing-slip system with QR/barcode and Settings → Documents.
- **Support:** admin replies, human hand-off notifications + device push, AI continues while waiting.
- **Owner role:** hardcoded grant, unrestricted API-key read, `staff-audit.server.ts`.
- **Admin workspaces:** Storage / Platform / Security consolidation with legacy redirects.
- **Security fixes:** `site_settings` public read restricted, `customer_profiles` owner-scoped, blocked-keyword list sealed, `has_area_access` hardened, `CRON_SECRET_V2` enforced, cart PII scoped.
- **Ops:** abandoned-cart recovery, back-in-stock, JSON-LD, payment/R2 kill-switches, checkout newsletter opt-in, refreshed legal policies, dependency overrides (`js-yaml`, `hono`, `ip-address`, `fast-uri`).

---

## 6. 🚧 Pending Features, Tech Debt & Next Steps

### Not built / deferred

- **Localization routing** — `languages` + 6 translation tables and `/admin/languages` foundation exist, but there is **no URL locale routing or storefront language switcher**.
- **Loyalty program** — tiers are analytical only (thresholds in Settings → Customer Tiers); no points, rewards, or redemption.
- **Returns workflow** — `return_requests` capture exists; no refund ledger or courier return dispatch.
- **Removed by decision (do NOT revive):** Collections, Merchandising, Recommendations, Campaigns.
- Customer-side notes/timeline UI, multi-warehouse stock, and B2B pricing are unscoped.

### Tech debt

- `adminListCustomers` aggregates in-process over a 5000-order window — beyond that, move aggregation into a SQL view or materialized rollup.
- Shared-IP detection issues a second bounded query (2000 rows); consider an `orders(ip_address)` covering index + RPC.
- `any` casts remain in a few admin server fns (`customers.functions.ts` `assertAdmin`, Supabase row mapping).
- Mixed legacy `AdminStatCard`/hand-rolled KPI markup vs the newer pattern components.
- Some `*.functions.ts` modules are large; continue extracting to `*.server.ts` (splitting rule: server-fn modules must contain only imports, types and declarations).

### Known edge cases & watch-outs

- Device fingerprints are heuristic — shared household devices and privacy browsers cause false shared-IP/device flags. Policy is **flag only**; keep it that way.
- Customer identity keys on `lower(email)` then `phone`; a guest who changes email fragments into two rows until an account links them.
- Cloudflare Worker runtime: no `child_process`, `sharp`, native addons, or module-scope `process.env` reads.
- Public `/api/public/*` handlers must keep verifying callers and must never return PII.
- Mobile: always test 390px width — grid rows need `grid-cols-[minmax(0,1fr)_auto]` + `min-w-0` + `shrink-0`, and sticky bars need body padding offsets.
- RLS: never revoke `EXECUTE` on `is_staff`, `has_role`, `has_area_access`, `effective_price` — policies run them as the querying role.

---

> **When continuing work:** read `AGENTS.md` and the memory index first; prefer extending an existing system over creating a new one; every backend capability needs an admin UI; every schema change needs migration + GRANTs + RLS + audit compatibility.
