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
  'v2.9.22',
  'Match PDP Share Button Style & Show Only Configured Social Apps',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Styled .uiverse-share-btn to match ELENORM''s monochrome PDP controls and updated its hover icon tray to display only the social link apps actually configured in site settings.',
  '{"improved": ["Matched .uiverse-share-btn in src/styles/uiverse-primitives.css to ELENORM monochrome var(--background)/var(--foreground)/var(--border) tokens and uppercase tracking", "Replaced hardcoded Twitter/CodePen/GitHub SVGs in src/routes/product.$slug.tsx with dynamic icons for only the configured social links (Facebook, Instagram, YouTube, TikTok, WhatsApp)"]}'::jsonb,
  ARRAY['/product/$slug'],
  3003
)
ON CONFLICT (version) DO NOTHING;
