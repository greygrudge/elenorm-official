/**
 * Child sitemap for CMS pages (`/p/$slug`). Only `published` pages are
 * included; scheduled/expired pages are filtered by publish window.
 */
import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { renderUrlSet, type UrlEntry } from "@/lib/seo/sitemap.server";

export const Route = createFileRoute("/sitemap-pages.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries: UrlEntry[] = [];
        try {
          const { createClient } = await import("@supabase/supabase-js");
          const supabase = createClient(
            process.env.SUPABASE_URL!,
            process.env.SUPABASE_PUBLISHABLE_KEY!,
            { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
          );
          const nowIso = new Date().toISOString();
          const { data } = await supabase
            .from("cms_pages" as any)
            .select("slug, updated_at, publish_at, unpublish_at, robots_index")
            .eq("status", "published")
            .eq("robots_index", true)
            .order("updated_at", { ascending: false })
            .limit(50_000);
          for (const p of (data ?? []) as any[]) {
            if (p.publish_at && p.publish_at > nowIso) continue;
            if (p.unpublish_at && p.unpublish_at <= nowIso) continue;
            entries.push({
              path: `/p/${p.slug}`,
              lastmod: p.updated_at?.slice(0, 10),
              changefreq: "monthly",
              priority: "0.6",
            });
          }

        } catch (e) {
          console.warn("[sitemap-pages] fetch failed", e);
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
