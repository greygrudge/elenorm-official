type Json = string | number | boolean | null | { [k: string]: Json } | Json[];
/**
 * Security Intelligence server functions — enterprise threat analytics,
 * global risk search, customer and order risk scoring, and IP blocklist CRUD.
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

const uuidSchema = z.object({ id: z.string().uuid() });
const ipSchema = z.object({ ip: z.string().min(1).max(80) });
const searchSchema = z.object({ q: z.string().min(1).max(120) });
const timelineSchema = z.object({
  userId: z.string().uuid(),
  limit: z.number().int().min(1).max(500).default(100),
});

export const secIntelDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { data, error } = await context.supabase.rpc("security_dashboard_widgets" as any);
    if (error) throw new Error(error.message);
    return (data ?? {}) as Json;
  });

export const secIntelOrderRisk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => uuidSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("order_risk_scoring"))) {
      return { score: 0, level: "disabled", factors: [] };
    }
    const { data: r, error } = await context.supabase.rpc("security_compute_order_risk" as any, {
      _order_id: data.id,
    });
    if (error) throw new Error(error.message);
    return (r ?? { score: 0, level: "low", factors: [] }) as {
      score: number;
      level: string;
      factors: Array<{ code: string; weight: number; detail?: string }>;
    };
  });

export const secIntelOrderVerification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => uuidSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_order_verification" as any, {
      _order_id: data.id,
    });
    if (error) throw new Error(error.message);
    return (r ?? {}) as Json;
  });

export const secIntelCustomerScore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => uuidSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_customer_score" as any, {
      _user_id: data.id,
    });
    if (error) throw new Error(error.message);
    return (r ?? {}) as Json;
  });

export const secIntelCustomerTimeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => timelineSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_customer_timeline" as any, {
      _user_id: data.userId,
      _limit: data.limit,
    });
    if (error) throw new Error(error.message);
    return (r ?? []) as Array<{
      occurred_at: string;
      kind: string;
      label: string;
      detail: string;
      ip: string | null;
      meta: Json;
    }>;
  });

export const secIntelCustomerInsights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => uuidSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_customer_insights" as any, {
      _user_id: data.id,
    });
    if (error) throw new Error(error.message);
    return ((r as { insights?: string[] } | null)?.insights ?? []) as string[];
  });

export const secIntelIpIntelligence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => ipSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_ip_intelligence" as any, {
      _ip: data.ip,
    });
    if (error) throw new Error(error.message);
    return (r ?? {}) as Json;
  });

export const secIntelGlobalSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => searchSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { data: r, error } = await context.supabase.rpc("security_global_search" as any, {
      _q: data.q,
    });
    if (error) throw new Error(error.message);
    return (r ?? {}) as {
      ips?: Array<{ ip: string; last_seen: string }>;
      users?: Array<{
        user_id: string;
        email: string | null;
        display_name: string | null;
        username: string | null;
      }>;
      orders?: Array<{
        id: string;
        order_number: string;
        customer_name: string | null;
        email: string | null;
        total_bdt: number;
        status: string;
        created_at: string;
      }>;
      devices?: Array<{
        id: string;
        user_id: string;
        device_name: string | null;
        device_hash: string | null;
        last_seen: string | null;
      }>;
    };
  });

// ---------- Blocked IPs Enforcement & Management ----------

export const adminListBlockedIps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("blocked_ips")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const adminBlockIp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ip_address: z.string().min(1).max(80),
        reason: z.string().min(2).max(500),
        risk_score: z.number().int().min(0).max(100).default(80),
        threat_type: z.string().default("malicious_traffic"),
        blocked_days: z.number().int().min(1).max(365).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const blockedUntil = data.blocked_days
      ? new Date(Date.now() + data.blocked_days * 24 * 3600 * 1000).toISOString()
      : null;

    const { data: record, error } = await supabaseAdmin
      .from("blocked_ips")
      .upsert(
        {
          ip_address: data.ip_address.trim(),
          reason: data.reason.trim(),
          risk_score: data.risk_score,
          threat_type: data.threat_type,
          blocked_by: (context as any).userId,
          blocked_until: blockedUntil,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "ip_address" },
      )
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: (context as any).userId,
        action: "security.block_ip",
        entity: "blocked_ips",
        entity_id: record.id,
        meta: { ip: data.ip_address, reason: data.reason },
      });
    } catch {
      // ignore
    }

    return { success: true, record };
  });

export const adminUnblockIp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("blocked_ips")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("id", data.id);

    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: (context as any).userId,
        action: "security.unblock_ip",
        entity: "blocked_ips",
        entity_id: data.id,
      });
    } catch {
      // ignore
    }

    return { success: true };
  });

// ---------- High-Speed Rust WASM Security Threat Analysis ----------

export const adminAnalyzeThreatBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Fetch recent audit logs and security activity
    const { data: logs } = await supabaseAdmin
      .from("admin_activity_log")
      .select("ip_address, action, created_at")
      .order("created_at", { ascending: false })
      .limit(500);

    const { data: errors } = await supabaseAdmin
      .from("error_events")
      .select("message, status, created_at, meta")
      .order("created_at", { ascending: false })
      .limit(200);

    const rawEvents: Array<{
      ip_address?: string | null;
      action?: string | null;
      created_at?: string | null;
      status?: string | null;
    }> = [];

    for (const l of logs ?? []) {
      rawEvents.push({
        ip_address: l.ip_address,
        action: l.action,
        created_at: l.created_at,
        status: "ok",
      });
    }

    for (const e of errors ?? []) {
      const metaIp = (e.meta as any)?.ip || (e.meta as any)?.ip_address;
      rawEvents.push({
        ip_address: metaIp ?? null,
        action: e.message,
        created_at: e.created_at,
        status: e.status ?? "error",
      });
    }

    const { analyzeSecurityEvents } = await import("@/lib/rust/engine");
    return await analyzeSecurityEvents(rawEvents);
  });
