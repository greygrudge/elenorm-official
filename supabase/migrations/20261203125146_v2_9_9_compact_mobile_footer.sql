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
)
VALUES (
  'v2.9.9',
  'Compact Mobile Storefront Footer Layout',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Compacted the storefront footer on mobile viewports by pairing Shop and Support into a 2-column grid, wrapping Legal links into a single horizontal row, and tightening mobile vertical spacing while preserving desktop layout.',
  '{"improved": ["Paired Shop and Support footer columns into a 2-column grid on mobile browsers with tighter vertical spacing and 36px touch targets", "Wrapped Legal footer links into a compact horizontal row on mobile while keeping stacked columns on sm/lg viewports"]}'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact', '/account'],
  2990
)
ON CONFLICT (version) DO NOTHING;
