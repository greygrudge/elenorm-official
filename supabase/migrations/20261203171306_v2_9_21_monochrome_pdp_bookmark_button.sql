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
  'v2.9.21',
  'Monochrome Token Styling for PDP Bookmark Save Button',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Restyled .uiverse-bookmark-btn from neon pink/purple to ELENORM''s monochrome var(--background) / var(--foreground) / var(--border) tokens with uppercase tracking and distinct aria-pressed="true" inverted Saved state.',
  '{"improved": ["Replaced pink/purple gradient on .uiverse-bookmark-btn with monochrome background, border, and foreground tokens matching the PDP Quantity and Share controls", "Added distinct inverted Saved state styling for [aria-pressed=\"true\"]"]}'::jsonb,
  ARRAY['/product/$slug'],
  3002
)
ON CONFLICT (version) DO NOTHING;
