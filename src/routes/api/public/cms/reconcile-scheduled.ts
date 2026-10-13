/**
 * Reconcile CMS page scheduled publish/unpublish transitions.
 *
 * Called by pg_cron (or any external scheduler) once a minute:
 *   POST /api/public/cms/reconcile-scheduled
 *   Header: x-cron-secret: <CRON_SECRET>
 *
 * Semantics:
 *  - status='draft' AND publish_at <= now()      -> status='published', published_at=now(), publish_at=null
 *  - status='published' AND unpublish_at <= now() -> status='draft',    unpublish_at=null
 *
 * Idempotent. Never returns PII.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

export const Route = createFileRoute("/api/public/cms/reconcile-scheduled")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getApiKey } = await import("@/lib/api-keys.server");
        const secret = (await getApiKey("CRON_SECRET")) ?? null;
        if (!secret) {
          return new Response("Not configured", { status: 500 });
        }
        const provided = request.headers.get("x-cron-secret") ?? "";
        if (provided !== secret) {
          return new Response("Unauthorized", { status: 401 });
        }

        const url = process.env.SUPABASE_URL!;
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
        const supa = createClient(url, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });

        const nowIso = new Date().toISOString();

        // Auto-publish
        const { data: toPublish, error: pubErr } = await supa
          .from("cms_pages")
          .update({
            status: "published",
            published_at: nowIso,
            publish_at: null,
          })
          .eq("status", "draft")
          .not("publish_at", "is", null)
          .lte("publish_at", nowIso)
          .select("id");

        if (pubErr) {
          return Response.json(
            { ok: false, error: pubErr.message },
            { status: 500 },
          );
        }

        // Auto-unpublish (back to draft)
        const { data: toUnpublish, error: unpubErr } = await supa
          .from("cms_pages")
          .update({
            status: "draft",
            unpublish_at: null,
          })
          .eq("status", "published")
          .not("unpublish_at", "is", null)
          .lte("unpublish_at", nowIso)
          .select("id");

        if (unpubErr) {
          return Response.json(
            { ok: false, error: unpubErr.message },
            { status: 500 },
          );
        }

        return Response.json({
          ok: true,
          ran_at: nowIso,
          published: toPublish?.length ?? 0,
          unpublished: toUnpublish?.length ?? 0,
        });
      },

      // Convenience GET for a health probe (no state changes, no secrets).
      GET: async () => Response.json({ ok: true, endpoint: "cms-reconcile-scheduled" }),
    },
  },
});
