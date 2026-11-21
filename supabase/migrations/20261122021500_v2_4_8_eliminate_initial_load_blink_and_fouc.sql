-- Migration: v2.4.8 Eliminate Initial Load Blink & FOUC
-- Appends release record documenting above-the-fold instant paint, theme synchronous head init, and CLS zeroing.

INSERT INTO public.version_logs (
  version,
  release_date,
  category,
  impact_level,
  title,
  summary,
  author,
  affected_routes,
  changes,
  sort_index
) VALUES (
  'v2.4.8',
  '2026-11-22',
  'UI/UX Optimization',
  'Patch / Bugfix',
  'Core Web Vitals & Instant First Paint: Permanent Elimination of FOUC and Above-The-Fold Blank Blink',
  'Eliminated the initial load blink and theme flash across the platform: introduced synchronous inline data-theme resolution in HTML head, SSR-rendered data-theme on html element, disabled animation delays and eager-loaded initial images on above-the-fold content, added instant viewport intersection checks to useInView, and preloaded trust guarantees during SSR to achieve zero layout shift (CLS = 0).',
  'Antigravity Lead Agent',
  ARRAY['/', '/shop', '/search', '/wishlist', '/admin/*'],
  '[
    {"type":"fixed","text":"Above-The-Fold Reveal State: Removed inline opacity:0 during initial render on above-the-fold elements and added instant mount viewport check in useInView to prevent artificial delays"},
    {"type":"fixed","text":"Zero FOUC & Theme Flash: Server-rendered data-theme attribute directly on html element and added synchronous blocking inline theme initialization in head before stylesheets parse"},
    {"type":"improved","text":"LCP & Skeleton Flicker Elimination: Fixed priority flag inheritance on ProductCard and eager-loaded above-the-fold product cards to eliminate image skeleton flickers"},
    {"type":"improved","text":"CLS Reduction: Pre-warmed trustBadgesQueryOptions in homepage loader so trust guarantees render synchronously in SSR HTML with zero post-hydration layout shift"}
  ]'::jsonb,
  2500
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  category = EXCLUDED.category,
  impact_level = EXCLUDED.impact_level,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date,
  sort_index = EXCLUDED.sort_index;
