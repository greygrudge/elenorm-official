-- Migration: v2.8.1 Mobile Product Card UX & Framing Polish
-- Hides the redundant floating size-select bar on mobile (< 640px) so product
-- photography is never clipped or obscured, minimizes mobile image padding,
-- and refines 2-column mobile spacing and price/rating wrapping.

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
  'v2.8.1',
  'Mobile Storefront Card Framing & UX Polish',
  '2026-12-01',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Improved mobile product card presentation across Uiverse Studio and Shop/Homepage grids by hiding the redundant floating size bar on mobile (<640px), eliminating inner frame/image padding squeeze, refining the 44px wishlist tap-target pill, and tightening 2-column mobile grid gaps.',
  '[
    {"type": "fixed", "text": "Hidden floating quick-size bar on mobile (<640px) so product images render 100% unobstructed while QuickView modal and PDP handle size selection"},
    {"type": "improved", "text": "Reduced mobile product image padding and 2-column grid gaps so garments fill the 4:5 card frame cleanly on 390px screens"},
    {"type": "improved", "text": "Wrapped mobile price/rating row and refined 44px wishlist touch target pill to prevent visual crowding"}
  ]'::jsonb,
  ARRAY['/', '/shop'],
  2810
)
ON CONFLICT (version) DO NOTHING;
