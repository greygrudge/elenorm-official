-- Assign missing Drop Shoulders category to the 3 uncategorized Drop Shoulder products
UPDATE public.products
SET category = 'Drop Shoulders'
WHERE id IN (
  'c59999b5-c2bf-40fd-a651-b42e441799f1',
  'e92f7ade-d6a5-4d95-adce-4644c0bc32d4',
  '517b411f-9708-4c78-b334-1bc20193f02c'
)
AND category IS NULL;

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
)
VALUES (
  'v2.9.12',
  'Storefront UX, CSP, N+1 Query & Catalog Audit Fixes',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Resolved Meta Pixel CSP form-action errors, PDP color/size stock filtering bug, mobile gallery arrows, Size Guide mobile overflow, duplicate mobile drawer Contact link, announcement marquee clipping, N+1 auth/slug loops, wasted LCP preload, and catalog category gaps.',
  '{"fixed": ["Allowed https://www.facebook.com in CSP form-action and removed duplicate Meta Pixel <noscript> from <head>", "Fixed PDP color/size stock filtering (removed || true no-op), restored visible mobile gallery arrows, and associated the custom design label/input", "Added horizontal overflow scroll and compact mobile padding to the Size Guide modal table", "Removed duplicate Contact link in the mobile drawer and clipped announcement marquee before the dismiss button", "Added aria-hidden=\"true\" to decorative icons in PDP, CartDrawer, and ProductZoom", "Assigned Drop Shoulders category to 3 uncategorized products"], "improved": ["Scoped listFeaturedProducts to query 4 featured items directly instead of loading the entire catalog, and added 60s staleTime on /shop", "Parallelized sequential getUserById loops in admin-users, audit, and api-keys functions and replaced 48-step AI slug loop with a single LIKE query", "Eliminated wasted homepage hero LCP preload when hero image is not rendered and removed node:crypto from client-reachable rust engine"]}'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/admin'],
  2993
)
ON CONFLICT (version) DO NOTHING;
