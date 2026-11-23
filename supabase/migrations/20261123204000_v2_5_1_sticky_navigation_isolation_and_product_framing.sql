-- Migration: v2.5.1 Sticky Navigation Stacking Isolation & Product Framing Verification
-- Fortified sticky header opacity, stacking context isolation, and verified product card framing.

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
  'v2.5.1',
  'Sticky Navigation Stacking Isolation & Product Framing Verification',
  '2026-11-23',
  'UI/UX Optimization',
  'Antigravity Systems Architect',
  'Patch / Bugfix',
  'Hardened the sticky navigation surface against GPU compositing bleed-through and layer collisions using inline SSR background enforcement, stacking context isolation, and backface containment. Verified full garment framing with zero sleeve cropping on all storefront product grids.',
  '[
    {"type": "fixed", "text": "Eliminated sticky header content collision where scrolled section headers could bleed through navigation links under specific GPU compositing scenarios"},
    {"type": "fixed", "text": "Added inline SSR background-color enforcement on the header tag to guarantee opacity prior to stylesheet execution"},
    {"type": "fixed", "text": "Enforced CSS isolation: isolate and backface-visibility: hidden on sticky header across all themes to prevent 3D-transformed product cards from penetrating the sticky navbar layer"},
    {"type": "improved", "text": "Verified product card framing standards ensuring sleeves, hems, and graphics remain fully visible with safe canvas padding"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/*'],
  2541
)
ON CONFLICT DO NOTHING;
