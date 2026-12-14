/**
 * Microsoft Clarity SDK helper — Consent API v2, project ID allowlist validation,
 * route allowlist guards, privacy-safe identity, session tagging, and friction upgrades.
 *
 * Browser-only calls are strict SSR/node-safe no-ops. Zero external or Node deps.
 */

export const CLARITY_ID_RE = /^[a-zA-Z0-9]{6,20}$/;

export type ClarityRouteGroup =
  | "home"
  | "catalog"
  | "pdp"
  | "cart"
  | "checkout"
  | "wishlist"
  | "track_order"
  | "content";

export type ClarityCartTier = "empty" | "under_1500" | "1500_3500" | "3500_plus";
export type ClarityViewport = "mobile" | "tablet" | "desktop";

export type ClarityConsentV2State = {
  ad_Storage: "granted" | "denied";
  analytics_Storage: "granted" | "denied";
};

export type ClaritySessionTags = {
  appearance_preset?: string;
  auth_state?: "authenticated" | "guest";
  route_group?: ClarityRouteGroup;
  cart_tier?: ClarityCartTier;
  cart_items_count?: string;
  shipping_zone?: "dhaka" | "outside_dhaka";
  coupon_applied?: "yes" | "no";
  device_viewport?: ClarityViewport;
};

declare global {
  interface Window {
    clarity?: (...args: unknown[]) => void;
  }
}

export function isValidClarityId(id: string | null | undefined): boolean {
  if (typeof id !== "string") return false;
  return CLARITY_ID_RE.test(id.trim());
}

/**
 * Defense-in-depth route guard: Clarity must never initialize or send signals
 * on Admin or Auth surfaces even if mounted outside the root isStorefront check.
 */
export function isClarityAllowedRoute(pathname: string | null | undefined): boolean {
  const p = (pathname ?? "").trim().toLowerCase();
  if (!p) return true;
  if (p.startsWith("/admin") || p.startsWith("/auth") || p.startsWith("/_authenticated")) {
    return false;
  }
  return true;
}

export function classifyRouteGroup(pathname: string): ClarityRouteGroup {
  const p = pathname.split("?")[0].toLowerCase();
  if (p === "/" || p === "") return "home";
  if (p === "/shop" || p.startsWith("/shop/") || p === "/search") return "catalog";
  if (p.startsWith("/product/")) return "pdp";
  if (p === "/cart") return "cart";
  if (p === "/checkout" || p.startsWith("/order/")) return "checkout";
  if (p === "/wishlist") return "wishlist";
  if (p === "/track-order") return "track_order";
  return "content";
}

export function classifyCartTier(subtotalBdt: number, itemCount: number): ClarityCartTier {
  if (itemCount <= 0 || subtotalBdt <= 0) return "empty";
  if (subtotalBdt < 1500) return "under_1500";
  if (subtotalBdt < 3500) return "1500_3500";
  return "3500_plus";
}

export function classifyViewport(width: number): ClarityViewport {
  if (width < 768) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

function getClarityFn(): ((...args: unknown[]) => void) | null {
  if (typeof window === "undefined") return null;
  return typeof window.clarity === "function" ? window.clarity : null;
}

function isRoutePermitted(): boolean {
  if (typeof window === "undefined") return false;
  return isClarityAllowedRoute(window.location?.pathname ?? "/");
}

export function clarityConsentV2(state: ClarityConsentV2State): boolean {
  const fn = getClarityFn();
  if (!fn || !isRoutePermitted()) return false;
  try {
    fn("consentv2", state);
    return true;
  } catch {
    return false;
  }
}

export function claritySet(key: string, value: string | string[]): boolean {
  const fn = getClarityFn();
  if (!fn || !isRoutePermitted()) return false;
  const k = key.trim().slice(0, 64);
  if (!k) return false;
  try {
    const cleanVal = Array.isArray(value)
      ? value.map((v) => String(v).trim().slice(0, 120)).filter(Boolean)
      : String(value).trim().slice(0, 120);
    if (!Array.isArray(cleanVal) && !cleanVal) return false;
    fn("set", k, cleanVal);
    return true;
  } catch {
    return false;
  }
}

export function clarityEvent(name: string): boolean {
  const fn = getClarityFn();
  if (!fn || !isRoutePermitted()) return false;
  const clean = name.trim().slice(0, 80);
  if (!clean) return false;
  try {
    fn("event", clean);
    return true;
  } catch {
    return false;
  }
}

/**
 * Attaches an opaque internal identifier (`customId` = Supabase UUID) and
 * page path without ever forwarding raw email, phone number, or display name.
 */
export function clarityIdentify(
  customId: string,
  customSessionId?: string,
  customPageId?: string,
): boolean {
  const fn = getClarityFn();
  const id = customId.trim();
  if (!fn || !id || !isRoutePermitted()) return false;
  // Extra PII safety guard: refuse raw email-like strings or phone-number strings.
  if (id.includes("@") || /^\+?\d{7,}$/.test(id.replace(/[\s-]/g, ""))) {
    return false;
  }
  try {
    fn("identify", id, customSessionId, customPageId);
    return true;
  } catch {
    return false;
  }
}

export function clarityUpgrade(reason: string): boolean {
  const fn = getClarityFn();
  const clean = reason.trim().slice(0, 80);
  if (!fn || !clean || !isRoutePermitted()) return false;
  try {
    fn("upgrade", clean);
    return true;
  } catch {
    return false;
  }
}

const lastSentTags = new Map<string, string>();

export function resetClarityTagCache(): void {
  lastSentTags.clear();
}

/**
 * Pushes session custom tags into Clarity while deduplicating unchanged key/value pairs.
 */
export function syncClaritySessionTags(tags: ClaritySessionTags): string[] {
  const sent: string[] = [];
  for (const [k, raw] of Object.entries(tags)) {
    if (raw === undefined || raw === null) continue;
    const str = String(raw).trim();
    if (!str) continue;
    if (lastSentTags.get(k) === str) continue;
    if (claritySet(k, str)) {
      lastSentTags.set(k, str);
      sent.push(k);
    }
  }
  return sent;
}
