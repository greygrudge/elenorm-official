-- Migration: v2.9.8 Admin Emails Console & Transactional Email Template Upgrade
-- Upgrades /admin/emails with URL ?tab= persistence, searchable logs, clickable variable chips,
-- and Desktop/Mobile preview switcher; upgrades email.server.ts with Poppins font, TikTok link,
-- dark-mode contrast classes, and flexible-width CTA buttons.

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
) VALUES (
  'v2.9.8',
  'Admin Emails Console & Transactional Email Template Upgrade',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Upgraded /admin/emails with URL ?tab= persistence, searchable email logs with Refresh, clickable {{variable}} insert chips, an Unsaved indicator, and a Desktop/Mobile (390px) live preview switcher; upgraded email.server.ts templates with Google Fonts Poppins, TikTok social footer link, improved dark-mode contrast classes, and flexible-width CTA buttons.',
  '[
    {"type": "added", "text": "Added URL ?tab= persistence, live search input + Refresh button on Email Log, clickable {{variable}} insert buttons, Unsaved badge, and Desktop/Mobile (390px) live preview switcher on /admin/emails"},
    {"type": "improved", "text": "Upgraded email.server.ts base layout with Google Fonts Poppins stylesheet, TikTok footer link from site_settings, dark-mode .fg-link/.fg-mute contrast classes, and flexible min-width CTA buttons"}
  ]'::jsonb,
  ARRAY['/admin/emails'],
  2980
)
ON CONFLICT (version) DO NOTHING;
