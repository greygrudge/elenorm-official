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
  'v2.9.18',
  'UIverse Floating Back to Top Button Across Storefront',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Added a lazy-loaded floating BackToTop button using the UIverse expanding pill pattern across all storefront pages, positioned bottom-left to avoid overlapping SupportChatWidget.',
  '{"added": ["Created src/components/back-to-top.tsx with scroll > 400px reveal and reduced-motion-aware smooth scroll", "Added .uiverse-back-to-top expanding pill styles in src/styles/uiverse-primitives.css and mounted <BackToTop /> in src/routes/__root.tsx"]}'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/about', '/contact', '/account'],
  2999
)
ON CONFLICT (version) DO NOTHING;
