/**
 * Cron endpoint that deletes orphan files in R2 (files no product references anymore).
 */
// Scheduled storage cleanup endpoint. Runs a dry-run analysis by default and
// logs one row per bucket into storage_cleanup_history. Set `mode=cleanup` in
// the request body to actually delete orphans.
//
// Auth: shared CRON_SECRET header (x-cron-secret) or the service role key.

import { createFileRoute } from "@tanstack/react-router";

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const Route = createFileRoute("/api/public/hooks/storage-cleanup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const provided =
          request.headers.get("x-cron-secret") || request.headers.get("apikey") || "";
        const { getApiKey } = await import("@/lib/api-keys.server");
        const cronSecret = (await getApiKey("CRON_SECRET")) ?? "";
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
        const ok =
          (cronSecret && timingSafeEqualStr(provided, cronSecret)) ||
          (serviceKey && timingSafeEqualStr(provided, serviceKey));
        if (!ok) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        let mode: "dry_run" | "cleanup" = "dry_run";
        let includeDuplicates = false;
        try {
          const body = (await request.json()) as { mode?: string; include_duplicates?: boolean };
          if (body.mode === "cleanup") mode = "cleanup";
          includeDuplicates = !!body.include_duplicates;
        } catch {
          /* empty body ok */
        }

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { getStorage } = await import("@/lib/storage/r2.server");
          const admin = supabaseAdmin as any;
          const storage = await getStorage();

          const BUCKETS = ["product-images", "review-images", "custom-designs"] as const;
          const PREFIX: Record<(typeof BUCKETS)[number], string> = {
            "product-images": "products/",
            "review-images": "reviews/",
            "custom-designs": "custom-designs/",
          };
          const r2PublicBase = (
            process.env.R2_PUBLIC_URL || "https://assets.elenormbd.shop"
          ).replace(/\/+$/, "");

          const results: any[] = [];
          for (const bucket of BUCKETS) {
            const prefix = PREFIX[bucket];

            // List all R2 objects under the logical bucket prefix.
            const objects: {
              path: string;
              fullKey: string;
              size: number;
              updated_at: string | null;
            }[] = [];
            let token: string | undefined = undefined;
            do {
              const res = await storage.list({ prefix, maxKeys: 1000, continuationToken: token });
              for (const o of res.objects) {
                if (!o.key || o.key.endsWith("/")) continue;
                const rel = o.key.slice(prefix.length);
                if (rel.startsWith("_quarantine/")) continue;
                objects.push({
                  path: rel,
                  fullKey: o.key,
                  size: o.size || 0,
                  updated_at: o.lastModified ?? null,
                });
              }
              token = res.nextToken;
            } while (token);

            // Collect referenced paths (relative to logical bucket).
            const referenced = new Set<string>();
            const legacyNeedle = `/storage/v1/object/public/${bucket}/`;
            function addRel(p: string | null | undefined) {
              if (!p) return;
              if (p.startsWith(prefix)) p = p.slice(prefix.length);
              referenced.add(p);
            }
            function addUrl(u: any) {
              if (typeof u !== "string") return;
              const idx = u.indexOf(legacyNeedle);
              if (idx !== -1) {
                let p = u
                  .slice(idx + legacyNeedle.length)
                  .split("?")[0]
                  .split("#")[0];
                try {
                  p = decodeURIComponent(p);
                } catch {
                  /* best-effort */
                }
                if (p) referenced.add(p);
                return;
              }
              if (r2PublicBase && u.startsWith(r2PublicBase + "/")) {
                let p = u
                  .slice(r2PublicBase.length + 1)
                  .split("?")[0]
                  .split("#")[0];
                try {
                  p = decodeURIComponent(p);
                } catch {
                  /* best-effort */
                }
                if (p.startsWith(prefix)) referenced.add(p.slice(prefix.length));
              }
            }
            if (bucket === "product-images") {
              const { data: pi } = await admin.from("product_images").select("url, storage_path");
              for (const r of pi ?? []) {
                addRel(r.storage_path);
                addUrl(r.url);
              }
              const { data: blocks } = await admin.from("homepage_blocks").select("config");
              for (const b of blocks ?? []) {
                addUrl(b.config?.image_url);
                addUrl(b.config?.avatar_url);
              }
            } else if (bucket === "review-images") {
              const { data: rv } = await admin.from("reviews").select("images");
              for (const r of rv ?? [])
                if (Array.isArray(r.images)) for (const u of r.images) addUrl(u);
            } else if (bucket === "custom-designs") {
              const { data: oi } = await admin
                .from("order_items")
                .select("custom_design_file_path, custom_design_nobg_path");
              for (const i of oi ?? []) {
                addRel(i.custom_design_file_path);
                addRel(i.custom_design_nobg_path);
              }
            }

            const now = Date.now();
            const RECENT = 24 * 3600 * 1000;
            const orphans = objects.filter((o) => {
              if (referenced.has(o.path)) return false;
              const ts = o.updated_at ? Date.parse(o.updated_at) : 0;
              if (ts && now - ts < RECENT) return false;
              return true;
            });

            let removed = 0,
              bytesFreed = 0;
            if (mode === "cleanup" && orphans.length > 0) {
              for (let i = 0; i < orphans.length; i += 50) {
                const chunk = orphans.slice(i, i + 50);
                try {
                  await storage.delete(chunk.map((c) => c.fullKey));
                  removed += chunk.length;
                  bytesFreed += chunk.reduce((s, c) => s + c.size, 0);
                } catch {
                  /* best-effort */
                }
              }
            }

            await admin.from("storage_cleanup_history").insert({
              run_type: mode === "dry_run" ? "dry_run" : "scheduled",
              bucket,
              orphans_found: orphans.length,
              duplicates_found: 0,
              files_removed: removed,
              bytes_freed: bytesFreed,
              initiated_by: null,
              source: "scheduled",
              details: {
                include_duplicates: includeDuplicates,
                sample: orphans.slice(0, 10).map((o) => o.path),
              },
            });

            results.push({ bucket, orphans: orphans.length, removed, bytes_freed: bytesFreed });
          }

          return new Response(JSON.stringify({ ok: true, mode, results }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ error: e?.message || "cleanup failed" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
