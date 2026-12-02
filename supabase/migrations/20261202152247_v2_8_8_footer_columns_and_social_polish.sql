-- Migration: v2.8.8 Footer Multi-Column Architecture & Social Chip Polish
-- Upgrades the storefront Footer from a sparse 2-column layout to a balanced 12-column
-- editorial grid (Brand, Shop, Support, Legal) with framed token-aware social chips.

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
  'v2.8.8',
  'Footer Multi-Column Architecture & Social Chip Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Upgraded the storefront Footer from a sparse 2-column layout to a balanced 12-column editorial grid (Brand, Shop, Support, and Legal) with framed token-aware social chips.',
  '[
    {"type": "improved", "text": "Expanded Footer columns layout to a balanced 4-section responsive grid (Brand, Shop, Support, Legal) eliminating empty right-hand whitespace on desktop"},
    {"type": "improved", "text": "Unified footer social links with SocialIcon chips (--ap-button-radius) so WhatsApp and social icons match the active theme"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact', '/account'],
  2880
)
ON CONFLICT (version) DO NOTHING;
