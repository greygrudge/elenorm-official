-- Migration: v2.8.2 Product Detail Page (PDP) UX & Mobile Upgrades
-- Adds breadcrumb navigation, full-bleed mobile gallery framing, quantity
-- stepper, native Web Share button, token-aware guarantee/spec cards, and
-- responsive related product tiles.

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
  'v2.8.2',
  'Product Detail Page Gallery, Stepper & Mobile UX',
  '2026-12-01',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Upgraded the Product Detail Page (/product/$slug) with breadcrumb navigation, tighter mobile gallery framing with rounded thumbnails, a quantity stepper, native Web Share + Save action row, token-aware delivery/specification/guarantee cards, and improved related-product tiles.',
  '[
    {"type": "added", "text": "Added Home / Shop / Category breadcrumb trail and native Web Share + Save row on PDP"},
    {"type": "added", "text": "Added tactile quantity stepper (- qty +) clamped to live variant stock so shoppers can add multiple units directly"},
    {"type": "improved", "text": "Maximized mobile gallery framing, eliminated horizontal overflow, and wired --ap-card-radius / --ap-product-card-radius across gallery, delivery, specs, and related tiles"}
  ]'::jsonb,
  ARRAY['/product/$slug'],
  2820
)
ON CONFLICT (version) DO NOTHING;
