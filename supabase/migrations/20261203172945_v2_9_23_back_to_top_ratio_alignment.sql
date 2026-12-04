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
  'v2.9.23',
  'Align Back to Top Floating Button Ratio with Support Widget',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Matched .uiverse-back-to-top to 44x44px (1:1 with SupportChatWidget) with proportional 3px halo and right-aligned flex container at bottom-[72px] right-4.',
  '{"improved": ["Sized .uiverse-back-to-top to 44x44px (expanding to 128px on hover) with proportional 3px ring to match SupportChatWidget''s 44x44px footprint and center axis", "Right-aligned the floating BackToTop wrapper at bottom-[72px] right-4 for a clean 12px vertical gap"]}'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/about', '/contact', '/account'],
  3004
)
ON CONFLICT (version) DO NOTHING;
