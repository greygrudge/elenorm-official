/**
 * Sitemap INDEX. Points to per-collection child sitemaps so we can scale
 * beyond 50k URLs without a single monolithic file. Child sitemaps live at
 * /sitemap-static.xml, /sitemap-products.xml, /sitemap-pages.xml.
 *
 * Products are chunked at 50,000 URLs per file (`?page=N`). This route
 * discovers the chunk count via a `count` query so no code changes are
 * required as the catalog grows.
 */
import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

const BASE_URL = "https://www.elenormbd.shop";
const PRODUCTS_PER_SITEMAP = 50_000;

function xml(children: string[]) {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...children,
    `</sitemapindex>`,
  ].join("\n");
}

function entry(loc: string, lastmod?: string) {
  return [`  <sitemap>`, `    <loc>${loc}</loc>`, lastmod ? `    <lastmod>${lastmod}</lastmod>` : null, `  </sitemap>`]
    .filter(Boolean)
    .join("\n");
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const today = new Date().toISOString().slice(0, 10);
        const children: string[] = [
          entry(`${BASE_URL}/sitemap-static.xml`, today),
        ];

        // `sitemap_dynamic` OFF → publish only the hand-maintained static
        // sitemap (no product/CMS discovery queries).
        const { isFlagOn } = await import("@/lib/feature-flags.server");
        const dynamic = await isFlagOn("sitemap_dynamic");

        try {
          if (!dynamic) throw new Error("dynamic sitemap disabled");
          const { createClient } = await import("@supabase/supabase-js");

          const supabase = createClient(
            process.env.SUPABASE_URL!,
            process.env.SUPABASE_PUBLISHABLE_KEY!,
            { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
          );

          // Product chunks
          const { count: productCount } = await supabase
            .from("products")
            .select("id", { count: "exact", head: true })
            .eq("active", true);
          const chunks = Math.max(1, Math.ceil((productCount ?? 0) / PRODUCTS_PER_SITEMAP));
          if ((productCount ?? 0) > 0) {
            for (let i = 1; i <= chunks; i++) {
              children.push(entry(`${BASE_URL}/sitemap-products.xml?page=${i}`, today));
            }
          }

          // CMS pages
          const { count: pageCount } = await supabase
            .from("cms_pages" as any)
            .select("id", { count: "exact", head: true })
            .eq("status", "published");
          if ((pageCount ?? 0) > 0) {
            children.push(entry(`${BASE_URL}/sitemap-pages.xml`, today));
          }
        } catch (e) {
          if (dynamic) console.warn("[sitemap-index] fetch failed", e);
        }


        return new Response(xml(children), {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
