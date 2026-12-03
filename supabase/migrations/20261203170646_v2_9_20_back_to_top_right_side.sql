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
  'v2.9.20',
  'Move Floating Back to Top Button to Right Side Globally',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Repositioned the global BackToTop floating button to bottom-[72px] right-4 so it sits cleanly on the right side above the SupportChatWidget trigger.',
  '{"improved": ["Moved BackToTop container in src/components/back-to-top.tsx from bottom-4 left-4 to bottom-[72px] right-4"]}'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/about', '/contact', '/account'],
  3001
)
ON CONFLICT (version) DO NOTHING;
