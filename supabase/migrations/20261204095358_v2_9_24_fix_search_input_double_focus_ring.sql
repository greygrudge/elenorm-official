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
  'v2.9.24',
  'Remove Redundant Inner Focus Ring in GlobalSearch Input',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Suppressed the global :focus-visible outline and box-shadow on the inner <input> inside .uiverse-search-field so only the clean animated focus underline renders.',
  '{"fixed": ["Added .uiverse-search-field input:focus / :focus-visible outline: none and box-shadow: none in src/styles/uiverse-primitives.css to eliminate the double focus pill inside GlobalSearch"]}'::jsonb,
  ARRAY['/', '/shop', '/search'],
  3005
)
ON CONFLICT (version) DO NOTHING;
