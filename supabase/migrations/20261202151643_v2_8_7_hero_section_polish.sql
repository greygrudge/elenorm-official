-- Migration: v2.8.7 Hero Section Typography, Eyebrow Badge & CTA Polish
-- Frames PageHero eyebrow in a token-aware badge (--ap-badge-radius), balances display/subheading
-- typography to eliminate single-word widow lines, and adds a directional arrow to the primary CTA.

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
  'v2.8.7',
  'Hero Section Typography, Eyebrow Badge & CTA Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Refined PageHero with a token-aware eyebrow badge, balanced display and subheading typography (eliminating 1-word widow wraps), tighter vertical rhythm, and an animated directional arrow on the primary CTA.',
  '[
    {"type": "improved", "text": "Framed PageHero eyebrow in a token-aware badge (--ap-badge-radius) with subtle indicator dot, preserving 0px square framing in Classic mode and pill framing in Uiverse Studio"},
    {"type": "improved", "text": "Added text-balance and widened subheading container to max-w-2xl to eliminate single-word widow lines, refined display tracking (-0.025em), and added a directional ArrowRight micro-interaction to the primary CTA"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact'],
  2870
)
ON CONFLICT (version) DO NOTHING;
