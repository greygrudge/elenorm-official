type Json = string | number | boolean | null | { [k: string]: Json } | Json[];
/**
 * Phase 3 — Security Intelligence server functions.
 * Thin wrappers around staff-gated SQL RPCs (SECURITY DEFINER + is_staff check).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertStaff(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("is_staff" as any, { _user_id: ctx.userId });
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
    const { data: r, error } = await context.supabase.rpc(
      "security_compute_order_risk" as any,
      { _order_id: data.id },
    );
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
    const { data: r, error } = await context.supabase.rpc(
      "security_order_verification" as any,
      { _order_id: data.id },
    );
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
    const { data: r, error } = await context.supabase.rpc(
      "security_customer_timeline" as any,
      { _user_id: data.userId, _limit: data.limit },
    );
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
    const { data: r, error } = await context.supabase.rpc(
      "security_customer_insights" as any,
      { _user_id: data.id },
    );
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
