/**
 * Health check server functions — Phase 5 platform monitoring.
 *
 * Aggregates health signals for the admin Health Dashboard. Every probe is
 * best-effort: a failure in one dependency never breaks the aggregate — the
 * offending component is reported as `degraded` or `down`.
 *
 * All checks are admin-only.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertCan } from "./authz.server";

export type ProbeStatus = "ok" | "degraded" | "down" | "unknown";

export type ProbeBreakdownItem = {
  id: string;
  configured: boolean;
  enabled?: boolean;
  healthy: boolean;
  detail?: string;
  is_primary?: boolean;
};

export type Probe = {
  name: string;
  status: ProbeStatus;
  latency_ms?: number;
  detail?: string;
  meta?: Record<string, string | number | boolean | null>;
  breakdown?: ProbeBreakdownItem[];
};

export type HealthReport = {
  generated_at: string;
  overall: ProbeStatus;
  probes: Probe[];
  release: {
    version: string;
    build_sha: string | null;
    build_time: string | null;
    region: string | null;
  };
};

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value?: T; error?: string }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { ms: Date.now() - t0, value };
  } catch (e) {
    return { ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) };
  }
}

function releaseInfo() {
  return {
    version: process.env.APP_VERSION ?? "dev",
    build_sha: process.env.APP_BUILD_SHA ?? null,
    build_time: process.env.APP_BUILD_TIME ?? null,
    region: process.env.CF_REGION ?? process.env.VERCEL_REGION ?? null,
  };
}

function worst(a: ProbeStatus, b: ProbeStatus): ProbeStatus {
  // Rank so an inconclusive "unknown" (e.g. cron never run) does NOT mask a
  // real "degraded" signal. Only a hard "down" outranks degraded.
  const order: ProbeStatus[] = ["ok", "unknown", "degraded", "down"];
  return order.indexOf(a) > order.indexOf(b) ? a : b;
}

export const getHealthReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<HealthReport> => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const probes: Probe[] = [];

    // 1. DB connectivity (round-trip via Postgres)
    {
      const r = await timed(async () => {
        const { error } = await supabaseAdmin.from("site_settings").select("key").limit(1);
        if (error) throw new Error(error.message);
      });
      probes.push({
        name: "database",
        status: r.error ? "down" : r.ms > 1500 ? "degraded" : "ok",
        latency_ms: r.ms,
        detail: r.error,
      });
    }

    // 2. Auth API
    {
      const r = await timed(async () => {
        const { error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
        if (error) throw new Error(error.message);
      });
      probes.push({
        name: "auth",
        status: r.error ? "down" : r.ms > 2000 ? "degraded" : "ok",
        latency_ms: r.ms,
        detail: r.error,
      });
    }

    // 3. Cloudflare R2 (via signed public URL HEAD ping on a well-known small file if configured)
    {
      const base = process.env.R2_PUBLIC_URL || "https://assets.elenormbd.shop";
      const r = await timed(async () => {
        const res = await fetch(`${base}/health.txt`, {
          method: "HEAD",
          signal: AbortSignal.timeout(8000),
        });
        // Any response (200 or 404) indicates reachability. Only network failures throw.
        if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
        return res.status;
      });
      probes.push({
        name: "storage_r2",
        status: r.error ? "degraded" : "ok",
        latency_ms: r.ms,
        detail: r.error,
        meta: { base },
      });
    }

    // 4. Email routing: validate each enabled provider is configured (secret + reachable auth).
    {
      const r = await timed(async () => {
        const { data, error } = await supabaseAdmin
          .from("site_settings")
          .select("value")
          .eq("key", "emails")
          .maybeSingle();
        if (error) throw new Error(error.message);
        const cfg: any = data?.value ?? {};
        const providers = cfg.providers ?? {};
        const enabled: Record<string, boolean> = providers.enabled_providers ?? {};
        const primary = providers.default_primary as string | undefined;
        const enabledIds = Object.entries(enabled)
          .filter(([, v]) => v)
          .map(([k]) => k) as Array<"brevo" | "resend">;
        if (enabledIds.length === 0) {
          return { items: [] as ProbeBreakdownItem[], healthy: 0, total: 0, primary };
        }
        const { ADAPTERS } = await import("./email/providers.server");
        const items: ProbeBreakdownItem[] = await Promise.all(
          enabledIds.map(async (id) => {
            const adapter = ADAPTERS[id];
            if (!adapter) {
              return {
                id,
                configured: false,
                enabled: true,
                healthy: false,
                detail: "no adapter",
                is_primary: id === primary,
              };
            }
            const configured = await adapter.isConfigured().catch(() => false);
            if (!configured) {
              return {
                id,
                configured: false,
                enabled: true,
                healthy: false,
                detail: "secret missing",
                is_primary: id === primary,
              };
            }
            const hc = await adapter
              .healthCheck()
              .catch((e) => ({ ok: false, detail: (e as Error).message }));
            return {
              id,
              configured: true,
              enabled: true,
              healthy: !!hc.ok,
              detail: hc.detail,
              is_primary: id === primary,
            };
          }),
        );
        const healthy = items.filter((x) => x.healthy).length;
        const primaryOk = primary ? items.find((x) => x.id === primary)?.healthy : false;
        return { items, healthy, total: enabledIds.length, primary, primaryOk };
      });
      let status: ProbeStatus;
      let detail: string | undefined;
      const v = r.value;
      let breakdown: ProbeBreakdownItem[] | undefined;
      if (r.error || !v) {
        status = "down";
        detail = r.error ?? "email config unavailable";
      } else {
        breakdown = v.items;
        const summary = v.items
          .map((x) => `${x.id}: ${x.healthy ? "ok" : x.detail || "fail"}`)
          .join(" · ");
        if (v.total === 0) {
          status = "degraded";
          detail = "no email providers enabled";
        } else if (v.healthy === v.total) {
          status = "ok";
          detail = summary;
        } else if (v.healthy > 0 && v.primaryOk) {
          status = "degraded";
          detail = `primary ok, fallback issue — ${summary}`;
        } else if (v.healthy > 0) {
          status = "degraded";
          detail = `primary failing, fallback ok — ${summary}`;
        } else {
          status = "down";
          detail = summary || "all providers unhealthy";
        }
      }
      probes.push({ name: "email", status, latency_ms: r.ms, detail, breakdown });
    }

    // 5. Payment methods active count
    {
      const r = await timed(async () => {
        const { count, error } = await supabaseAdmin
          .from("payment_methods")
          .select("*", { count: "exact", head: true })
          .eq("enabled", true);

        if (error) throw new Error(error.message);
        return count ?? 0;
      });
      probes.push({
        name: "payments",
        status: r.error ? "down" : (r.value ?? 0) > 0 ? "ok" : "degraded",
        latency_ms: r.ms,
        detail: r.error ?? ((r.value ?? 0) > 0 ? `${r.value} active` : "no active methods"),
      });
    }

    // 6. Cron freshness — most recent storage_cleanup_history row
    {
      const r = await timed(async () => {
        const { data, error } = await supabaseAdmin
          .from("storage_cleanup_history")
          .select("created_at")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data?.created_at ?? null;
      });
      const age = r.value ? Date.now() - Date.parse(r.value as string) : Infinity;
      probes.push({
        name: "cron_storage_cleanup",
        status: r.error
          ? "unknown"
          : age < 7 * 24 * 3600_000
            ? "ok"
            : age < 30 * 24 * 3600_000
              ? "degraded"
              : "unknown",
        latency_ms: r.ms,
        detail:
          r.error ??
          (r.value ? `last run ${new Date(r.value as string).toISOString()}` : "never run"),
      });
    }

    // 7. Error rate — last hour
    {
      const r = await timed(async () => {
        const since = new Date(Date.now() - 3600_000).toISOString();
        const { count, error } = await supabaseAdmin
          .from("error_events")
          .select("*", { count: "exact", head: true })
          .gte("created_at", since);
        if (error) throw new Error(error.message);
        return count ?? 0;
      });
      const n = (r.value ?? 0) as number;
      probes.push({
        name: "errors_last_hour",
        status: r.error ? "unknown" : n < 10 ? "ok" : n < 50 ? "degraded" : "down",
        latency_ms: r.ms,
        detail: r.error ?? `${n} errors`,
        meta: { count: n },
      });
    }

    // 8. Storage usage snapshot — aggregate bytes freed across recent cleanup runs.
    {
      const r = await timed(async () => {
        const { data, error } = await supabaseAdmin
          .from("storage_cleanup_history")
          .select("bucket, bytes_freed, files_removed, created_at")
          .order("created_at", { ascending: false })
          .limit(20);
        if (error) throw new Error(error.message);
        const rows = data ?? [];
        const totalBytes = rows.reduce((s, row: any) => s + (Number(row.bytes_freed) || 0), 0);
        const totalFiles = rows.reduce((s, row: any) => s + (Number(row.files_removed) || 0), 0);
        return { rows: rows.length, totalBytes, totalFiles };
      });
      const v = r.value;
      const mb = v ? (v.totalBytes / (1024 * 1024)).toFixed(1) : "0";
      probes.push({
        name: "storage_usage",
        status: r.error ? "unknown" : "ok",
        latency_ms: r.ms,
        detail:
          r.error ??
          (v && v.rows > 0
            ? `${v.rows} recent runs · ${v.totalFiles.toLocaleString()} files removed · ${mb} MB freed`
            : "no cleanup runs recorded"),
        meta: v
          ? { runs: v.rows, files_removed: v.totalFiles, bytes_freed: v.totalBytes }
          : undefined,
      });
    }

    const overall = probes.reduce<ProbeStatus>((acc, p) => worst(acc, p.status), "ok");
    return {
      generated_at: new Date().toISOString(),
      overall,
      probes,
      release: releaseInfo(),
    };
  });
