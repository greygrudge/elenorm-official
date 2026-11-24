-- Migration: v2.5.4 Phase 2 Storefront UX, Conversion & Accessibility
-- Upgrades ProductCard quick size select, Cart Drawer promo + Save to Wishlist, PDP fixed bottom bar + Fit Finder, polite aria-live announcements, and WCAG AA contrast across presets.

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
  'v2.5.4',
  'Phase 2 Storefront Conversion, Fit Finder & Accessibility Audit',
  '2026-11-25',
  'Storefront & Products',
  'Design Systems Lead',
  'Feature Update',
  'Elevated storefront UX and WCAG AA accessibility: converted ProductCard size availability strips into interactive quick-select size triggers pre-populating Quick View, added inline promo validation and one-tap Save to Wishlist in Cart Drawer with checkout session carryover, shipped an interactive Fit Finder inside SizeGuideModal, fixed the PDP mobile sticky CTA positioning, added polite aria-live announcements, and fixed muted contrast on Astryx and Nordic presets.',
  '[
    {"type": "added", "text": "Interactive size quick-select buttons in ProductCard hover/focus bar opening QuickViewModal pre-selected on the chosen size (with SPA PDP fallback)"},
    {"type": "added", "text": "Inline collapsible promo code validator in CartDrawer (carrying verified codes seamlessly to /checkout) plus one-tap Save to Wishlist on cart line items"},
    {"type": "added", "text": "Interactive Fit Finder (height, weight, fit preference) inside SizeGuideModal with live chest/length matching row highlight"},
    {"type": "added", "text": "Reusable dialog focus-trap hook (src/lib/focus-trap.ts) and polite aria-live status announcements across cart count, shop filter count, PDP stock, and promo feedback"},
    {"type": "fixed", "text": "Changed PDP sticky mobile purchase bar to fixed bottom positioning so hidden state leaves zero phantom gap above Footer"},
    {"type": "fixed", "text": "Darkened Astryx and Nordic muted-foreground tokens to guarantee >= 6.0:1 WCAG AA contrast on muted surfaces"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/*', '/cart', '/checkout'],
  2570
)
ON CONFLICT DO NOTHING;
