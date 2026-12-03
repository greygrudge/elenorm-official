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
  'v2.9.17',
  'UIverse Expanding Bookmark Save Button on Product Page',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the PDP wishlist Save button with the UIverse .uiverse-bookmark-btn expanding gradient-icon pill control.',
  '{"improved": ["Added .uiverse-bookmark-btn styles in src/styles/uiverse-primitives.css with hover/focus-visible icon expansion and active scale feedback", "Updated the Add to wishlist Save/Saved button in src/routes/product.$slug.tsx to use .uiverse-bookmark-btn while preserving wishlist toggle, motion-pop, and toast feedback"]}'::jsonb,
  ARRAY['/product/$slug'],
  2998
)
ON CONFLICT (version) DO NOTHING;
