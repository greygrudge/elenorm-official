-- Migration: v2.8.0 Pro Appearance Studio & Full Storefront Look-and-Feel Customization
-- Records the 4-phase Appearance System upgrade (SSR scoped overrides, independent
-- Light/Dark token customization, custom presets CRUD, 10-snapshot rollback history,
-- full header/grid/card/hero/footer structural controls, and Multi-Surface Pro Studio).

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
  'v2.8.0',
  'Pro Appearance Studio & Full Storefront Customization',
  '2026-12-01',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Upgraded ELENORM''s Appearance system so 100% of storefront and admin look-and-feel is customizable from Admin → Settings → Appearance with zero-FOUC SSR override delivery, independent Light & Dark mode overrides, custom preset CRUD, 10-snapshot rollback history, structural layout/card controls, and a Multi-Surface Pro Live Studio while keeping Classic Monochrome preserved.',
  '[
    {"type": "improved", "text": "Phase 1: Scoped SSR override styles to surface and color-mode selectors (html[data-surface][data-theme]:not(.dark) / .dark) across both storefront and admin, and wired all --ap-* tokens into Button, Input, Textarea, Card, Dialog, Sheet, SectionHeader, PageHero, and ProductCard"},
    {"type": "added", "text": "Phase 2: Added independent Light/Dark override tokens, Color Mode settings (light/dark/system/visitor-toggle) with storefront Sun/Moon toggle, Custom Presets CRUD, JSON import/export, and automatic 10-snapshot rollback history"},
    {"type": "added", "text": "Phase 3: Wired full storefront structural controls (header behavior/surface/layout, announcement bar toggle, desktop/mobile grid columns, card styles/hover effects, granular card badges/actions, hero height/alignment, and minimal/column footer)"},
    {"type": "improved", "text": "Phase 4: Upgraded Admin → Settings → Appearance with an 8-tab Pro Studio, real-time WCAG AA/AAA contrast checker, and Multi-Surface Live Preview (Desktop/Mobile, Light/Dark, Storefront/PDP/Checkout/Admin, plus session Draft Mode)"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/checkout', '/admin/settings'],
  2800
)
ON CONFLICT (version) DO NOTHING;
