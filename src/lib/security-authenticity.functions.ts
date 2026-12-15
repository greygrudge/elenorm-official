/**
 * Staff-facing authenticity server functions (Security → Authenticity tab).
 *
 * Reads are staff-gated; watchlist writes require `security` write access via
 * `has_area_access` and are recorded in the admin activity log. Nothing here
 * blocks a customer — the watchlist and risk scores are review aids only.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertStaff(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("is_staff" as any, { _user_id: ctx.userId });
  if (!data) throw new Response("Forbidden", { status: 403 });
}

async function assertSecurityWrite(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_area_access" as any, {
    _user_id: ctx.userId,
    _area: "security",
    _mode: "write",
  });
  if (!data) throw new Response("Forbidden", { status: 403 });
}

export type DeviceSignalRow = {
  id: string;
  fingerprint: string;
  last_user_id: string | null;
  last_ip: string | null;
  last_country: string | null;
  last_city: string | null;
  browser: string | null;
  os: string | null;
  device_type: string | null;
  screen: string | null;
  platform: string | null;
  languages: string | null;
  gpu_renderer: string | null;
  bot_suspected: boolean;
  hits: number;
  orders_count: number;
  abuse_score: number;
  notes: string | null;
  first_seen: string;
  last_seen: string;
};

export const listDeviceSignals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        q: z.string().trim().max(120).optional(),
        onlySuspicious: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    let q = db
      .from("device_signals")
      .select(
        "id, fingerprint, last_user_id, last_ip, last_country, last_city, browser, os, device_type, screen, platform, languages, gpu_renderer, bot_suspected, hits, orders_count, abuse_score, notes, first_seen, last_seen",
      )
      .order("last_seen", { ascending: false })
      .limit(data.limit ?? 60);
    if (data.onlySuspicious) q = q.or("bot_suspected.eq.true,abuse_score.gte.60");
    if (data.q) {
      const { safeOrTerm } = await import("./postgrest");
      const term = safeOrTerm(data.q);
      if (term) {
        q = q.or(
          `fingerprint.ilike.%${term}%,last_ip.ilike.%${term}%,last_city.ilike.%${term}%,gpu_renderer.ilike.%${term}%`,
        );
      }
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);

    const { count: total } = await db
      .from("device_signals")
      .select("id", { count: "exact", head: true });
    const { count: suspicious } = await db
      .from("device_signals")
      .select("id", { count: "exact", head: true })
      .or("bot_suspected.eq.true,abuse_score.gte.60");

    return {
      rows: (rows ?? []) as DeviceSignalRow[],
      total: Number(total ?? 0),
      suspicious: Number(suspicious ?? 0),
    };
  });

export type IdentityFlagRow = {
  id: string;
  kind: "phone" | "email" | "ip" | "fingerprint";
  value: string;
  reason: string;
  severity: "info" | "warn" | "high";
  auto: boolean;
  active: boolean;
  hits: number;
  last_hit_at: string | null;
  notes: string | null;
  created_at: string;
};

export const listIdentityFlags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        q: z.string().trim().max(120).optional(),
        kind: z.enum(["phone", "email", "ip", "fingerprint"]).optional(),
        includeInactive: z.boolean().optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    let q = db
      .from("identity_flags")
      .select(
        "id, kind, value, reason, severity, auto, active, hits, last_hit_at, notes, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (!data.includeInactive) q = q.eq("active", true);
    if (data.kind) q = q.eq("kind", data.kind);
    if (data.q) q = q.ilike("value", `%${data.q.replace(/[%,]/g, "")}%`);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return { rows: (rows ?? []) as IdentityFlagRow[] };
  });

export const upsertIdentityFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        kind: z.enum(["phone", "email", "ip", "fingerprint"]),
        value: z.string().trim().min(3).max(200),
        reason: z.string().trim().min(3).max(300),
        severity: z.enum(["info", "warn", "high"]).default("warn"),
        notes: z.string().trim().max(1000).optional(),
        active: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertSecurityWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { normalizePhone, normalizeEmail } = await import("@/lib/security/authenticity.server");
    const db = supabaseAdmin as any;

    let value = data.value.trim();
    if (data.kind === "phone") {
      const norm = normalizePhone(value);
      if (!norm) throw new Error("Enter a full phone number (at least 9 digits).");
      value = norm;
    }
    if (data.kind === "email") {
      const norm = normalizeEmail(value);
      if (!norm) throw new Error("Enter a valid email address.");
      value = norm;
    }

    const payload = {
      kind: data.kind,
      value,
      reason: data.reason,
      severity: data.severity,
      notes: data.notes ?? null,
      active: data.active,
      auto: false,
      created_by: context.userId,
    };

    if (data.id) {
      const { error } = await db.from("identity_flags").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await db
        .from("identity_flags")
        .upsert(payload, { onConflict: "kind,value" });
      if (error) throw new Error(error.message);
    }

    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: data.id ? "identity_flag.update" : "identity_flag.create",
      entity: "identity_flags",
      entity_id: data.id ?? null,
      meta: { kind: data.kind, severity: data.severity, active: data.active },
    });

    return { ok: true };
  });

export const deleteIdentityFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSecurityWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("identity_flags")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "identity_flag.delete",
      entity: "identity_flags",
      entity_id: data.id,
    });
    return { ok: true };
  });

export const saveDeviceNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), notes: z.string().trim().max(1000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertSecurityWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("device_signals")
      .update({ notes: data.notes || null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "device_signal.note",
      entity: "device_signals",
      entity_id: data.id,
    });
    return { ok: true };
  });

/** Identity strength for a customer (account id or email). */
export const customerIdentityStrength = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid().optional(),
        email: z.string().trim().max(200).optional(),
      })
      .refine((v) => v.userId || v.email, { message: "Provide a customer id or email." })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { identityStrength } = await import("@/lib/security/authenticity.server");
    return identityStrength({ userId: data.userId ?? null, email: data.email ?? null });
  });

