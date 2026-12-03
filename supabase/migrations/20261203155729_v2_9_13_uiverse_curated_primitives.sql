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
  'v2.9.13',
  'Curated UIverse Monochrome Storefront Primitives',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Picked minimalist monochrome elements from uiverse.io and added token-scoped primitives (.uiverse-search-field, .uiverse-btn-expand, .uiverse-dots-loader) with reduced-motion guards, wiring the animated search focus underline into GlobalSearch.',
  '{"added": ["Added .uiverse-search-field center-out focus underline, .uiverse-btn-expand expanding pill arrow CTA, and .uiverse-dots-loader bouncing 3-dot monochrome loader in src/styles/uiverse-primitives.css"], "improved": ["Wired .uiverse-search-field into GlobalSearch input bar for crisp focus feedback"]}'::jsonb,
  ARRAY['/', '/shop', '/search'],
  2994
)
ON CONFLICT (version) DO NOTHING;
