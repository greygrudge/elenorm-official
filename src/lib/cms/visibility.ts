/**
 * CXP visibility evaluator — pure function that decides whether a block
 * should render for the current visitor. Consumes the extended
 * `VISIBILITY_DEFAULT` rules from `blocks.ts` and the merged
 * `VisitorContext`. No side effects — safe to call in render.
 */
import type { BlockVisibility } from "./blocks";
import type { VisitorContext } from "./visitor-context";

// Kept in sync with CART_STORAGE_KEY in src/lib/cart.tsx (imported as a literal
// so this pure evaluator stays free of React/context imports).
const CART_STORAGE_KEY = "elenorm_cart";

function lc(x: string): string {
  return x.trim().toLowerCase();
}
function anyMatch(rule: string[] | undefined, actual: string | null | undefined): boolean {
  if (!rule || rule.length === 0) return true;
  if (!actual) return false;
  const a = lc(actual);
  return rule.map(lc).includes(a);
}
function anyOverlap(rule: string[] | undefined, actual: string[] | undefined): boolean {
  if (!rule || rule.length === 0) return true;
  if (!actual || actual.length === 0) return false;
  const set = new Set(actual.map(lc));
  return rule.some((r) => set.has(lc(r)));
}
function referrerMatch(rule: string[] | undefined, actual: string | null): boolean {
  if (!rule || rule.length === 0) return true;
  if (!actual) return false;
  const host = actual.toLowerCase();
  return rule.some((r) => {
    const domain = lc(r).replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    return host === domain || host.endsWith("." + domain);
  });
}

export function isVisibleForVisitor(
  vis: BlockVisibility,
  ctx: VisitorContext,
): boolean {
  // Audience
  if (vis.audience === "guest" && ctx.is_logged_in) return false;
  if (vis.audience === "logged_in" && !ctx.is_logged_in) return false;

  // Time window
  const now = Date.now();
  if (vis.starts_at && new Date(vis.starts_at).getTime() > now) return false;
  if (vis.ends_at && new Date(vis.ends_at).getTime() < now) return false;

  // Device
  if (vis.devices && vis.devices.length > 0 && !vis.devices.includes(ctx.device)) {
    return false;
  }

  // Geo / locale
  if (!anyMatch(vis.countries, ctx.country)) return false;
  if (!anyMatch(vis.languages, ctx.language)) return false;
  if (!anyMatch(vis.currencies, ctx.currency)) return false;

  // Marketing attribution
  if (!referrerMatch(vis.referrer_domains, ctx.referrer_domain)) return false;
  if (!anyMatch(vis.utm_sources, ctx.utm_source)) return false;
  if (!anyMatch(vis.utm_mediums, ctx.utm_medium)) return false;
  if (!anyMatch(vis.utm_campaigns, ctx.utm_campaign)) return false;

  // Segments
  if (vis.segments && vis.segments.length > 0) {
    const match = vis.segments.some((seg) => {
      if (seg === "returning") return ctx.is_returning;
      if (seg === "vip") return ctx.is_vip;
      if (seg === "new") return ctx.is_logged_in && ctx.orders_count === 0;
      if (seg === "abandoned_cart") {
        try {
          // The cart is persisted by CartProvider as a plain array under
          // CART_STORAGE_KEY — not `{ items: [] }` under "cart".
          const raw =
            typeof window !== "undefined"
              ? window.localStorage.getItem(CART_STORAGE_KEY)
              : null;
          if (!raw) return false;
          const parsed = JSON.parse(raw) as unknown;
          return Array.isArray(parsed) && parsed.length > 0;
        } catch {
          return false;
        }
      }
      return false;
    });
    if (!match) return false;
  }

  // Purchase history
  if (typeof vis.min_orders === "number" && ctx.orders_count < vis.min_orders) return false;
  if (typeof vis.max_orders === "number" && ctx.orders_count > vis.max_orders) return false;
  if (
    typeof vis.min_total_spent_bdt === "number" &&
    ctx.total_spent_bdt < vis.min_total_spent_bdt
  ) {
    return false;
  }

  // Wishlist / browsing history
  if (vis.requires_wishlist && ctx.wishlist_ids.length === 0) return false;
  if (!anyOverlap(vis.viewed_categories_any, ctx.viewed_categories)) return false;

  // Customer groups
  if (!anyOverlap(vis.customer_groups_any, ctx.customer_groups)) return false;

  return true;
}
