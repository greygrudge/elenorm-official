/**
 * Detects if the current hostname is the admin portal (admin.*) vs the storefront.
 *
 * Shared TypeScript module.
 */
// Hostname-aware routing helpers for the dedicated admin portal.
// `admin.elenormbd.shop` (and any subdomain starting with `admin.`) behaves as
// a stand-alone administration portal: no storefront chrome, admin-only auth,
// automatic redirect of non-admin routes to /admin.
//
// SSR-safe: reads window.location.hostname on the client and returns false on
// the server. Use `useIsAdminHost()` from React code.

import { useEffect, useState } from "react";

export function isAdminHostname(hostname: string | null | undefined): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  return h === "admin.elenormbd.shop" || h.startsWith("admin.");
}

export function currentIsAdminHost(): boolean {
  if (typeof window === "undefined") return false;
  return isAdminHostname(window.location.hostname);
}

/**
 * Paths that MUST render on the admin host without being redirected to
 * /admin. Everything else on the admin host is bounced to /admin.
 */
export function isAdminHostAllowedPath(pathname: string): boolean {
  if (!pathname) return false;
  if (pathname === "/gate" || pathname.startsWith("/gate/")) return true;
  if (pathname === "/auth" || pathname.startsWith("/auth/")) return true;
  if (pathname === "/login") return true;
  if (pathname === "/orders") return true;
  if (pathname === "/products") return true;
  if (pathname === "/customers") return true;
  if (pathname === "/discounts") return true;
  if (pathname === "/settings") return true;
  if (pathname === "/forgot-password") return true;
  if (pathname === "/reset-password") return true;
  if (pathname.startsWith("/admin")) return true;
  // Backend / integration endpoints are host-agnostic and must keep working.
  if (pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/.well-known")) return true;
  return false;
}

export function useIsAdminHost(): boolean {
  const [is, setIs] = useState<boolean>(false);
  useEffect(() => {
    setIs(currentIsAdminHost());
  }, []);
  return is;
}

/**
 * Returns the public storefront root URL. On `admin.elenormbd.shop` (or any
 * `admin.*` subdomain) relative `/` would bounce back into `/admin`, so we
 * point directly to the storefront origin instead.
 */
export function getStorefrontUrl(): string {
  if (typeof window === "undefined") return "/";
  const host = window.location.hostname.toLowerCase();
  if (!isAdminHostname(host)) return "/";
  if (host === "admin.elenormbd.shop") return "https://www.elenormbd.shop/";
  const rootHost = host.replace(/^admin\./, "");
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${rootHost}${port}/`;
}

export function useStorefrontUrl(): string {
  const [url, setUrl] = useState<string>("/");
  useEffect(() => {
    setUrl(getStorefrontUrl());
  }, []);
  return url;
}
