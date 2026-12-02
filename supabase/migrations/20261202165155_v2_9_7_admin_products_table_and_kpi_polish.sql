-- Migration: v2.9.7 Admin Products Table Width & Storefront View Link Fix
-- Fixes clipped Delete button on /admin/products, wires View on storefront via useStorefrontUrl(),
-- and formats Stock value KPI card cleanly.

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
  'v2.9.7',
  'Admin Products Table Width & Storefront View Link Fix',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Fixed the clipped Delete button on /admin/products by compacting View and Delete into icon buttons and truncating long product names, routed View on storefront to www.elenormbd.shop from admin.elenormbd.shop, and formatted the Stock value KPI card cleanly.',
  '[
    {"type": "fixed", "text": "Fixed horizontal table overflow clipping the Delete button on /admin/products by compacting View and Delete into icon buttons with aria-labels and bounding product title width"},
    {"type": "fixed", "text": "Wired View on storefront link via useStorefrontUrl() so clicking View from admin.elenormbd.shop opens https://www.elenormbd.shop/product/<slug>"},
    {"type": "improved", "text": "Renamed Inventory value KPI to Stock value (single-line label) with comma-formatted unit counts"}
  ]'::jsonb,
  ARRAY['/admin/products'],
  2970
)
ON CONFLICT (version) DO NOTHING;
