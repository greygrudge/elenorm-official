-- Migration: v2.9.4 Admin Site Settings Complete Audit, Real Wiring & UX Upgrade
-- Records version log entry for full settings audit, RLS/admin loader fixes,
-- TikTok/SEO/checkout wiring, and Admin Site Settings UI/UX upgrade.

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
  'v2.9.4',
  'Admin Site Settings Complete Audit, Real Wiring & UX Upgrade',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Audited all 26 Admin Site Settings tabs, fixed RLS/admin-loader persistence for documents, shipping, integrations, admin_mobile, and page_size_guide, wired TikTok, SEO title/description/favicon, and checkout integration toggles, and upgraded the Settings UI with URL tab persistence, Discard/Save bar, Ctrl+S, and live previews.',
  '[
    {"type": "fixed", "text": "Switched /admin/settings and admin order/invoice/Pathao panels to adminSettingsQueryOptions (getAdminSettings) and updated site_settings RLS for page_size_guide and integrations so saved settings persist cleanly across reloads"},
    {"type": "fixed", "text": "Hardened getSiteSettings/getAdminSettings with 2-level deep merge (mergeSettingValue) and added ALLOWED_SETTING_KEYS validation in adminUpdateSetting"},
    {"type": "improved", "text": "Wired socials.tiktok into Footer & Mobile Drawer, seo.site_title/description into homepage head(), seo.favicon_url fallback in __root.tsx, footer/brand tagline fallback, and integrations.holiday_eta/live_shipping_cost in checkout.tsx"},
    {"type": "improved", "text": "Upgraded /admin/settings with URL ?tab= persistence, Discard + Save header bar, Ctrl/Cmd+S shortcut, beforeunload guard, SocialUrlField Open links, Delivery live rate summary, SEO search snippet preview, and Hero/Featured status notices"}
  ]'::jsonb,
  ARRAY['/admin/settings', '/', '/checkout', '/product/$slug', '/admin/orders/$id'],
  2940
)
ON CONFLICT (version) DO NOTHING;
