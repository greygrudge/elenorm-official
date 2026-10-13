/**
 * Child sitemap: hand-curated indexable static routes. Excludes admin,
 * account, checkout, cart, auth, and anything gated. Non-indexable routes
 * belong in `public/robots.txt`, not here.
 */
import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { renderUrlSet, type UrlEntry } from "@/lib/seo/sitemap.server";

export const Route = createFileRoute("/sitemap-static.xml")({
  server: {
    handlers: {
      GET: async () => {
        const today = new Date().toISOString().slice(0, 10);
        const entries: UrlEntry[] = [
          { path: "/", changefreq: "weekly", priority: "1.0", lastmod: today },
          { path: "/shop", changefreq: "daily", priority: "0.9", lastmod: today },
          { path: "/about", changefreq: "monthly", priority: "0.6", lastmod: today },
          { path: "/contact", changefreq: "monthly", priority: "0.5", lastmod: today },
          { path: "/shipping", changefreq: "monthly", priority: "0.4", lastmod: today },
          { path: "/privacy", changefreq: "yearly", priority: "0.3", lastmod: today },
          { path: "/terms", changefreq: "yearly", priority: "0.3", lastmod: today },
        ];
        return new Response(renderUrlSet(entries), {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
