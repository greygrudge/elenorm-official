-- Migration: v2.8.4 Search Command Palette Portal & Announcement Bar Fix
-- Portals GlobalSearch to document.body, fixes Uiverse command dialog bleed-through,
-- adds empty-state quick-jump links & keyboard hints, and squares announcement dismiss button.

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
  'v2.8.4',
  'Search Command Palette Portal & Announcement Bar Fix',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Portaled the GlobalSearch command palette to document.body to escape header backdrop-filter containment, eliminated text bleed-through in Uiverse Studio, added quick-jump links and keyboard footer hints, and squared off the announcement bar dismiss button.',
  '[
    {"type": "fixed", "text": "Portaled GlobalSearch overlay to document.body (z-[100]) so its backdrop-blur scrim covers the full viewport above sticky header and announcement bar"},
    {"type": "fixed", "text": "Increased Uiverse command dialog surface opacity to eliminate background hero text bleed-through"},
    {"type": "improved", "text": "Added quick-jump navigation chips and keyboard hint bar to empty GlobalSearch state, and enforced !rounded-none on the announcement bar dismiss button"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/search'],
  2840
)
ON CONFLICT (version) DO NOTHING;