/** Flagged-order review queue + authenticity KPIs for the Overview strip. */
export const authenticityOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({})
      .passthrough()
      .parse(d ?? {}),
  )
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();

    const [devices, suspiciousDevices, flags, autoFlags, flagged, scored] = await Promise.all([
      db.from("device_signals").select("id", { count: "exact", head: true }),
      db
        .from("device_signals")
        .select("id", { count: "exact", head: true })
        .or("bot_suspected.eq.true,abuse_score.gte.60"),
      db.from("identity_flags").select("id", { count: "exact", head: true }).eq("active", true),
      db
        .from("identity_flags")
        .select("id", { count: "exact", head: true })
        .eq("active", true)
        .eq("auto", true),
      db
        .from("orders")
        .select(
          "id, order_number, customer_name, total_bdt, status, risk_score, risk_level, risk_factors, created_at",
        )
        .gte("risk_score", 60)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(25),
      db
        .from("orders")
        .select("risk_score")
        .not("risk_computed_at", "is", null)
        .gte("created_at", since)
        .limit(1000),
    ]);

    const scores = (scored.data ?? []).map((r: any) => Number(r.risk_score ?? 0));
    const avg = scores.length
      ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length)
      : 0;

    return {
      devices: Number(devices.count ?? 0),
      suspiciousDevices: Number(suspiciousDevices.count ?? 0),
      activeFlags: Number(flags.count ?? 0),
      autoFlags: Number(autoFlags.count ?? 0),
      assessedOrders30d: scores.length,
      avgRisk30d: avg,
      flaggedOrders: (flagged.data ?? []) as {
        id: string;
        order_number: string;
        customer_name: string | null;
        total_bdt: number;
        status: string;
        risk_score: number | null;
        risk_level: string | null;
        risk_factors: { code: string; weight: number; detail: string }[] | null;
        created_at: string;
      }[],
    };
  });

/** Re-run the authenticity assessment for one order (staff-triggered). */
export const reassessOrderRisk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { assessOrderAuthenticity } = await import("@/lib/security/authenticity.server");
    return assessOrderAuthenticity(data.orderId);
  });
