/**
 * Security & Activity — staff-only server functions powering /admin/security.
 *
 * Reads from: security_events, api_request_events (event_type='page_view'),
 * admin_activity_log, trusted_devices, audit_settings, orders.
 * All reads gated by is_staff(). Writes (retention config, trust toggle,
 * revoke) require admin role.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertStaff(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("is_staff" as any, { _user_id: ctx.userId });
  if (!data) throw new Response("Forbidden", { status: 403 });
}
async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_role" as any, {
    _user_id: ctx.userId,
    _role: "admin",
  });
  if (!data) throw new Response("Forbidden", { status: 403 });
}

const windowSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .default(24),
});

// ============================================================
// Overview / KPIs
// ============================================================
export const securityOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [evtsRes, pvsRes, ordersRes, adminRes] = await Promise.all([
      supabaseAdmin
        .from("security_events" as any)
        .select("event_type, severity, user_id, ip, country, created_at, risk_level")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(5000),
      supabaseAdmin
        .from("api_request_events" as any)
        .select("ip, user_id, country, session_id, created_at")
        .eq("event_type", "page_view")
        .gte("created_at", since)
        .limit(20000),
      supabaseAdmin
        .from("orders" as any)
        .select("id, ip_address, country, city, created_at, total_bdt, user_id")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(2000),
      supabaseAdmin
        .from("admin_activity_log" as any)
        .select("action, user_id, ip_address, country, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(2000),
    ]);
    const evts = (evtsRes.data ?? []) as any[];
    const pvs = (pvsRes.data ?? []) as any[];
    const orders = (ordersRes.data ?? []) as any[];
    const adminEvts = (adminRes.data ?? []) as any[];

    const uniqueIps = new Set(pvs.map((p) => p.ip).filter(Boolean));
    const uniqueSessions = new Set(pvs.map((p) => p.session_id).filter(Boolean));
    const uniqueUsers = new Set(pvs.map((p) => p.user_id).filter(Boolean));

    const loginSuccess = evts.filter((e) => e.event_type === "auth.login_success").length;
    const loginFail = evts.filter((e) => e.event_type === "auth.login_failure").length;
    const successRate = loginSuccess + loginFail > 0
      ? loginSuccess / (loginSuccess + loginFail)
      : null;

    const countries = new Map<string, number>();
    for (const p of pvs) if (p.country) countries.set(p.country, (countries.get(p.country) ?? 0) + 1);
    const topCountries = [...countries.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([country, count]) => ({ country, count }));

    // Hourly page-view buckets
    const buckets = new Map<string, number>();
    for (const p of pvs) {
      const d = new Date(p.created_at);
      d.setMinutes(0, 0, 0);
      const key = d.toISOString();
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    const timeseries = [...buckets.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([t, count]) => ({ t, count }));

    return {
      windowHours: data.windowHours,
      totals: {
        page_views: pvs.length,
        unique_ips: uniqueIps.size,
        unique_sessions: uniqueSessions.size,
        unique_users: uniqueUsers.size,
        orders: orders.length,
        admin_actions: adminEvts.length,
        login_success: loginSuccess,
        login_fail: loginFail,
        login_success_rate: successRate,
        security_events: evts.length,
        high_risk: evts.filter((e) => e.risk_level === "high").length,
      },
      topCountries,
      timeseries,
    };
  });

// ============================================================
// Live activity feed — merged stream of newest events
// ============================================================
export const securityLiveActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(200).default(80) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [pvsRes, secRes, ordRes, admRes] = await Promise.all([
      supabaseAdmin
        .from("api_request_events" as any)
        .select("created_at, route, ip, country, city, user_id, session_id, user_agent")
        .eq("event_type", "page_view")
        .order("created_at", { ascending: false })
        .limit(data.limit),
      supabaseAdmin
        .from("security_events" as any)
        .select("created_at, event_type, severity, risk_level, ip, country, city, user_id, message")
        .order("created_at", { ascending: false })
        .limit(data.limit),
      supabaseAdmin
        .from("orders" as any)
        .select("created_at, id, order_number, ip_address, country, city, user_id, total_bdt")
        .order("created_at", { ascending: false })
        .limit(data.limit),
      supabaseAdmin
        .from("admin_activity_log" as any)
        .select("created_at, action, user_id, ip_address, country, city, entity")
        .order("created_at", { ascending: false })
        .limit(data.limit),
    ]);
    const items: Array<{
      kind: "page_view" | "security" | "order" | "admin";
      created_at: string;
      title: string;
      subtitle: string | null;
      ip: string | null;
      country: string | null;
      city: string | null;
      user_id: string | null;
      severity?: string;
      risk?: string | null;
    }> = [];
    for (const r of (pvsRes.data ?? []) as any[]) {
      items.push({
        kind: "page_view",
        created_at: r.created_at,
        title: r.route ?? "/",
        subtitle: r.user_id ? "authenticated" : "guest",
        ip: r.ip ?? null,
        country: r.country ?? null,
        city: r.city ?? null,
        user_id: r.user_id ?? null,
      });
    }
    for (const r of (secRes.data ?? []) as any[]) {
      items.push({
        kind: "security",
        created_at: r.created_at,
        title: r.event_type,
        subtitle: r.message ?? null,
        ip: r.ip ?? null,
        country: r.country ?? null,
        city: r.city ?? null,
        user_id: r.user_id ?? null,
        severity: r.severity,
        risk: r.risk_level,
      });
    }
    for (const r of (ordRes.data ?? []) as any[]) {
      items.push({
        kind: "order",
        created_at: r.created_at,
        title: `Order ${r.order_number ?? r.id.slice(0, 8)}`,
        subtitle: `৳${r.total_bdt ?? 0}`,
        ip: r.ip_address ?? null,
        country: r.country ?? null,
        city: r.city ?? null,
        user_id: r.user_id ?? null,
      });
    }
    for (const r of (admRes.data ?? []) as any[]) {
      items.push({
        kind: "admin",
        created_at: r.created_at,
        title: r.action,
        subtitle: r.entity ?? null,
        ip: r.ip_address ?? null,
        country: r.country ?? null,
        city: r.city ?? null,
        user_id: r.user_id ?? null,
      });
    }
    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { items: items.slice(0, data.limit) };
  });

// ============================================================
// Login history
// ============================================================
export const securityLoginHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        result: z.enum(["all", "success", "failure"]).default("all"),
        limit: z.number().int().min(1).max(500).default(200),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("security_events" as any)
      .select(
        "id, created_at, event_type, severity, risk_level, risk_score, ip, country, region, city, browser, os, device_type, user_id, message, user_agent",
      )

      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.result === "success") q = q.eq("event_type", "auth.login_success");
    else if (data.result === "failure") q = q.eq("event_type", "auth.login_failure");
    else q = q.in("event_type", ["auth.login_success", "auth.login_failure"]);
    const { data: rows } = await q;
    return { rows: (rows ?? []) as any[] };
  });

// ============================================================
// Order security — IP/risk view of recent orders
// ============================================================
export const securityOrderRisk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(500).default(100) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("orders" as any)
      .select(
        "id, order_number, created_at, customer_name, email, phone, total_bdt, status, payment_status, ip_address, country, region, city, browser, os, device_type, user_id, risk_score, risk_level",
      )
      .order("created_at", { ascending: false })
      .limit(data.limit);

    const list = (rows ?? []) as any[];
    // Rough per-IP order counts for risk hinting.
    const ipCounts = new Map<string, number>();
    for (const r of list) if (r.ip_address) ipCounts.set(r.ip_address, (ipCounts.get(r.ip_address) ?? 0) + 1);
    return {
      rows: list.map((r) => ({
        ...r,
        orders_from_ip: r.ip_address ? ipCounts.get(r.ip_address) ?? 1 : 1,
      })),
    };
  });

// ============================================================
// Customer security — recent per-customer signal
// ============================================================
export const securityCustomerSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(200).default(60) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Pull recent security events grouped per user
    const { data: rows } = await supabaseAdmin
      .from("security_events" as any)
      .select("user_id, event_type, ip, country, city, created_at, risk_level")
      .not("user_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(5000);
    const map = new Map<
      string,
      {
        user_id: string;
        last_active: string;
        last_ip: string | null;
        last_country: string | null;
        last_city: string | null;
        events: number;
        failed_logins: number;
        high_risk: number;
      }
    >();
    for (const r of (rows ?? []) as any[]) {
      const s =
        map.get(r.user_id) ??
        {
          user_id: r.user_id,
          last_active: r.created_at,
          last_ip: r.ip ?? null,
          last_country: r.country ?? null,
          last_city: r.city ?? null,
          events: 0,
          failed_logins: 0,
          high_risk: 0,
        };
      s.events++;
      if (r.event_type === "auth.login_failure") s.failed_logins++;
      if (r.risk_level === "high") s.high_risk++;
      map.set(r.user_id, s);
    }
    const arr = [...map.values()]
      .sort((a, b) => b.last_active.localeCompare(a.last_active))
      .slice(0, data.limit);
    // Best-effort email lookup
    try {
      for (const s of arr) {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(s.user_id);
        (s as any).email = u?.user?.email ?? null;
      }
    } catch {
      /* ignore */
    }
    return { rows: arr };
  });

