-- Migration: v2.9.2 Admin Settings UTF-8 Encoding & Mojibake Fix
-- Restores double-encoded Windows-1252/UTF-8 mojibake strings in Admin Site Settings
-- back to clean UTF-8 characters (—, …, “, ”, ৳, →, ●, ✨).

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
  'v2.9.2',
  'Admin Settings UTF-8 Encoding & Mojibake Fix',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Decoded double-encoded UTF-8 mojibake (â€”, â€¦, â€œ, à§³, â†’, â—) across Admin Site Settings back to clean UTF-8 characters (—, …, “, ৳, →, ●).',
  '[
    {"type": "fixed", "text": "Restored all double-encoded Windows-1252/UTF-8 mojibake strings in src/routes/_authenticated/admin/settings.tsx back to clean UTF-8 typography and Taka symbols"}
  ]'::jsonb,
  ARRAY['/admin/settings'],
  2920
)
ON CONFLICT (version) DO NOTHING;
