/**
 * Server functions for the Enterprise Reliability Platform.
 * Read-only queries used by /admin/reliability and /status.
 * All access is gated by is_staff() except for `getPublicStatus`,
 * which exposes only aggregate operational status (no counts, no PII).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

async function assertStaff(context: { supabase: any; userId: string }) {
  const { data: ok } = await context.supabase.rpc("is_staff" as any, { _user_id: context.userId });
  if (!ok) throw new Response("Forbidden", { status: 403 });
}
async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data: ok } = await context.supabase.rpc("has_role" as any, {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!ok) throw new Response("Forbidden", { status: 403 });
}

const windowSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .default(24 * 7),
});

// ============================================================
// Trigger a run manually
// ============================================================
export const triggerReliabilityRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { runAllChecks } = await import("./reliability.server");
    return runAllChecks();
  });

// ============================================================
// Health / uptime
// ============================================================
export const getHealthSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("health_checks" as any)
      .select("target, category, status, latency_ms, http_status, error, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5000);

    const byTarget = new Map<
      string,
      {
        target: string;
        category: string;
        total: number;
        healthy: number;
        degraded: number;
        down: number;
        not_configured: number;
        p50: number;
        p95: number;
        last_status: string;
        last_latency: number;
        last_error: string | null;
        last_at: string;
      }
    >();

    for (const r of (rows ?? []) as any[]) {
      let g = byTarget.get(r.target);
      if (!g) {
        g = {
          target: r.target,
          category: r.category,
          total: 0,
          healthy: 0,
          degraded: 0,
          down: 0,
          not_configured: 0,
          p50: 0,
          p95: 0,
          last_status: r.status,
          last_latency: r.latency_ms ?? 0,
          last_error: r.error,
          last_at: r.created_at,
        };
        byTarget.set(r.target, g);
      }
      g.total += 1;
      (g as any)[r.status] = ((g as any)[r.status] ?? 0) + 1;
    }
    // Compute percentiles
    const latByTarget = new Map<string, number[]>();
    for (const r of (rows ?? []) as any[]) {
      if (typeof r.latency_ms === "number") {
        const arr = latByTarget.get(r.target) ?? [];
        arr.push(r.latency_ms);
        latByTarget.set(r.target, arr);
      }
    }
    for (const [t, arr] of latByTarget) {
      arr.sort((a, b) => a - b);
      const g = byTarget.get(t);
      if (g) {
        g.p50 = arr[Math.floor(arr.length * 0.5)] ?? 0;
        g.p95 = arr[Math.floor(arr.length * 0.95)] ?? 0;
      }
    }
    const targets = Array.from(byTarget.values()).map((g) => ({
      ...g,
      uptime_pct: g.total ? ((g.healthy + g.degraded) / g.total) * 100 : null,
    }));
    return { since, targets };
  });

// ============================================================
// Synthetic
// ============================================================
export const getSyntheticSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("synthetic_checks" as any)
      .select("route, status, http_status, ttfb_ms, total_ms, bytes, error, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(2000);
    return { since, rows: rows ?? [] };
  });

// ============================================================
// Dependencies
// ============================================================
export const getDependencies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("dependency_status" as any)
      .select("dependency, status, latency_ms, error, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    return data ?? [];
  });

// ============================================================
// Error groups
// ============================================================
export const getErrorGroups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("error_groups" as any)
      .select("*")
      .order("last_seen", { ascending: false })
      .limit(100);
    return data ?? [];
  });

// ============================================================
// Availability KPIs
// ============================================================
export const getAvailability = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = Date.now();
    async function window(days: number) {
      const since = new Date(now - days * 86400 * 1000).toISOString();
      const { data } = await supabaseAdmin
        .from("health_checks" as any)
        .select("status, latency_ms, created_at")
        .eq("target", "homepage")
        .gte("created_at", since);
      const rows = (data ?? []) as any[];
      const total = rows.length;
      const healthy = rows.filter((r) => r.status === "healthy" || r.status === "degraded").length;
      return {
        total,
        uptime_pct: total ? (healthy / total) * 100 : null,
        incidents: rows.filter((r) => r.status === "down").length,
      };
    }
    const [d30, d90] = await Promise.all([window(30), window(90)]);
    return {
      "30d": d30,
      "90d": d90,
    };
  });

// ============================================================
// Security events
// ============================================================
export const getSecurityEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("security_events" as any)
      .select("event_type, severity, ip, route, message, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(500);
    // Also surface rate_limits pressure from existing table
    const { count: rlCount } = await supabaseAdmin
      .from("rate_limits")
      .select("id", { count: "exact", head: true })
      .gte("created_at", since);
    return { events: rows ?? [], rate_limit_hits: rlCount ?? 0 };
  });

// ============================================================
// Capacity
// ============================================================
export const getCapacity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? { windowHours: 24 * 30 }))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("capacity_snapshots" as any)
      .select("metric, value, unit, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(2000);
    return rows ?? [];
  });

// ============================================================
// Backup verifications
// ============================================================
export const getBackupVerifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("backup_verifications" as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    return data ?? [];
  });

// ============================================================
// Incident timeline — correlates deployments, alerts, health, errors, security
// ============================================================
export const getIncidentTimeline = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();

    const [deps, alerts, downs, errs, sec] = await Promise.all([
      supabaseAdmin
        .from("deployments" as any)
        .select("id, version, environment, created_at, notes")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("observability_alerts" as any)
        .select("id, title, severity, status, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("health_checks" as any)
        .select("target, status, error, created_at")
        .eq("status", "down")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(500),
      supabaseAdmin
        .from("error_events")
        .select("id, message, severity, route, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(500),
      supabaseAdmin
        .from("security_events" as any)
        .select("id, event_type, severity, message, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    const events: any[] = [];
    for (const d of (deps.data ?? []) as any[])
      events.push({
        kind: "deployment",
        severity: "info",
        at: d.created_at,
        title: `Deploy ${d.version}`,
        meta: d,
      });
    for (const a of (alerts.data ?? []) as any[])
      events.push({
        kind: "alert",
        severity: a.severity,
        at: a.created_at,
        title: a.title,
        meta: a,
      });
    for (const h of (downs.data ?? []) as any[])
      events.push({
        kind: "health",
        severity: "critical",
        at: h.created_at,
        title: `${h.target} DOWN`,
        meta: h,
      });
    for (const e of (errs.data ?? []) as any[])
      events.push({
        kind: "error",
        severity: e.severity ?? "error",
        at: e.created_at,
        title: (e.message ?? "").slice(0, 120),
        meta: e,
      });
    for (const s of (sec.data ?? []) as any[])
      events.push({
        kind: "security",
        severity: s.severity ?? "warning",
        at: s.created_at,
        title: `${s.event_type}: ${(s.message ?? "").slice(0, 100)}`,
        meta: s,
      });

    events.sort((a, b) => (a.at < b.at ? 1 : -1));
    return events.slice(0, 500);
  });

// ============================================================
// Maintenance mode (read+write into site_settings.maintenance)
// ============================================================
const maintenanceSchema = z.object({
  enabled: z.boolean(),
  read_only: z.boolean().default(false),
  message: z.string().max(500).default(""),
  scheduled_until: z.string().nullable().optional(),
});

export const getMaintenanceState = createServerFn({ method: "GET" }).handler(async () => {
  const sb = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { data } = await sb
    .from("site_settings")
    .select("value")
    .eq("key", "maintenance")
    .maybeSingle();
  const v = (data?.value ?? {}) as any;
  return {
    enabled: !!v.enabled,
    read_only: !!v.read_only,
    message: typeof v.message === "string" ? v.message : "",
    scheduled_until: v.scheduled_until ?? null,
  };
});

export const setMaintenanceState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => maintenanceSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "maintenance", value: data as any }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    const { invalidateMaintenanceCache } = await import("./maintenance.server");
    invalidateMaintenanceCache();
    return data;
  });

// ============================================================
// Public status (no auth) — aggregate only
// ============================================================
export const getPublicStatus = createServerFn({ method: "GET" }).handler(async () => {
  const sb = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const h = new Headers(init?.headers);
          const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
            h.delete("Authorization");
          h.set("apikey", key);
          return fetch(input, { ...init, headers: h });
        },
      },
    },
  );
  // Public status page reads maintenance + last dependency snapshot from a locked-down aggregate.
  // We expose ONE public row via site_settings.public_status which is written by the reliability
  // runner (see below) — no internal metrics are ever returned directly.
  const { data } = await sb
    .from("site_settings")
    .select("value")
    .eq("key", "public_status")
    .maybeSingle();
  const v = (data?.value ?? {}) as any;
  return {
    overall: (v.overall ?? "operational") as
      "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance",
    updated_at: v.updated_at ?? null,
    components: (v.components ?? []) as Array<{ name: string; status: string }>,
    message: v.message ?? null,
  };
});
