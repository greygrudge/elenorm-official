-- Migration: v2.7.0 Uiverse Studio Appearance Preset & Storefront Visual Redesign
-- Records the consolidated 5-phase ELENORM Uiverse Studio visual redesign release
-- while keeping Classic Monochrome (black/white, Poppins, 0px radius) 100% preserved.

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
  'v2.7.0',
  'Uiverse Studio Appearance Preset & Storefront Kinetic Redesign',
  '2026-11-29',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Shipped the switchable Uiverse Studio appearance preset (id: "uiverse") across Light and Dark modes with modular pure-CSS kinetic primitives, frosted-glass navigation, tactile form controls, compositor-only loaders/shimmers, and full WCAG AA, 390px mobile, and prefers-reduced-motion accessibility compliance while preserving Classic Monochrome as the untouched baseline.',
  '[
    {"type": "added", "text": "Phase 1: Registered UIVERSE_APPEARANCE (\"Uiverse Studio\", id \"uiverse\") in the appearance registry and ThemeMode, plus src/styles/uiverse-primitives.css with scoped Light/Dark tokens, continuous radii, layered ambient shadows, and reduced-motion guards"},
    {"type": "improved", "text": "Phase 2: Upgraded Button, Input, Textarea, ElenormToggle, Checkbox, Badge, and storefront CTAs/chips/fields under [data-theme=\"uiverse\"] with compositor-only sweep fills, focus beams, SVG stroke-dashoffset checkmarks, and spring toggle thumbs"},
    {"type": "added", "text": "Phase 3: Built pure-CSS BrandLoader for checkout, search, and upload overlays; upgraded diagonal skeleton shimmers and scaleX route progress; added Free Shipping tracker glow and tactile wishlist/bag micro-feedback"},
    {"type": "improved", "text": "Phase 4: Redesigned ProductCard with border illumination, garment zoom, floating frosted-glass size bar, and Buy Now reveal; added frosted-glass sticky header, sliding nav indicators, glowing Cmd+K search trigger, and CSS-only hero dot/grid patterns"},
    {"type": "fixed", "text": "Phase 5: Verified 390px mobile zero-overflow, 44px storefront touch targets, :focus-visible outline and radius preservation, WCAG AA Light/Dark contrast (including dark-mode destructive tokens and checkout payment cards), and reduced-motion suppression via live Chromium CDP audit"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/cart', '/checkout', '/search', '/auth', '/admin/settings'],
  2700
)
ON CONFLICT (version) DO NOTHING;
