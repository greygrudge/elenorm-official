-- Migration: v2.11.1 Instant Wishlist Empty State & Automated Headless Chromium E2E Suite
-- Makes /wishlist non-blocking on empty wishlists so Hairline empty state paints
-- immediately without waiting for full catalog fetch, and adds Playwright E2E verifier.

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
  'v2.11.1',
  'Instant Wishlist Empty State & Headless Chromium E2E Suite',
  '2026-12-08',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Eliminated unnecessary catalog-blocking skeleton delay on empty /wishlist visits and added an automated Playwright headless Chromium verification script (npm run audit:browser) covering desktop and 390px mobile viewports.',
  '[
    {"type": "improved", "text": "Switched /wishlist loader to non-blocking prefetchQuery and useQuery so empty wishlists render HairlineFoldedTee immediately"},
    {"type": "added", "text": "Added scripts/verify-browser.mjs (npm run audit:browser) for automated desktop (1280x800) and mobile (390x844) E2E, console, network, and overflow checks"}
  ]'::jsonb,
  ARRAY['/wishlist'],
  21110
)
ON CONFLICT (version) DO NOTHING;
