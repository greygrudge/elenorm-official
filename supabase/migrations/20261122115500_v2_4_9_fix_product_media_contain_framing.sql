-- Migration: v2.4.9 Fix Product Media Framing & Contain Fit
-- Appends release record documenting standardisation of product media fit to contain with 0.5rem safe padding.

INSERT INTO public.version_logs (
  version,
  release_date,
  category,
  impact_level,
  title,
  summary,
  author,
  affected_routes,
  changes,
  sort_index
) VALUES (
  'v2.4.9',
  '2026-11-22',
  'UI/UX Optimization',
  'Patch / Bugfix',
  'Storefront Product Media Framing: Permanent Elimination of Image Cropping and Sleeves Clipping',
  'Resolved t-shirt side cropping and over-zooming across all storefront product cards and rails. Standardized product media fit to contain with 0.5rem safe padding and unified card canvas backgrounds across appearance presets, ensuring full sleeve, collar, and hem visibility regardless of original image aspect ratio.',
  'Antigravity Lead Agent',
  ARRAY['/', '/shop', '/search', '/wishlist'],
  '[
    {"type":"fixed","text":"Aspect Ratio & Framing: Changed product-media-fit from cover to contain across appearance tokens, ensuring 100% full garment visibility without edge clipping"},
    {"type":"fixed","text":"Padding Alignment: Added 0.5rem (8px) breathing room to product media utilities and tiles so drop-shoulder sleeves never touch card borders"},
    {"type":"improved","text":"Hover Zoom Restraint: Tamed hover image-zoom scale from 1.04 to 1.02 to prevent hover magnification from bleeding beyond container boundaries"},
    {"type":"improved","text":"Card Background Unification: Set product-media-bg to pure white matching the card surface so image backgrounds blend seamlessly"}
  ]'::jsonb,
  2510
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  category = EXCLUDED.category,
  impact_level = EXCLUDED.impact_level,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date,
  sort_index = EXCLUDED.sort_index;
