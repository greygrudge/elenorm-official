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
  'v2.9.10',
  'Center Storefront Header Wordmark on Mobile',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Fixed the mobile storefront header wordmark appearing shifted left by enforcing equal minmax(0,1fr) side tracks, tightening mobile right-cluster icon widths, and compensating for trailing letter-spacing on the wordmark.',
  '{"fixed": ["Replaced grid-cols-[1fr_auto_1fr] with grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] and compacted mobile right-side icon buttons (w-9) so 3 action icons no longer push ELENORM leftward", "Added mr-[-0.22em] sm:mr-[-0.25em] on the centered wordmark to cancel trailing letter-spacing and achieve true visual centering"]}'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact', '/account'],
  2991
)
ON CONFLICT (version) DO NOTHING;
