-- Migration: v2.8.5 Customer Account Dashboard Polish
-- Applies theme-aware card/badge/input tokens across /account, adds live wishlist count,
-- fixes active underline tab radius in Uiverse Studio, and deduplicates area/district formatting.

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
  'v2.8.5',
  'Customer Account Dashboard Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Polished /account with theme-aware card, badge, and input tokens, live wishlist count, clean underline tabs, and deduplicated delivery address formatting.',
  '[
    {"type": "added", "text": "Live wishlist item count in the account KPI grid via useWishlist() and card containers for Username and Notifications sections"},
    {"type": "improved", "text": "Applied --ap-card-radius, --ap-card-shadow, --ap-badge-radius, and --ap-input-radius tokens across /account while preserving classic 0px fallback, plus tab icons, order row chevrons, formatted dates, dark-mode-safe status badges, and deduplicated area/district formatting"},
    {"type": "fixed", "text": "Fixed active account tab pill border-radius clashing with the bottom underline border in Uiverse Studio"}
  ]'::jsonb,
  ARRAY['/account'],
  2850
)
ON CONFLICT (version) DO NOTHING;
