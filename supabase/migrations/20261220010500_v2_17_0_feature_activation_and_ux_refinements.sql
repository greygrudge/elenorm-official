-- Migration: v2.17.0 Storefront Feature Activation & Live-Audit UX Refinements
-- Fixes Notification Center infinite loading, bell early empty label, shop density toggle,
-- variant image sync in Cart Drawer/Cart, and mobile/desktop header discoverability. Activates
-- customer loyalty tier progress on /account, promo code parity & ProductCard upsells on /cart,
-- and one-click Apply Size in Interactive Fit Finder.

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
  'v2.17.0',
  'Feature Activation & Live-Audit UX Refinements',
  '2026-12-20',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Resolved issues discovered during the live browser audit of www.elenormbd.shop and surfaced existing dormant features directly to shoppers: fixed Notification Center stuck loading, bell loading label, shop density toggle (3 vs 4 columns), color-variant cart thumbnails, PDP above-the-fold CTAs, toast overlap, and mobile sticky bar clipping; activated mobile search, desktop Track Order & Wishlist header links, customer loyalty tier progress on /account, promo code parity & interactive ProductCard upsells on /cart, and one-click Apply Size inside the Interactive Fit Finder.',
  '[
    {"type": "fixed", "text": "Fixed infinite loading loop on /account/notifications by storing useServerFn in a ref, debouncing search, and guarding effects with cancellation + reloadKey"},
    {"type": "fixed", "text": "Fixed CustomerNotificationBell showing \"You''re all caught up\" while loading skeleton rows are still visible"},
    {"type": "fixed", "text": "Fixed /shop grid density toggle so Comfortable renders 3 columns and Compact renders 4 columns instead of near-identical widths"},
    {"type": "fixed", "text": "Synced PDP gallery image to chosen color variant and passed the active variant image into cart items so Cart Drawer and /cart show the selected color thumbnail"},
    {"type": "fixed", "text": "Hardened BackToTop scroll behavior across window/documentElement and prevented mobile AnnouncementBar dismissal overlap"},
    {"type": "fixed", "text": "Moved Toaster to bottom-left to eliminate overlap with centered ELENORM logo and right-docked Cart Drawer; prevented review breakdown percentage wrapping"},
    {"type": "added", "text": "Added mobile Search icon trigger, desktop Track Order nav link, and desktop Wishlist badge icon to the storefront Header"},
    {"type": "added", "text": "Activated customer-facing ELENORM Member Tier progress card on /account powered by existing loyalty thresholds (New, Returning, Frequent, VIP)"},
    {"type": "added", "text": "Added collapsible Promo Code validation with checkout session persistence and interactive ProductCard upsells on /cart"},
    {"type": "improved", "text": "Repositioned PDP detailed Nationwide Delivery block below primary CTAs so Add to Cart and Buy Now sit higher above the fold, added tabular-nums on PDP pricing, added IntersectionObserver hiding on /cart mobile sticky Checkout bar, surfaced Quick View \"View full details →\" in the sticky footer, and added one-click \"Apply Size\" inside the Interactive Fit Finder while suppressing redundant size-table text"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/product/$slug', '/cart', '/account', '/account/notifications'],
  21700
)
ON CONFLICT (version) DO NOTHING;
