-- Migration: v2.8.9 Shop Catalog Filter Deduplication & Sticky Sidebar Polish
-- Hides the redundant desktop horizontal Size bar (keeping 1-tap pills on mobile),
-- makes the desktop filter sidebar sticky, and applies theme-aware radius tokens.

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
  'v2.8.9',
  'Shop Catalog Filter Deduplication & Sticky Sidebar Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Eliminated the duplicate horizontal Size filter bar on desktop while preserving 1-tap size pills on mobile, made the desktop filter sidebar sticky, and applied theme-aware radius tokens to density, sort, and empty-state controls.',
  '[
    {"type": "fixed", "text": "Hid the redundant horizontal Quick Size Filter Bar on desktop (md:hidden) so it no longer duplicates Size in stock in the left sidebar while keeping 1-tap size pills on mobile"},
    {"type": "improved", "text": "Made the desktop filter sidebar sticky (md:sticky md:top-24) and applied --ap-input-radius, --ap-radius-sm, and --ap-card-radius tokens to the density switcher, Sort select, and empty-state panel"}
  ]'::jsonb,
  ARRAY['/shop'],
  2890
)
ON CONFLICT (version) DO NOTHING;
