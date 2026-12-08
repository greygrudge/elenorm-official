-- Migration: v2.11.0 Hallmark Token Audit, Hairline Isometric Figures, 21st.dev Polish & Unslop Pass
-- Replaces hardcoded storefront surface colors with semantic design tokens,
-- adds pointer-reactive monochrome Hairline vector figures across empty/utility
-- states, refines 21st.dev editorial grid & trust badge surfaces, and fixes
-- the search focus hairline thickness.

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
  'v2.11.0',
  'Hallmark Token Audit, Hairline Figures, 21st.dev & Unslop Polish',
  '2026-12-08',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Completed a four-tool design & craft upgrade across the storefront: Hallmark token audit (eliminating hardcoded bg-white/bg-neutral surfaces), Hairline pointer-reactive monochrome isometric illustrations for empty & utility states, 21st.dev-inspired architectural grid & trust-badge polish, and Unslop copy, mobile 44px target, and search hairline refinements.',
  '[
    {"type": "improved", "text": "Hallmark audit: replaced hardcoded bg-white and hover:bg-neutral-* classes in /about, /shipping, and /wishlist with semantic bg-card, bg-background, and bg-muted tokens"},
    {"type": "added", "text": "Created Hairline pointer-reactive monochrome SVG figures (HairlineFoldedTee, HairlineParcelTracker, HairlineSignalLost, HairlineCraftLoom) in src/components/hairline/figures.tsx"},
    {"type": "improved", "text": "Wired Hairline illustrations into CartDrawer empty state, /wishlist, /offline, /track-order, /shipping, /about, and 404 NotFoundComponent"},
    {"type": "improved", "text": "Upgraded /about brand pillars to a 21st.dev-style hairline architectural grid and refined TrustBadges hover framing"},
    {"type": "fixed", "text": "Refined .uiverse-search-field::after focus underline to a crisp 1px hairline and enforced 44px+ mobile touch targets on utility CTAs"}
  ]'::jsonb,
  ARRAY['/about', '/shipping', '/wishlist', '/track-order', '/offline'],
  21100
)
ON CONFLICT (version) DO NOTHING;
