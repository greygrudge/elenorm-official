-- Migration: v2.8.6 Site Navigation Drawer Alignment & Clarity Polish
-- Adds consistent 14px icons across all drawer links, active-route highlighting,
-- live Cart count badge, section dividers, higher drawer opacity, and exact button/link alignment.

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
  'v2.8.6',
  'Site Navigation Drawer Alignment & Clarity Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Polished the slide-out Site menu drawer with consistent 14px icons across every link, active-route highlighting, live Cart count badge, section dividers, higher drawer opacity to stop background bleed-through, and exact button/link alignment.',
  '[
    {"type": "added", "text": "Added consistent 14px icons across Browse, Account, and Help drawer links, active route highlighting (aria-current=\"page\"), live Cart item count badge, and subtle section dividers"},
    {"type": "fixed", "text": "Increased .uiverse-drawer-panel background opacity to eliminate underlying page elements bleeding through as blurry smudges, and removed .uiverse-drawer-link margin-inline overflow so Sign out aligns flush with all navigation links"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/account', '/cart', '/track-order'],
  2860
)
ON CONFLICT (version) DO NOTHING;
