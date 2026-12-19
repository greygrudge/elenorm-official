-- Migration: v2.16.0 Canonical Design System, Editorial Storefront Elevation & Web Interface Guidelines Compliance
-- Establishes root DESIGN.md, elevates storefront layout/hairlines/focus-visible rings, eliminates all
-- transition-all, ASCII triple-dots, and clickable div/span patterns, and verifies across 4 viewports.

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
  'v2.16.0',
  'DESIGN.md Contract, Editorial Polish & Web Interface Guidelines Audit',
  '2026-12-20',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Codified ELENORM''s locked classic design system in root DESIGN.md (distilled from Saint Laurent, Nike, and Vercel DESIGN.md references), aligned storefront hero/drawer/pricing craft to 4 monochrome visual reference plates, eliminated all transition-all, ASCII triple-dots, clickable div/span patterns, and bare outline-none controls across storefront, UI primitives, and core admin forms, and verified multi-viewport responsiveness with playwright-cli.',
  '[
    {"type": "added", "text": "Created canonical root DESIGN.md codifying locked classic tokens (#000000/#FFFFFF/grayscale, Poppins, 0px radius), typography, tabular-nums, hairline rules, and motion/accessibility rules"},
    {"type": "improved", "text": "Scoped html overscroll-behavior-y: none to @media (pointer: fine) to preserve mobile pull-to-refresh, added overscroll-behavior: contain on dialogs/sheets, touch-action: manipulation on inputs/selects/textareas, and text-wrap: balance on h1/h2 in src/styles.css"},
    {"type": "improved", "text": "Enhanced PageHero to honor left alignment with equal max-w-7xl content edges and motion-press CTAs, refined CartDrawer free-delivery bar to hairline separation, and enforced tabular-nums on PriceDisplay and cart item counts"},
    {"type": "fixed", "text": "Replaced all 17 transition-all declarations across storefront, UI primitives, and admin screens with explicit compositor-friendly property transitions"},
    {"type": "fixed", "text": "Replaced all 8 ASCII triple-dot UI strings with typographic ellipsis (…) and converted the clickable backdrop div in admin-shell.tsx into a semantic button"},
    {"type": "fixed", "text": "Lowered CookieConsent banner z-index from z-[70] to z-[45] so it never obscures CartDrawer/Proceed to Checkout or modal sheets (z-50) for first-time visitors, caught during playwright-cli audit"},
    {"type": "fixed", "text": "Eliminated all bare outline-none controls across storefront routes, src/components/ui primitives, and core admin forms by pairing high-contrast focus-visible indicators and added spellCheck={false}/autoComplete attributes on non-payment forms"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/cart', '/auth', '/contact', '/track-order', '/search', '/admin'],
  21600
)
ON CONFLICT (version) DO NOTHING;
