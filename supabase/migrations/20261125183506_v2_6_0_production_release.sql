-- Migration: v2.6.0 Production Hardening, Performance & Automated E2E Release
-- Records the consolidated v2.6.0 Major Release milestone completing Phases 1-5
-- (Runtime & Hydration Parity, Conversion UX & A11y, Bundle/SQL Scaling,
-- Server Modularization & Multi-Channel Ops Alerting, and Headless Chromium E2E Gates).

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
  'v2.6.0',
  'Production Readiness Release: Hydration Parity, Scaling, Alerting & Automated E2E Suite',
  '2026-11-26',
  'Database & API',
  'Principal Full-Stack Architect',
  'Major Release',
  'Completed full 5-phase ELENORM production hardening upgrade from v2.5.2 to v2.6.0: eliminated SSR QueryClient hydration mismatches on storefront routes, stripped 578KB Lucide barrel & 150KB client HTML sanitizer overhead, launched SQL customer rollup RPCs and multi-channel Slack/Discord/Email alerting, and verified all critical user flows with a 9-test headless Chromium CDP suite alongside security and domain audits.',
  '[
    {"type": "fixed", "text": "Seeded SSR site-settings and feature-flags synchronously in __root.tsx and added root html suppressHydrationWarning to eliminate AnnouncementBar and theme hydration mismatches across all storefront and admin routes"},
    {"type": "added", "text": "Built headless Chromium CDP E2E & responsive verification suite (scripts/verify-e2e.mjs) covering desktop/mobile viewports, QuickView focus trap, Size Guide Fit Finder, Cart Drawer, Checkout validation, Order Tracking, and theme parity"},
    {"type": "improved", "text": "Eliminated lucide-react barrel chunking and client sanitize-html runtime weight, introduced SECURITY DEFINER customer summary RPCs and covering IP indexes, and extracted 9 oversized server-function modules into *.server.ts"},
    {"type": "added", "text": "Enabled deduplicated Slack, Discord, push, and critical Admin Email alerting backed by public.alert_deliveries ledger and formatted the full repository cleanly with Prettier"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/checkout', '/track-order', '/admin/login', '/admin/platform', '/admin/system/changelog'],
  2600
)
ON CONFLICT DO NOTHING;
