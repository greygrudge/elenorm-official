/**
 * Public JSON endpoint returning the aggregate status blob (no auth).
 * Consumed by the top-of-page maintenance banner and the /status page.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

export const Route = createFileRoute("/api/public/reliability/status")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
          const sb = createClient(process.env.SUPABASE_URL!, key, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              fetch: (input, init) => {
                const h = new Headers(init?.headers);
                if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
                  h.delete("Authorization");
                h.set("apikey", key);
                return fetch(input, { ...init, headers: h });
              },
            },
          });
          const { data } = await sb
            .from("site_settings")
            .select("value")
            .eq("key", "public_status")
            .maybeSingle();
          const v = (data?.value ?? {}) as any;

          // Overlay the LIVE maintenance switch so toggling it in admin takes
          // effect immediately, instead of waiting for the reliability runner
          // to rewrite the public_status blob.
          const { getMaintenanceState } = await import("@/lib/maintenance.server");
          const m = await getMaintenanceState();

          return new Response(
            JSON.stringify({
              overall: m.enabled ? "maintenance" : (v.overall ?? "operational"),
              components: v.components ?? [],
              message: m.enabled ? m.message || null : (v.message ?? null),
              read_only: m.enabled ? m.read_only : false,
              scheduled_until: m.enabled ? m.scheduled_until : null,
              updated_at: v.updated_at ?? null,
            }),
            {
              headers: {
                "content-type": "application/json",
                "cache-control": "no-store",
              },
            },
          );
        } catch (e) {
          return new Response(JSON.stringify({ overall: "operational" }), {
            headers: { "content-type": "application/json" },
          });
        }
      },
    },
  },
});
