/**
 * Swaps the document's PWA metadata to the dedicated Admin Portal manifest
 * while an admin surface is mounted.
 *
 * The storefront manifest is emitted by __root.tsx for every route; this
 * component points the existing <link rel="manifest"> at
 * /admin-manifest.webmanifest and updates the apple/theme metadata so the
 * admin portal installs as its own standalone app with its own icon, splash
 * screen and branding. The original values are restored on unmount so the
 * storefront PWA is untouched.
 */
import { useEffect } from "react";

const ADMIN_MANIFEST = "/admin-manifest.webmanifest";
const ADMIN_THEME = "#000000";
const ADMIN_TITLE = "ELENORM Admin";
const ADMIN_APPLE_ICON = "/admin-apple-touch.png";
const ADMIN_FAVICON_SVG = "/admin-icon.svg";
const ADMIN_ICON_192 = "/admin-icon-192.png";
const ADMIN_ICON_512 = "/admin-icon-512.png";
const ADMIN_MASK_ICON = "/admin-icon.svg";

function setMeta(name: string, content: string): () => void {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  let created = false;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute("name", name);
    document.head.appendChild(el);
    created = true;
  }
  const prev = el.getAttribute("content");
  el.setAttribute("content", content);
  return () => {
    if (created) el?.remove();
    else if (prev !== null) el?.setAttribute("content", prev);
  };
}

export function AdminPwaHead() {
  useEffect(() => {
    const restores: Array<() => void> = [];

    function swapLink(selector: string, href: string): void {
      const el = document.querySelector<HTMLLinkElement>(selector);
      if (el) {
        const prev = el.getAttribute("href");
        el.setAttribute("href", href);
        restores.push(() => prev !== null && el.setAttribute("href", prev));
      }
    }

    function upsertLink(attrs: Record<string, string>): () => void {
      const selector = Object.entries(attrs)
        .map(([k, v]) => `[${k}="${v}"]`)
        .join("");
      let el = document.querySelector<HTMLLinkElement>(`link${selector}`);
      let created = false;
      if (!el) {
        el = document.createElement("link");
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        document.head.appendChild(el);
        created = true;
      }
      return () => {
        if (created) el?.remove();
      };
    }

    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifest) {
      const prev = manifest.getAttribute("href");
      manifest.setAttribute("href", ADMIN_MANIFEST);
      restores.push(() => prev && manifest.setAttribute("href", prev));
    } else {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = ADMIN_MANIFEST;
      document.head.appendChild(link);
      restores.push(() => link.remove());
    }

    swapLink('link[rel="icon"][type="image/svg+xml"]', ADMIN_FAVICON_SVG);
    swapLink('link[rel="icon"][sizes="192x192"]', ADMIN_ICON_192);
    swapLink('link[rel="icon"][sizes="512x512"]', ADMIN_ICON_512);
    swapLink('link[rel="apple-touch-icon"]', ADMIN_APPLE_ICON);
    swapLink('link[rel="mask-icon"]', ADMIN_MASK_ICON);

    restores.push(
      upsertLink({ rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" }),
    );
    restores.push(
      upsertLink({ rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" }),
    );
    restores.push(
      upsertLink({ rel: "icon", type: "image/png", sizes: "48x48", href: "/favicon-48x48.png" }),
    );

    restores.push(setMeta("theme-color", ADMIN_THEME));
    restores.push(setMeta("application-name", ADMIN_TITLE));
    restores.push(setMeta("apple-mobile-web-app-title", ADMIN_TITLE));
    restores.push(setMeta("apple-mobile-web-app-capable", "yes"));
    restores.push(setMeta("mobile-web-app-capable", "yes"));
    restores.push(setMeta("apple-mobile-web-app-status-bar-style", "black-translucent"));

    // Dedicated admin service worker (scope /admin) so the installed Admin PWA
    // is a fully independent app from the storefront worker at "/sw.js".
    // No fetch handler → no navigation interception, nothing to go stale.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/admin-sw.js", { scope: "/admin" }).catch(() => {
        /* non-fatal: admin portal works without a worker */
      });
    }

    return () => {
      for (const restore of restores.reverse()) restore();
    };
  }, []);

  return null;
}
