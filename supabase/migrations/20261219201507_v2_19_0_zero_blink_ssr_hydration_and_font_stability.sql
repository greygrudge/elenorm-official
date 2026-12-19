-- Migration: v2_19_0_zero_blink_ssr_hydration_and_font_stability
-- Created (UTC): 2026-12-19T20:15:07.000Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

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
  'v2.19.0',
  'Zero-Blink SSR Query Hydration, Font Stability & Layout Shift Elimination',
  '2026-12-20',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Eliminated the opening blank-screen blink on storefront loads by dehydrating and hydrating the SSR TanStack Query cache across the client boundary, guarding redundant auth-state invalidations, preloading all active font weights with font-size-adjust: from-font, removing footer placeholder height swaps, deferring CartDrawer until opened, and stabilizing announcement bar dismissal and homepage LCP preloading.',
  '[
    {"type": "fixed", "text": "Wired SSR dehydrate/hydrate for TanStack Query inside src/router.tsx (serialized JSON with client clock-delta normalization) so useSuspenseQuery routes paint straight from SSR data with zero opening blank-out or skeleton flash on / and /shop"},
    {"type": "fixed", "text": "Guarded supabase.auth.onAuthStateChange in __root.tsx against INITIAL_SESSION and duplicate SIGNED_IN events for already-authenticated users so initial load and tab focus never trigger redundant router.invalidate() reloads"},
    {"type": "fixed", "text": "Replaced the guessed-height deferred_footer placeholder swap in site-chrome.tsx (which caused a ~110px contraction) with real SSR footer markup using CSS content-visibility: auto and contain-intrinsic-size: auto 340px"},
    {"type": "fixed", "text": "Unified root PWA queryKey to [\"pwa-settings\"] (with 5m staleTime) and SSR-prefetched campaignBannerQueryOptions and footer trust badges in parallel, eliminating duplicate initial /_serverFn/ RPC calls"},
    {"type": "fixed", "text": "Added pre-paint data-ann-dismissed handling in the blocking theme-init script and styles.css so dismissed announcement bars never flash and collapse by 36px, and estimated initial marquee duration deterministically to stop mid-cycle snaps"},
    {"type": "improved", "text": "Preloaded Inter 500 (for active themes) and Poppins 600 (for classic/bold) alongside existing 400/500/600 weights and added font-size-adjust: from-font on html for zero-shift font swaps"},
    {"type": "improved", "text": "Mounted CartDrawer on demand via CartDrawerHost and gated cart-drawer shipping-zones fetching on isOpen to trim initial JS and network work on / and /shop"},
    {"type": "improved", "text": "Added fetchPriority=\"high\" on the homepage LCP image preload and fell back to the first visible product image when no hero background image is configured"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/search', '/checkout', '/about', '/contact', '/shipping'],
  21900
)
ON CONFLICT (version) DO NOTHING;