// ============================================================
// Fraud alerts (heuristic; never auto-blocks)
// ============================================================
export const securityFraudAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => windowSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [failuresRes, ordersRes, signupsRes, cfgRes] = await Promise.all([
      supabaseAdmin
        .from("security_events" as any)
        .select("ip, user_id, created_at")
        .eq("event_type", "auth.login_failure")
        .gte("created_at", since)
        .limit(5000),
      supabaseAdmin
        .from("orders" as any)
        .select("id, order_number, ip_address, created_at, user_id, total_bdt")
        .gte("created_at", since)
        .limit(2000),
      supabaseAdmin
        .from("security_events" as any)
        .select("ip, user_id, created_at")
        .eq("event_type", "auth.signup")
        .gte("created_at", since)
        .limit(2000),
      supabaseAdmin
        .from("audit_settings" as any)
        .select("fraud_thresholds")
        .eq("id", true)
        .maybeSingle(),
    ]);
    const thresholds = ((cfgRes.data as any)?.fraud_thresholds ?? {}) as Record<string, number>;
    const failThreshold = Number(thresholds.failed_logins_per_ip ?? 8);
    const orderIpThreshold = Number(thresholds.orders_per_ip ?? 6);
    const signupIpThreshold = Number(thresholds.signups_per_ip ?? 5);

    const alerts: Array<{
      kind: string;
      severity: "info" | "warning" | "critical";
      ip: string | null;
      count: number;
      hint: string;
    }> = [];

    const byIp = <T extends { ip?: string | null; ip_address?: string | null }>(rows: T[]) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const ip = (r.ip ?? (r as any).ip_address) as string | null;
        if (!ip) continue;
        m.set(ip, (m.get(ip) ?? 0) + 1);
      }
      return m;
    };

    for (const [ip, c] of byIp((failuresRes.data ?? []) as any[]).entries()) {
      if (c >= failThreshold) {
        alerts.push({
          kind: "excessive_failed_logins",
          severity: c >= failThreshold * 2 ? "critical" : "warning",
          ip,
          count: c,
          hint: `${c} failed logins from ${ip} in the last ${data.windowHours}h — consider a temporary block if pattern continues.`,
        });
      }
    }
    for (const [ip, c] of byIp((ordersRes.data ?? []) as any[]).entries()) {
      if (c >= orderIpThreshold) {
        alerts.push({
          kind: "many_orders_one_ip",
          severity: "warning",
          ip,
          count: c,
          hint: `${c} orders originated from ${ip} — review for fraud or drop-ship abuse.`,
        });
      }
    }
    for (const [ip, c] of byIp((signupsRes.data ?? []) as any[]).entries()) {
      if (c >= signupIpThreshold) {
        alerts.push({
          kind: "rapid_signups",
          severity: c >= signupIpThreshold * 2 ? "critical" : "warning",
          ip,
          count: c,
          hint: `${c} new accounts from ${ip} — likely automation or promo abuse.`,
        });
      }
    }
    alerts.sort((a, b) => b.count - a.count);
    return {
      alerts,
      thresholds: {
        failed_logins_per_ip: failThreshold,
        orders_per_ip: orderIpThreshold,
        signups_per_ip: signupIpThreshold,
      },
    };
  });

