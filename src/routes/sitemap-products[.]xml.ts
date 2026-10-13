/**
 * Child sitemap for product URLs. Paginated at 50,000 URLs per response
 * via `?page=N` (1-indexed). Sitemap index enumerates the chunks; each
 * chunk range is streamed straight from Postgres.
 */
import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { renderUrlSet, type UrlEntry } from "@/lib/seo/sitemap.server";

const PAGE_SIZE = 50_000;

export const Route = createFileRoute("/sitemap-products.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
        const from = (page - 1) * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        const entries: UrlEntry[] = [];
        try {
          const { createClient } = await import("@supabase/supabase-js");
          const supabase = createClient(
            process.env.SUPABASE_URL!,
            process.env.SUPABASE_PUBLISHABLE_KEY!,
            { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
          );
          const { data } = await supabase
            .from("products")
            .select("slug, updated_at")
            .eq("active", true)
            .order("updated_at", { ascending: false })
            .range(from, to);
          for (const p of data ?? []) {
            entries.push({
              path: `/product/${(p as any).slug}`,
              lastmod: (p as any).updated_at?.slice(0, 10),
              changefreq: "weekly",
              priority: "0.8",
            });
          }
        } catch (e) {
          console.warn("[sitemap-products] fetch failed", e);
        }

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
