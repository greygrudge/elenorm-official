/**
 * Staff-only observability endpoints for the enterprise dashboard.
 * All reads are gated by is_staff(). All writes require admin role.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  fetchCloudflareSnapshot,
  fetchR2Snapshot,
  fetchGscSnapshot,
  fetchDbSnapshot,
} from "./observability-sources.server";
import { percentile } from "./vitals-analytics";

async function assertStaff(context: { supabase: any; userId: string }) {
  const { data: allowed } = await context.supabase.rpc("is_staff" as any, {
    _user_id: context.userId,
  });
  if (!allowed) throw new Response("Forbidden", { status: 403 });
}
async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data: allowed } = await context.supabase.rpc("has_role" as any, {
    _user_id: context.userId,
    _role: "admin",
  });
  if (!allowed) throw new Response("Forbidden", { status: 403 });
}

const rangeSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24 * 7),
});

// ============================================================
// Deployments
// ============================================================
const deploymentSchema = z.object({
  version: z.string().min(1).max(120),
  commit_sha: z.string().max(80).nullable().optional(),
  branch: z.string().max(120).nullable().optional(),
  environment: z.string().max(40).default("production"),
  build_ms: z.number().int().nonnegative().nullable().optional(),
  deployer: z.string().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const recordDeployment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => deploymentSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("deployments" as any)
      .insert({
        version: data.version,
        commit_sha: data.commit_sha ?? null,
        branch: data.branch ?? null,
        environment: data.environment,
        build_ms: data.build_ms ?? null,
        deployer: data.deployer ?? context.userId,
        notes: data.notes ?? null,
        meta: data.meta ?? {},
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const listDeployments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(200).default(50) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("deployments" as any)
      .select("*")
      .order("deployed_at", { ascending: false })
      .limit(data.limit);
    return { deployments: (rows ?? []) as any[] };
  });

// ============================================================
// Deployment regression detection
// Compares vitals window before/after each deployment.
// ============================================================
type MetricDelta = {
  metric: string;
  before_p75: number;
  after_p75: number;
  delta_pct: number;
  sample_before: number;
  sample_after: number;
  verdict: "improved" | "stable" | "regressed" | "insufficient";
  confidence: "low" | "medium" | "high";
};

async function metricsForRange(
  supabaseAdmin: any,
  fromIso: string,
  toIso: string,
): Promise<Record<string, number[]>> {
  const { data } = await supabaseAdmin
    .from("web_vitals_events" as any)
    .select("metric, value")
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .limit(50000);
  const groups: Record<string, number[]> = {};
  for (const r of (data ?? []) as any[]) {
    (groups[r.metric] ??= []).push(Number(r.value));
  }
  return groups;
}

function verdictFor(deltaPct: number, sampleAfter: number): MetricDelta["verdict"] {
  if (sampleAfter < 30) return "insufficient";
  if (deltaPct <= -10) return "improved";
  if (deltaPct >= 10) return "regressed";
  return "stable";
}
function confidenceFor(sampleBefore: number, sampleAfter: number): MetricDelta["confidence"] {
  const min = Math.min(sampleBefore, sampleAfter);
  if (min >= 500) return "high";
  if (min >= 100) return "medium";
  return "low";
}

export const analyzeDeploymentRegressions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(10).default(5) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: deployments } = await supabaseAdmin
      .from("deployments" as any)
      .select("id, version, deployed_at, environment, commit_sha, branch")
      .order("deployed_at", { ascending: false })
      .limit(data.limit);
    const results: Array<{
      deployment: any;
      windowHours: number;
      metrics: MetricDelta[];
    }> = [];
    const windowHours = 6;
    for (const dep of (deployments ?? []) as any[]) {
      const t = new Date(dep.deployed_at).getTime();
      const beforeFrom = new Date(t - windowHours * 3600 * 1000).toISOString();
      const beforeTo = new Date(t - 60 * 1000).toISOString();
      const afterFrom = new Date(t + 60 * 1000).toISOString();
      const afterTo = new Date(t + windowHours * 3600 * 1000).toISOString();
      const [before, after] = await Promise.all([
        metricsForRange(supabaseAdmin, beforeFrom, beforeTo),
        metricsForRange(supabaseAdmin, afterFrom, afterTo),
      ]);
      const metrics: MetricDelta[] = [];
      for (const metric of ["LCP", "CLS", "INP", "FCP", "TTFB"]) {
        const b = before[metric] ?? [];
        const a = after[metric] ?? [];
        const bp = b.length ? percentile(b, 0.75) : 0;
        const ap = a.length ? percentile(a, 0.75) : 0;
        const deltaPct = bp > 0 ? ((ap - bp) / bp) * 100 : 0;
        metrics.push({
          metric,
          before_p75: bp,
          after_p75: ap,
          delta_pct: deltaPct,
          sample_before: b.length,
          sample_after: a.length,
          verdict: verdictFor(deltaPct, a.length),
          confidence: confidenceFor(b.length, a.length),
        });
      }
      results.push({ deployment: dep, windowHours, metrics });
    }
    return { results };
  });

// ============================================================
// API metrics
// ============================================================
export const adminGetApiMetrics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => rangeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("api_request_events" as any)
      .select("route, method, status, duration_ms, payload_bytes, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20000);
    const events = (rows ?? []) as unknown as Array<{
      route: string;
      method: string;
      status: number;
      duration_ms: number;
      payload_bytes: number | null;
      created_at: string;
    }>;
    if (events.length === 0) {
      return {
        configured: false,
        reason:
          "No server-function calls have been instrumented yet. Wrap handlers with `timed(...)` from src/lib/api-metrics.server.ts to start collecting.",
        totals: null,
        routes: [] as any[],
        statusDistribution: {} as Record<string, number>,
      };
    }
    const totalRequests = events.length;
    const errors = events.filter((e) => e.status >= 400).length;
    const durations = events.map((e) => e.duration_ms);
    const totals = {
      total: totalRequests,
      error_rate: totalRequests ? errors / totalRequests : 0,
      p50: percentile(durations, 0.5),
      p75: percentile(durations, 0.75),
      p95: percentile(durations, 0.95),
      p99: percentile(durations, 0.99),
      avg: durations.reduce((a, b) => a + b, 0) / durations.length,
      largest_payload_bytes: events.reduce((max, e) => Math.max(max, e.payload_bytes ?? 0), 0),
    };
    const routeMap = new Map<string, typeof events>();
    for (const e of events) {
      const arr = routeMap.get(e.route) ?? [];
      arr.push(e);
      routeMap.set(e.route, arr);
    }
    const routes = [...routeMap.entries()]
      .map(([route, list]) => {
        const ds = list.map((x) => x.duration_ms);
        const errs = list.filter((x) => x.status >= 400).length;
        return {
          route,
          count: list.length,
          avg_ms: ds.reduce((a, b) => a + b, 0) / ds.length,
          p95_ms: percentile(ds, 0.95),
          error_rate: list.length ? errs / list.length : 0,
          errors: errs,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 50);
    const statusDistribution: Record<string, number> = {};
    for (const e of events) {
      const bucket = `${Math.floor(e.status / 100)}xx`;
      statusDistribution[bucket] = (statusDistribution[bucket] ?? 0) + 1;
    }
    return { configured: true, totals, routes, statusDistribution };
  });

// ============================================================
// Infrastructure sources (Cloudflare, R2, GSC, DB)
// ============================================================
export const adminGetInfraSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => rangeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const [cf, r2, gsc, db] = await Promise.all([
      fetchCloudflareSnapshot(data.windowHours),
      fetchR2Snapshot(),
      fetchGscSnapshot(28),
      fetchDbSnapshot(),
    ]);
    return { cloudflare: cf, r2, gsc, database: db };
  });

// ============================================================
// Alerts
// ============================================================
const alertCreateSchema = z.object({
  category: z.enum([
    "performance",
    "seo",
    "infrastructure",
    "database",
    "storage",
    "api",
    "cloudflare",
    "deployment",
  ]),
  severity: z.enum(["info", "warning", "critical"]),
  title: z.string().min(1).max(280),
  cause: z.string().max(2000).nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  suggested_fix: z.string().max(2000).nullable().optional(),
  affected_routes: z.array(z.string()).nullable().optional(),
  affected_users: z.number().int().nonnegative().nullable().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export const listAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        includeResolved: z.boolean().default(false),
        limit: z.number().int().min(1).max(200).default(100),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("observability_alerts" as any)
      .select("*")
      .order("detected_at", { ascending: false })
      .limit(data.limit);
    if (!data.includeResolved) q = q.is("resolved_at", null);
    const { data: rows } = await q;
    return { alerts: (rows ?? []) as any[] };
  });

export const createAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => alertCreateSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("observability_alerts" as any)
      .insert({ ...data, meta: data.meta ?? {} })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    if (data.severity === "warning" || data.severity === "critical") {
      try {
        const { dispatchOperationalAlert } = await import("./alerting.server");
        await dispatchOperationalAlert({
          category: data.category,
          severity: data.severity,
          title: data.title,
          cause: data.cause,
          suggested_fix: data.suggested_fix,
          affected_routes: data.affected_routes,
          meta: data.meta,
        });
      } catch (e) {
        console.warn("[alerts] fan-out skipped:", (e as Error).message);
      }
    }
    return row;
  });

export const resolveAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("observability_alerts" as any)
      .update({ resolved_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================
// Operational Alert Channels & Delivery Ledger (Phase 4.3)
// ============================================================
export type AlertDeliverySummary = {
  id: string;
  channel: string;
  severity: string;
  category: string;
  title: string;
  status: string;
  error: string | null;
  latency_ms: number | null;
  created_at: string;
};

export const getAlertingChannelsStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { isValidWebhookUrl, loadAlertingConfig } = await import("./alerting.server");
    const { maskKey } = await import("./api-keys.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [cfg, { data: deliveries }] = await Promise.all([
      loadAlertingConfig(),
      supabaseAdmin
        .from("alert_deliveries" as never)
        .select("id, channel, severity, category, title, status, error, latency_ms, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    return {
      slack_configured: isValidWebhookUrl(cfg.slack_webhook_url),
      discord_configured: isValidWebhookUrl(cfg.discord_webhook_url),
      slack_masked: maskKey(cfg.slack_webhook_url),
      discord_masked: maskKey(cfg.discord_webhook_url),
      email_enabled: cfg.email_enabled,
      min_severity: cfg.min_severity,
      cooldown_minutes: cfg.cooldown_minutes,
      deliveries: (deliveries ?? []) as AlertDeliverySummary[],
    };
  });

const alertingSettingsSchema = z.object({
  slack_webhook_url: z.string().trim().max(500).optional(),
  discord_webhook_url: z.string().trim().max(500).optional(),
  clear_slack: z.boolean().optional(),
  clear_discord: z.boolean().optional(),
  email_enabled: z.boolean().optional(),
  min_severity: z.enum(["warning", "critical"]).optional(),
  cooldown_minutes: z.number().int().min(1).max(1440).optional(),
});

export const saveAlertingSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => alertingSettingsSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { isValidWebhookUrl, loadAlertingConfig } = await import("./alerting.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const cur = await loadAlertingConfig();
    if (data.slack_webhook_url && !isValidWebhookUrl(data.slack_webhook_url)) {
      throw new Error("Slack webhook must be a public HTTPS URL.");
    }
    if (data.discord_webhook_url && !isValidWebhookUrl(data.discord_webhook_url)) {
      throw new Error("Discord webhook must be a public HTTPS URL.");
    }

    const next = {
      slack_webhook_url: data.clear_slack
        ? ""
        : data.slack_webhook_url
          ? data.slack_webhook_url
          : cur.slack_webhook_url,
      discord_webhook_url: data.clear_discord
        ? ""
        : data.discord_webhook_url
          ? data.discord_webhook_url
          : cur.discord_webhook_url,
      email_enabled: data.email_enabled ?? cur.email_enabled,
      min_severity: data.min_severity ?? cur.min_severity,
      cooldown_minutes: data.cooldown_minutes ?? cur.cooldown_minutes,
    };

    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "alerting", value: next as never }, { onConflict: "key" });
    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "alerting.settings.update",
        entity: "site_settings",
        entity_id: "alerting",
        meta: {
          slack_set: Boolean(next.slack_webhook_url),
          discord_set: Boolean(next.discord_webhook_url),
          email_enabled: next.email_enabled,
          min_severity: next.min_severity,
          cooldown_minutes: next.cooldown_minutes,
        },
      });
    } catch {
      /* audit log best-effort */
    }
    return { ok: true };
  });

export const sendTestOperationalAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { dispatchOperationalAlert } = await import("./alerting.server");
    return dispatchOperationalAlert({
      category: "infrastructure",
      severity: "info",
      title: "ELENORM Platform Test Alert",
      cause: "Manual alert-channel verification triggered from /admin/platform.",
      suggested_fix:
        "No action required — verifies Slack, Discord, Push, and Admin Email delivery.",
      affected_routes: ["/admin/platform"],
      dedupeKey: `manual_test:${Date.now()}`,
      forceTest: true,
    });
  });
