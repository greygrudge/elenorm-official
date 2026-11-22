-- Migration: v2.4.11 Universal Storefront Menu Access
-- Restores visibility of the slide-out side drawer toggle on desktop viewports so desktop users have access to all drawer options.

INSERT INTO public.version_logs (
  version,
  release_date,
  category,
  impact_level,
  title,
  summary,
  author,
  affected_routes,
  changes,
  sort_index
) VALUES (
  'v2.4.11',
  '2026-11-22',
  'UI/UX Optimization',
  'Feature Update',
  'Universal Storefront Menu Access: Enable Slide-Out Side Navigation Drawer on Desktop Viewports',
  'Restored full desktop visibility for the hamburger menu button in the storefront header. Desktop users now have direct one-click access to the comprehensive slide-out side drawer containing quick search, wishlist, order tracking, shipping & returns, customer account controls, staff access, legal policies, and social connections alongside the standard top navigation bar.',
  'Antigravity Lead Agent',
  ARRAY['/', '/shop', '/about', '/contact', '/track-order'],
  '[
    {"type":"improved","text":"Desktop Navigation: Enabled universal desktop visibility for the header hamburger button, providing desktop users full access to secondary links, customer service tools, and account shortcuts housed within the slide-out drawer"},
    {"type":"improved","text":"Header Rhythm: Preserved strict 3-column grid alignment with balanced spacing between the slide-out drawer trigger, primary desktop navigation links, and the centered ELENORM wordmark"}
  ]'::jsonb,
  2530
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  category = EXCLUDED.category,
  impact_level = EXCLUDED.impact_level,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date,
  sort_index = EXCLUDED.sort_index;
