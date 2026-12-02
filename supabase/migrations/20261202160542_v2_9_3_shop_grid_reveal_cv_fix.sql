-- Migration: v2.9.3 Product Grid Blank Card Fix (Reveal + content-visibility)
-- Removes Reveal + cv-card wrapper from product grid cards on /shop, /search, and /wishlist
-- so every card paints immediately without invisible IntersectionObserver/content-visibility gaps.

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
  'v2.9.3',
  'Product Grid Blank Card Fix (Reveal + content-visibility)',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Fixed blank gaps in the /shop, /search, and /wishlist product grids caused by combining scroll-triggered Reveal (opacity: 0) with content-visibility: auto (cv-card).',
  '[
    {"type": "fixed", "text": "Removed Reveal + cv-card wrapper from product grid cards on /shop, /search, and /wishlist so every card paints immediately without invisible IntersectionObserver/content-visibility gaps while scrolling"}
  ]'::jsonb,
  ARRAY['/shop', '/search', '/wishlist'],
  2930
)
ON CONFLICT (version) DO NOTHING;
