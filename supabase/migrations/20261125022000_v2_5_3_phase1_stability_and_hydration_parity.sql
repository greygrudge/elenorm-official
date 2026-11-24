-- Migration: v2.5.3 Phase 1 Stability, Hydration Safety & Rate-Limit Telemetry
-- Moves idempotency check before checkout rate limit, eliminates SSR/client theme and density hydration mismatches, preserves SPA query cache, stabilizes header auth slot, and adds outage alerts on rate-limit RPC failures.

INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.5.3',
  'Phase 1 Stability, Hydration Parity & Rate-Limit Observability',
  '2026-11-25',
  'Database & API',
  'Principal Full-Stack Architect',
  'Patch / Bugfix',
  'Hardened checkout idempotency ordering against rate limits, eliminated SSR/client hydration mismatches on theme overrides and shop grid density, stabilized header auth controls against layout shift, migrated ProductCard Buy Now fallback to SPA routing, and wired structured observability alerts for rate-limit RPC outages.',
  '[
    {"type": "fixed", "text": "Moved submission_key idempotency check ahead of assertCheckoutRateLimit in createOrder so legitimate order retries never burn rate-limit quota"},
    {"type": "fixed", "text": "Eliminated SSR/client hydration mismatch on shop grid density in src/routes/shop.tsx by initializing cleanly to comfortable and syncing saved preference post-mount"},
    {"type": "fixed", "text": "Hardened #elenorm-theme-init script in RootShell with JSON.stringify escaping, prioritized server theme settings for storefront visitors, isolated admin storage key (elenorm_admin_theme), and SSR-rendered appearance overrides in <head>"},
    {"type": "improved", "text": "Added structured JSON outage logging and cooldown-debounced observability_alerts writes in rate-limit.server.ts when Postgres RPC degrades"},
    {"type": "improved", "text": "Replaced full-page reload in ProductCard Buy Now fallback with TanStack Router SPA navigation and reserved fixed layout space for CustomerNotificationBell in Header"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/checkout', '/product/*'],
  2560
)
ON CONFLICT DO NOTHING;
