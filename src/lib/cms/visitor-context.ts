/**
 * Visitor context — client-side signals feeding the CXP visibility engine.
 *
 * Captures UTM parameters + referrer on first page load (sticky for the
 * session), reads wishlist/recently-viewed from localStorage, and exposes
 * a React hook returning the merged runtime context. The corresponding
 * server profile (order counts, VIP tier, customer groups) is fetched
 * separately by `useVisitorProfile`.
 */
import { useEffect, useMemo, useState } from "react";

const SESSION_KEY = "cxp:visitor";

export type VisitorClientCtx = {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  referrer_domain: string | null;
  language: string | null;
  currency: string | null;
  wishlist_ids: string[];
  viewed_product_ids: string[];
  viewed_categories: string[];
};

const EMPTY: VisitorClientCtx = {
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  utm_term: null,
  utm_content: null,
  referrer_domain: null,
  language: null,
  currency: null,
  wishlist_ids: [],
  viewed_product_ids: [],
  viewed_categories: [],
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function captureFromLocation(): Pick<
  VisitorClientCtx,
  "utm_source" | "utm_medium" | "utm_campaign" | "utm_term" | "utm_content" | "referrer_domain"
> {
  const url = new URL(window.location.href);
  const p = url.searchParams;
  let referrer_domain: string | null = null;
  try {
    if (document.referrer) referrer_domain = new URL(document.referrer).hostname.toLowerCase();
  } catch {
    /* noop */
  }
  return {
    utm_source: p.get("utm_source"),
    utm_medium: p.get("utm_medium"),
    utm_campaign: p.get("utm_campaign"),
    utm_term: p.get("utm_term"),
    utm_content: p.get("utm_content"),
    referrer_domain,
  };
}

function readWishlist(): string[] {
  return safeParse<string[]>(localStorage.getItem("wishlist"), []);
}

function readRecentlyViewed(): { ids: string[]; categories: string[] } {
  const stored = safeParse<{ ids?: string[]; categories?: string[] }>(
    localStorage.getItem("recently-viewed"),
    {},
  );
  return { ids: stored.ids ?? [], categories: stored.categories ?? [] };
}

export function useVisitorClientContext(): VisitorClientCtx {
  const [ctx, setCtx] = useState<VisitorClientCtx>(EMPTY);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Sticky UTM/referrer for the session.
    const existing = safeParse<Partial<VisitorClientCtx>>(
      sessionStorage.getItem(SESSION_KEY),
      {},
    );
    const captured = captureFromLocation();
    const merged = {
      utm_source: existing.utm_source ?? captured.utm_source,
      utm_medium: existing.utm_medium ?? captured.utm_medium,
      utm_campaign: existing.utm_campaign ?? captured.utm_campaign,
      utm_term: existing.utm_term ?? captured.utm_term,
      utm_content: existing.utm_content ?? captured.utm_content,
      referrer_domain: existing.referrer_domain ?? captured.referrer_domain,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(merged));

    const { ids, categories } = readRecentlyViewed();

    setCtx({
      ...merged,
      language: (navigator.language || "en").toLowerCase().split("-")[0],
      currency: "BDT",
      wishlist_ids: readWishlist(),
      viewed_product_ids: ids,
      viewed_categories: categories,
    });

    // React to wishlist / recently-viewed updates in other tabs.
    function onStorage(e: StorageEvent) {
      if (e.key !== "wishlist" && e.key !== "recently-viewed") return;
      const rv = readRecentlyViewed();
      setCtx((prev) => ({
        ...prev,
        wishlist_ids: readWishlist(),
        viewed_product_ids: rv.ids,
        viewed_categories: rv.categories,
      }));
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return ctx;
}

export type VisitorServerProfile = {
  is_logged_in: boolean;
  orders_count: number;
  total_spent_bdt: number;
  is_returning: boolean;
  is_vip: boolean;
  customer_groups: string[];
  country: string | null;
};

export const EMPTY_SERVER_PROFILE: VisitorServerProfile = {
  is_logged_in: false,
  orders_count: 0,
  total_spent_bdt: 0,
  is_returning: false,
  is_vip: false,
  customer_groups: [],
  country: null,
};

export type VisitorContext = VisitorClientCtx & VisitorServerProfile & { device: "mobile" | "tablet" | "desktop" };

export function mergeVisitor(
  client: VisitorClientCtx,
  server: VisitorServerProfile,
  device: "mobile" | "tablet" | "desktop",
): VisitorContext {
  return { ...client, ...server, device };
}
