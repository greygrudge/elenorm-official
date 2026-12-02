-- Migration: v2.9.0 Announcement Bar & Storefront Header Alignment Polish
-- Fixes the announcement bar dismiss button opacity seam, adds marquee edge fade masks,
-- tightens desktop nav link gaps, removes the empty guest notification spacer, and applies radius tokens.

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
  'v2.9.0',
  'Announcement Bar & Storefront Header Alignment Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Fixed the announcement bar dismiss button opacity seam, added smooth edge fade masks to marquee text, tightened desktop header nav spacing, removed the empty guest notification spacer, and applied theme-aware radius tokens to header action icons and the cart badge.',
  '[
    {"type": "fixed", "text": "Removed button-level opacity-85 on the announcement bar dismiss button so its background matches the bar seamlessly, and removed the empty 40px notification spacer when signed out"},
    {"type": "improved", "text": "Added horizontal edge fade masks to the announcement marquee track, tightened desktop nav link gaps (gap-3 lg:gap-4), and applied --ap-button-radius / --ap-badge-radius tokens to header icon buttons and cart badge"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact', '/account'],
  2900
)
ON CONFLICT (version) DO NOTHING;
