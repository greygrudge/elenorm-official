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
  'v2.9.19',
  'UIverse Animated Share Button on Product Page',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the PDP Share product icon button with the UIverse soft-dolphin-57 animated pill Share button by gagan-gv, adapted with scoped classes and MIT attribution.',
  '{"improved": ["Added scoped .uiverse-share-btn styles in src/styles/uiverse-primitives.css with MIT attribution comment", "Updated the Share product button in src/routes/product.$slug.tsx to use .uiverse-share-btn while preserving handleShare and keyboard accessibility"]}'::jsonb,
  ARRAY['/product/$slug'],
  3000
)
ON CONFLICT (version) DO NOTHING;
