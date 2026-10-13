/**
 * Server functions to query the ai_history log.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const listAiHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        limit: z.number().int().min(1).max(200).optional(),
        feature: z.string().optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Forbidden");
    let q = context.supabase
      .from("ai_history")
      .select(
        "id, user_id, feature, provider, model, prompt, response, tokens_input, tokens_output, cost_estimate_usd, duration_ms, status, error, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (data.feature) q = q.eq("feature", data.feature);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const aiUsageStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: staff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!staff) throw new Error("Forbidden");
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const since30d = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const [{ data: d24 }, { data: d30 }] = await Promise.all([
      context.supabase
        .from("ai_history")
        .select("tokens_input, tokens_output, cost_estimate_usd, status")
        .gte("created_at", since24h),
      context.supabase
        .from("ai_history")
        .select("tokens_input, tokens_output, cost_estimate_usd, status, provider")
        .gte("created_at", since30d),
    ]);
    const agg = (rows: any[] | null) => {
      const r = rows ?? [];
      const ok = r.filter((x) => x.status === "ok").length;
      const err = r.length - ok;
      const tin = r.reduce((s, x) => s + (x.tokens_input ?? 0), 0);
      const tout = r.reduce((s, x) => s + (x.tokens_output ?? 0), 0);
      const cost = r.reduce((s, x) => s + Number(x.cost_estimate_usd ?? 0), 0);
      return { requests: r.length, ok, err, tokens_in: tin, tokens_out: tout, cost_usd: cost };
    };
    const byProvider: Record<string, number> = {};
    for (const row of d30 ?? []) {
      byProvider[row.provider] = (byProvider[row.provider] ?? 0) + 1;
    }
    return { last24h: agg(d24), last30d: agg(d30), by_provider_30d: byProvider };
  });
