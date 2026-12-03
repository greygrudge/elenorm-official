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
  'v2.9.15',
  'UIverse Expanding Logout Button on Account Page',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the Account page Sign out button with the UIverse expanding circle-to-pill Logout button (.uiverse-logout-btn) featuring hover/focus-visible expansion and tactile press feedback.',
  '{"improved": ["Added .uiverse-logout-btn expanding circle-to-pill styles in src/styles/uiverse-primitives.css without styled-components", "Updated /account Sign out button in src/routes/account.index.tsx to use .uiverse-logout-btn with accessible aria-label and focus-visible support"]}'::jsonb,
  ARRAY['/account'],
  2996
)
ON CONFLICT (version) DO NOTHING;
