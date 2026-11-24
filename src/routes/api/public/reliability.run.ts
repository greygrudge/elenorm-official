/**
 * Cron endpoint for the Enterprise Reliability Platform.
 * Runs all scheduled checks and refreshes the public status aggregate.
 * Auth: shared cron credential — see `src/lib/cron-auth.server.ts`.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/reliability/run")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedCronRequest, cronUnauthorizedResponse } =
          await import("@/lib/cron-auth.server");
        if (!(await isAuthorizedCronRequest(request))) {
          return cronUnauthorizedResponse();
        }
        try {
          const { runAllChecks } = await import("@/lib/reliability.server");
          const result = await runAllChecks();

          // Roll up an aggregate public status from the freshest signals.
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
          const { data: recent } = await supabaseAdmin
            .from("health_checks" as any)
            .select("target, status, created_at")
            .gte("created_at", since)
            .order("created_at", { ascending: false });
          const latest = new Map<string, string>();
          for (const r of (recent ?? []) as any[]) {
            if (!latest.has(r.target)) latest.set(r.target, r.status);
          }
          const components = Array.from(latest.entries()).map(([name, status]) => ({
            name,
            status,
          }));
          const down = components.filter((c) => c.status === "down").length;
          const degraded = components.filter((c) => c.status === "degraded").length;
          let overall: "operational" | "degraded" | "partial_outage" | "major_outage" =
            "operational";
          if (down >= components.length && components.length > 0) overall = "major_outage";
          else if (down > 0) overall = "partial_outage";
          else if (degraded > 0) overall = "degraded";

          // Respect maintenance mode
          const { data: m } = await supabaseAdmin
            .from("site_settings")
            .select("value")
            .eq("key", "maintenance")
            .maybeSingle();
          const enabled = ((m?.value ?? {}) as any).enabled;

          await supabaseAdmin.from("site_settings").upsert(
            {
              key: "public_status",
              value: {
                overall: enabled ? "maintenance" : overall,
                components,
                updated_at: new Date().toISOString(),
                message: enabled ? (((m?.value ?? {}) as any).message ?? null) : null,
              },
            },
            { onConflict: "key" },
          );

          return new Response(JSON.stringify({ ok: true, ...result }), {
            headers: { "content-type": "application/json" },
          });
        } catch (e) {
          return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      },
    },
  },
});