// ============================================================
// Trusted devices
// ============================================================
export const securityListTrustedDevices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(500).default(200) }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("trusted_devices" as any)
      .select("*")
      .order("last_seen", { ascending: false })
      .limit(data.limit);
    return { rows: (rows ?? []) as any[] };
  });

export const securityRevokeDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("trusted_devices" as any)
      .update({ revoked_at: new Date().toISOString(), trusted: false })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================
// Retention + fraud threshold settings
// ============================================================
export const securityGetSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("audit_settings" as any)
      .select("*")
      .eq("id", true)
      .maybeSingle();
    return {
      retention_days: (data as any)?.retention_days ?? {
        page_view: 30,
        security_event: 180,
        geo_ip_cache: 90,
      },
      fraud_thresholds: (data as any)?.fraud_thresholds ?? {
        failed_logins_per_ip: 8,
        orders_per_ip: 6,
        signups_per_ip: 5,
      },
    };
  });

const settingsSchema = z.object({
  retention_days: z
    .object({
      page_view: z.number().int().min(1).max(730),
      security_event: z.number().int().min(1).max(730),
      geo_ip_cache: z.number().int().min(1).max(730),
    })
    .partial()
    .optional(),
  fraud_thresholds: z
    .object({
      failed_logins_per_ip: z.number().int().min(1).max(1000),
      orders_per_ip: z.number().int().min(1).max(1000),
      signups_per_ip: z.number().int().min(1).max(1000),
    })
    .partial()
    .optional(),
});

export const securityUpdateSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => settingsSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cur } = await supabaseAdmin
      .from("audit_settings" as any)
      .select("*")
      .eq("id", true)
      .maybeSingle();
    const payload: any = { id: true };
    if (data.retention_days) {
      payload.retention_days = { ...((cur as any)?.retention_days ?? {}), ...data.retention_days };
    }
    if (data.fraud_thresholds) {
      payload.fraud_thresholds = {
        ...((cur as any)?.fraud_thresholds ?? {}),
        ...data.fraud_thresholds,
      };
    }
    const { error } = await supabaseAdmin
      .from("audit_settings" as any)
      .upsert(payload, { onConflict: "id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const securityRunRetentionNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("run_data_retention" as any);
    if (error) throw new Error(error.message);
    return data;
  });
