/**
 * Server functions for the automation rules engine.
 *
 * Server function module.
 */
// Automation Rules — admin-facing server functions.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function requireProductWrite(supabase: any, userId: string) {
  const { data } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "products",
    _mode: "write",
  });
  if (!data) throw new Error("Forbidden");
}
async function requireProductRead(supabase: any, userId: string) {
  const { data } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "products",
    _mode: "read",
  });
  if (!data) throw new Error("Forbidden");
}

export type AdminRule = {
  id: string;
  name: string;
  description: string;
  trigger: string;
  conditions: any[];
  actions: any[];
  enabled: boolean;
  priority: number;
  run_count: number;
  last_run_at: string | null;
  last_result: any;
  created_at: string;
  updated_at: string;
};

export const listRules = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireProductRead(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("automation_rules")
      .select("*")
      .order("priority", { ascending: true })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as AdminRule[];
  });

const conditionSchema = z.object({
  field: z.string().min(1).max(60),
  op: z.enum(["contains", "not_contains", "equals", "not_equals", "gt", "gte", "lt", "lte", "in"]),
  value: z.any(),
});

const actionSchema = z
  .object({
    type: z.enum([
      "set_category",
      "add_tags",
      "set_featured",
      "discount_percent",
      "discount_flat",
      "set_price",
      "deactivate_when_out_of_stock",
      "notify_low_stock",
      "notify_admins",
    ]),
  })
  .passthrough();

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(""),
  trigger: z.enum([
    "product.created",
    "product.updated",
    "stock.changed",
    "order.placed",
    "manual",
  ]),
  conditions: z.array(conditionSchema).max(20).default([]),
  actions: z.array(actionSchema).min(1).max(10),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(10000).default(100),
});

export const upsertRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: any = {
      name: data.name,
      description: data.description,
      trigger: data.trigger,
      conditions: data.conditions,
      actions: data.actions,
      enabled: data.enabled,
      priority: data.priority,
    };
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("automation_rules")
        .update(patch)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    patch.created_by = context.userId;
    const { data: row, error } = await supabaseAdmin
      .from("automation_rules")
      .insert(patch)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "rule_created",
        entity: "automation_rule",
        entity_id: row.id,
        meta: { name: data.name, trigger: data.trigger },
      });
    } catch {
      /* best-effort */
    }
    return { id: row.id };
  });

export const toggleRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid(), enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("automation_rules")
      .update({ enabled: data.enabled })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("automation_rules").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Run a single rule NOW against every active product (or every order in the
// last 30 days for order triggers). Useful for one-shot bulk actions and for
// testing rules the merchant just wrote.
export const runRuleNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ id: z.string().uuid(), dryRun: z.boolean().default(false) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rule } = await supabaseAdmin
      .from("automation_rules")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (!rule) throw new Error("Rule not found");

    const trigger = (rule as any).trigger as string;
    // For product-scoped triggers, iterate every product.
    const results: any[] = [];
    let matched = 0;
    let ran = 0;

    if (trigger === "order.placed") {
      results.push({ note: "order.placed rules only run automatically when an order is placed." });
    } else {
      const { data: products } = await supabaseAdmin.from("products").select("id, name");
      const { runRulesForTrigger } = await import("./rules.server");
      for (const p of products ?? []) {
        if (data.dryRun) {
          // Load facts, check conditions only.
          const { data: full } = await supabaseAdmin
            .from("products")
            .select(
              "id, name, category, price_bdt, compare_at_price_bdt, active, featured, product_variants(stock)",
            )
            .eq("id", p.id)
            .maybeSingle();
          if (!full) continue;
          const facts: any = {
            ...full,
            total_stock: (full.product_variants ?? []).reduce(
              (s: number, v: any) => s + (Number(v.stock) || 0),
              0,
            ),
          };
          const conds = (rule as any).conditions ?? [];
          const ok = conds.every((c: any) => {
            const actual = facts?.[c.field];
            const cmp = (v: any) => (v == null ? "" : String(v)).toLowerCase();
            const n = (v: any) => Number(v);
            switch (c.op) {
              case "contains":
                return cmp(actual).includes(cmp(c.value));
              case "not_contains":
                return !cmp(actual).includes(cmp(c.value));
              case "equals":
                return cmp(actual) === cmp(c.value);
              case "not_equals":
                return cmp(actual) !== cmp(c.value);
              case "gt":
                return n(actual) > n(c.value);
              case "gte":
                return n(actual) >= n(c.value);
              case "lt":
                return n(actual) < n(c.value);
              case "lte":
                return n(actual) <= n(c.value);
              case "in":
                return Array.isArray(c.value) && c.value.map(cmp).includes(cmp(actual));
              default:
                return false;
            }
          });
          if (ok) {
            matched++;
            results.push({ product: p.name, matched: true });
          }
        } else {
          // Temporarily narrow to a single rule by copying it into a phantom trigger.
          const r = await runSingleRuleOnProduct(rule as any, p.id, context.userId);
          if (r.matched) matched++;
          if (r.actions?.length) ran++;
          results.push({ product: p.name, ...r });
        }
      }
    }

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: data.dryRun ? "rule_test" : "rule_run_now",
        entity: "automation_rule",
        entity_id: data.id,
        meta: { matched, ran },
      });
    } catch {
      /* best-effort */
    }

    return { matched, ran, results: results.slice(0, 200), truncated: results.length > 200 };
  });

async function runSingleRuleOnProduct(
  rule: any,
  productId: string,
  userId: string,
): Promise<{ matched: boolean; actions?: string[] }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: full } = await supabaseAdmin
    .from("products")
    .select(
      "id, name, category, price_bdt, compare_at_price_bdt, active, featured, seo_description, product_variants(stock)",
    )
    .eq("id", productId)
    .maybeSingle();
  if (!full) return { matched: false };
  const facts: any = {
    ...full,
    total_stock: (full.product_variants ?? []).reduce(
      (s: number, v: any) => s + (Number(v.stock) || 0),
      0,
    ),
  };
  const conds = rule.conditions ?? [];
  const cmp = (v: any) => (v == null ? "" : String(v)).toLowerCase();
  const n = (v: any) => Number(v);
  const ok = conds.every((c: any) => {
    const actual = facts?.[c.field];
    switch (c.op) {
      case "contains":
        return cmp(actual).includes(cmp(c.value));
      case "not_contains":
        return !cmp(actual).includes(cmp(c.value));
      case "equals":
        return cmp(actual) === cmp(c.value);
      case "not_equals":
        return cmp(actual) !== cmp(c.value);
      case "gt":
        return n(actual) > n(c.value);
      case "gte":
        return n(actual) >= n(c.value);
      case "lt":
        return n(actual) < n(c.value);
      case "lte":
        return n(actual) <= n(c.value);
      case "in":
        return Array.isArray(c.value) && c.value.map(cmp).includes(cmp(actual));
      default:
        return false;
    }
  });
  if (!ok) return { matched: false };
  const { applyRuleActions } = await import("./rules.server");
  const actions = await applyRuleActions(rule.actions ?? [], facts, { productId, userId });
  return { matched: true, actions };
}
