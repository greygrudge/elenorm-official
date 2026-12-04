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
  'v2.9.25',
  'Fix GlobalSearch Crash While Typing Query',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Fixed a TypeError ("Cannot read properties of undefined (reading ''products'')") in GlobalSearch when typing a query before searchQ.data resolved, by adding loading/error states and defensive array guards.',
  '{"fixed": ["Added !searchQ.data loading state (using .uiverse-dots-loader) and searchQ.isError retry state in src/components/global-search.tsx before rendering ResultGroups", "Added defensive nullish fallbacks for products and categories in ResultGroups, flat hits, and src/routes/search.tsx"]}'::jsonb,
  ARRAY['/', '/shop', '/search'],
  3006
)
ON CONFLICT (version) DO NOTHING;
