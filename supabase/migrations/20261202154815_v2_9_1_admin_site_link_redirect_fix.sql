-- Migration: v2.9.1 Admin Portal Site Link Cross-Domain Fix
-- Adds getStorefrontUrl()/useStorefrontUrl() in admin-host.ts and updates all AdminShell
-- and AdminMobileNavDrawer Site links so admin.elenormbd.shop opens https://www.elenormbd.shop/.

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
  'v2.9.1',
  'Admin Portal Site Link Cross-Domain Fix',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Fixed the Admin sidebar and mobile drawer Site link so clicking it from admin.elenormbd.shop opens https://www.elenormbd.shop/ instead of looping back to /admin.',
  '[
    {"type": "added", "text": "Added getStorefrontUrl() and useStorefrontUrl() helpers in src/lib/admin-host.ts to resolve the public storefront origin from any admin.* subdomain"},
    {"type": "fixed", "text": "Updated all Site links in AdminShell and AdminMobileNavDrawer to use useStorefrontUrl() so admin.elenormbd.shop opens https://www.elenormbd.shop/ cleanly"}
  ]'::jsonb,
  ARRAY['/admin', '/admin/settings'],
  2910
)
ON CONFLICT (version) DO NOTHING;
