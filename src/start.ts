/**
 * TanStack Start config. Registers global middleware — for example the one that attaches the Supabase bearer token to server-fn calls.
 */
import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

  // Baseline security headers are applied uniformly in `src/server.ts` via
  // `applyUnifiedSecurityHeaders` so headers never get clobbered across middleware.

// ---------------------------------------------------------------------------
// Admin subdomain gate + hostname routing.
// Runs BEFORE any Supabase/RBAC checks. Order (per spec):
//   Cloudflare edge -> Hostname rewrite -> Security headers -> Gate ->
//   Supabase auth -> RBAC -> Route handler.
// The apex host (elenormbd.shop) is untouched — /admin continues to work
// exactly as before as a fallback.
// ---------------------------------------------------------------------------

function isAdminHostHeader(host: string | null): boolean {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  return h === "admin.elenormbd.shop" || h.startsWith("admin.");
}

/** Paths that must pass through untouched on the admin subdomain. */
function isBypassPath(pathname: string): boolean {
  if (pathname === "/gate" || pathname.startsWith("/gate/")) return true;
  if (pathname === "/admin-manifest.webmanifest") return true;
  if (pathname === "/manifest.webmanifest") return true;
  if (pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/_build/")) return true;
  if (pathname.startsWith("/_server/")) return true;
  if (pathname.startsWith("/_serverFn/")) return true;
  if (pathname.startsWith("/__tsr")) return true;
  if (pathname.startsWith("/.well-known")) return true;
  if (pathname === "/favicon.ico") return true;
  if (pathname === "/robots.txt") return true;
  if (pathname === "/sitemap.xml") return true;
  // Any file-looking asset request (contains a dot in the last segment)
  const last = pathname.split("/").pop() ?? "";
  if (last.includes(".")) return true;
  return false;
}

const adminSubdomainMiddleware = createMiddleware().server(async ({ next, request }) => {
  const host = request.headers.get("host");
  if (!isAdminHostHeader(host)) return next();

  const url = new URL(request.url);
  const pathname = url.pathname;

  // Baseline security headers for every admin-host response.
  // (Applied via a post-handler wrapper below.)
  const applySecurityHeaders = (res: Response): Response => {
    const h = new Headers(res.headers);
    h.set("X-Frame-Options", "DENY");
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "no-referrer");
    h.set("Permissions-Policy", "interest-cohort=()");
    if (!h.has("X-Robots-Tag")) h.set("X-Robots-Tag", "noindex, nofollow");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  };

  // Bypass list: auth-adjacent, api, static, gate itself.
  if (isBypassPath(pathname)) {
    return applySecurityHeaders((await next()).response);
  }

  // ---- Gate check (before Supabase auth by design) ----
  const { readGateCookieFromRequest, isGateConfigured } = await import("./lib/admin-gate.server");
  // Zero-config installs (fresh project / remix) have no gate passphrase yet.
  // The admin panel must stay reachable — Supabase auth + the staff-role check
  // in /_authenticated remain the security boundary. Setting
  // ADMIN_SUBDOMAIN_ACCESS_KEY in Admin → API Keys turns the extra gate on.
  const gateConfigured = await isGateConfigured();
  const gate = gateConfigured ? await readGateCookieFromRequest() : null;
  if (gateConfigured && !gate) {
    const nextPath = pathname + url.search;
    const gateUrl = new URL(url);
    gateUrl.pathname = "/gate";
    gateUrl.search = `?next=${encodeURIComponent(nextPath)}`;
    return applySecurityHeaders(
      new Response(null, { status: 302, headers: { Location: gateUrl.toString() } }),
    );
  }

  // Storefront route gating: any request arriving at admin host for storefront customer routes
  // (/shop, /product/*, /cart, /checkout, /account, /wishlist, etc.) redirects directly to admin root /admin
  const STOREFRONT_ROUTES = [
    "/shop",
    "/product",
    "/p",
    "/cart",
    "/checkout",
    "/account",
    "/wishlist",
    "/track-order",
    "/contact",
    "/about",
    "/shipping",
    "/terms",
    "/privacy",
    "/unsubscribe",
    "/status",
  ];

  const isStorefrontRoute = STOREFRONT_ROUTES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );

  if (isStorefrontRoute) {
    const target = new URL(url);
    target.pathname = "/admin";
    return applySecurityHeaders(
      new Response(null, { status: 302, headers: { Location: target.toString() } }),
    );
  }

  if (pathname === "/login") {
    const target = new URL(url);
    target.pathname = "/admin/login";
    return applySecurityHeaders(
      new Response(null, { status: 302, headers: { Location: target.toString() } }),
    );
  }

  // ---- Path rewrite: /foo -> /admin/foo (via 302; client strips prefix from URL bar) ----
  if (!pathname.startsWith("/admin")) {
    const target = new URL(url);
    target.pathname = "/admin" + (pathname === "/" ? "" : pathname);
    return applySecurityHeaders(
      new Response(null, { status: 302, headers: { Location: target.toString() } }),
    );
  }

  return applySecurityHeaders((await next()).response);
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, adminSubdomainMiddleware],
}));
