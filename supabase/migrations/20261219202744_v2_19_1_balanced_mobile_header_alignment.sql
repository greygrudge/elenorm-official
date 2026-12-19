-- Migration: v2_19_1_balanced_mobile_header_alignment
-- Created (UTC): 2026-12-19T20:27:44.000Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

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
  'v2.19.1',
  'Balanced Mobile Header Alignment & Symmetrical Icon Spacing',
  '2026-12-20',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Rebalanced the storefront header on narrow mobile viewports (320px–639px) from a crowded 1+4 icon split into a symmetrical 2+2 layout (Menu + Search | ELENORM | Account + Bag), enforced shrink-0 on all utility targets so icons never compress or collide, added responsive optical wordmark tracking, mounted a single shared GlobalSearch overlay, and surfaced Notifications in the mobile Account drawer.',
  '[
    {"type": "fixed", "text": "Rebalanced mobile center-logo header into a symmetrical 2+2 layout (Menu + Search on left, Account + Bag on right) so ELENORM sits dead-center with even breathing room on both sides"},
    {"type": "fixed", "text": "Added shrink-0 to every header icon button and link and hid secondary utilities (Notification Bell, Wishlist, Color Mode toggle) below sm so icons never crush or overlap on 358px–390px viewports"},
    {"type": "improved", "text": "Refined responsive header horizontal padding/gaps and wordmark font size/optical tracking compensation across mobile, tablet, and desktop breakpoints"},
    {"type": "improved", "text": "Consolidated mobile and desktop search triggers onto one shared GlobalSearch overlay and single Cmd/Ctrl+K and / keyboard listener inside Header"},
    {"type": "added", "text": "Added direct Notifications link under Account in the mobile slide-in navigation drawer for signed-in customers"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/cart', '/about', '/contact'],
  21910
)
ON CONFLICT (version) DO NOTHING;
