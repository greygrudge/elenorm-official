/**
 * Server-side rule evaluator.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only automation rules engine.
// Rules live in public.automation_rules and are evaluated in-process when a
// trigger fires (e.g. product.created, stock.changed) or when the admin
// clicks "Run now" for a rule in the admin UI.
//
// A rule is:
//   {
//     trigger: 'product.created' | 'product.updated' | 'stock.changed' | 'order.placed' | 'manual'
//     conditions: [{ field, op, value }]  -- ALL must match
//     actions:    [{ type, ... }]
//   }
//
// Conditions & actions are kept intentionally small and typed here.

import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type RuleTrigger =
  | "product.created"
  | "product.updated"
  | "stock.changed"
  | "order.placed"
  | "manual";

export type RuleCondition = {
  field: string; // e.g. "name", "category", "price_bdt", "total_stock"
  op: "contains" | "not_contains" | "equals" | "not_equals" | "gt" | "gte" | "lt" | "lte" | "in";
  value: string | number | string[];
};

export type RuleAction =
  | { type: "set_category"; category: string }
  | { type: "add_tags"; tags: string[] } // stored as space-separated words in seo_description if no tags column
  | { type: "set_featured"; featured: boolean }
  | { type: "discount_percent"; percent: number } // adjusts compare_at + price
  | { type: "discount_flat"; amount_bdt: number }
  | { type: "set_price"; price_bdt: number }
  | { type: "deactivate_when_out_of_stock" }
  | { type: "notify_low_stock"; threshold: number }
  | { type: "notify_admins"; title: string; body: string };

export type RuleRow = {
  id: string;
  name: string;
  description: string;
  trigger: RuleTrigger;
  conditions: RuleCondition[];
  actions: RuleAction[];
  enabled: boolean;
  priority: number;
  run_count: number;
  last_run_at: string | null;
  last_result: any;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type Ctx = {
  productId?: string;
  orderId?: string;
  variantId?: string;
  userId: string;
};

function compare(actual: any, op: RuleCondition["op"], expected: any): boolean {
  const s = (v: any) => (v == null ? "" : String(v)).toLowerCase();
  const n = (v: any) => Number(v);
  switch (op) {
    case "contains":
      return s(actual).includes(s(expected));
    case "not_contains":
      return !s(actual).includes(s(expected));
    case "equals":
      return s(actual) === s(expected);
    case "not_equals":
      return s(actual) !== s(expected);
    case "gt":
      return n(actual) > n(expected);
    case "gte":
      return n(actual) >= n(expected);
    case "lt":
      return n(actual) < n(expected);
    case "lte":
      return n(actual) <= n(expected);
    case "in":
      return Array.isArray(expected) && expected.map(s).includes(s(actual));
    default:
      return false;
  }
}

async function loadProductFacts(productId: string): Promise<Record<string, any> | null> {
  const { data: p } = await supabaseAdmin
    .from("products")
    .select(
      "id, name, slug, category, price_bdt, compare_at_price_bdt, active, featured, description, seo_title, seo_description, product_variants(stock)",
    )
    .eq("id", productId)
    .maybeSingle();
  if (!p) return null;
  const totalStock = (p.product_variants ?? []).reduce(
    (s: number, v: any) => s + (Number(v.stock) || 0),
    0,
  );
  return {
    ...p,
    total_stock: totalStock,
  };
}

async function applyAction(
  action: RuleAction,
  facts: Record<string, any>,
  ctx: Ctx,
): Promise<string> {
  const productId = facts?.id as string | undefined;
  switch (action.type) {
    case "set_category":
      if (!productId) return "skip: no product";
      await supabaseAdmin
        .from("products")
        .update({ category: action.category })
        .eq("id", productId);
      return `set_category=${action.category}`;
    case "add_tags": {
      if (!productId) return "skip: no product";
      const existing = String(facts.seo_description ?? "");
      const merged = Array.from(
        new Set([
          ...existing.split(/\s+/).filter(Boolean),
          ...action.tags.map((t) => t.trim().replace(/^#/, "")).filter(Boolean),
        ]),
      )
        .join(" ")
        .slice(0, 155);
      await supabaseAdmin.from("products").update({ seo_description: merged }).eq("id", productId);
      return `add_tags=${action.tags.join(",")}`;
    }
    case "set_featured":
      if (!productId) return "skip: no product";
      await supabaseAdmin
        .from("products")
        .update({ featured: !!action.featured })
        .eq("id", productId);
      return `set_featured=${action.featured}`;
    case "discount_percent": {
      if (!productId) return "skip: no product";
      const pct = Math.max(0, Math.min(90, Number(action.percent)));
      const cur = Number(facts.price_bdt) || 0;
      const compareAt = Number(facts.compare_at_price_bdt) || cur;
      const base = compareAt > cur ? compareAt : cur;
      const newPrice = Math.round(base * (1 - pct / 100));
      await supabaseAdmin
        .from("products")
        .update({ compare_at_price_bdt: base, price_bdt: newPrice })
        .eq("id", productId);
      return `discount_percent=${pct}% → ${newPrice}`;
    }
    case "discount_flat": {
      if (!productId) return "skip: no product";
      const flat = Math.max(0, Number(action.amount_bdt));
      const cur = Number(facts.price_bdt) || 0;
      const compareAt = Number(facts.compare_at_price_bdt) || cur;
      const base = compareAt > cur ? compareAt : cur;
      const newPrice = Math.max(0, base - flat);
      await supabaseAdmin
        .from("products")
        .update({ compare_at_price_bdt: base, price_bdt: newPrice })
        .eq("id", productId);
      return `discount_flat=-${flat} → ${newPrice}`;
    }
    case "set_price":
      if (!productId) return "skip: no product";
      await supabaseAdmin
        .from("products")
        .update({ price_bdt: Math.max(0, Number(action.price_bdt)) })
        .eq("id", productId);
      return `set_price=${action.price_bdt}`;
    case "deactivate_when_out_of_stock":
      if (!productId) return "skip: no product";
      if ((facts.total_stock ?? 0) <= 0) {
        await supabaseAdmin.from("products").update({ active: false }).eq("id", productId);
        return "deactivated";
      }
      return "skip: has stock";
    case "notify_low_stock": {
      const threshold = Math.max(1, Number(action.threshold));
      if ((facts.total_stock ?? Infinity) <= threshold) {
        try {
          const { sendPushToAllAdmins } = await import("./push.server");
          await sendPushToAllAdmins({
            title: "Low stock",
            body: `${facts.name} — ${facts.total_stock} in stock`,
            url: `/admin/products/${productId}`,
          });
          return `notified (${facts.total_stock} ≤ ${threshold})`;
        } catch (e: any) {
          return `notify_failed: ${e?.message ?? "unknown"}`;
        }
      }
      return "skip: above threshold";
    }
    case "notify_admins":
      try {
        const { sendPushToAllAdmins } = await import("./push.server");
        await sendPushToAllAdmins({
          title: action.title || "Automation",
          body: action.body || "",
          url: productId ? `/admin/products/${productId}` : "/admin",
        });
        return "notified";
      } catch (e: any) {
        return `notify_failed: ${e?.message ?? "unknown"}`;
      }
    default:
      return "skip: unknown action";
  }
}

export async function runRulesForTrigger(
  trigger: RuleTrigger,
  ctx: Ctx,
): Promise<{ matched: number; ran: number; results: any[] }> {
  const { data: rules } = await supabaseAdmin
    .from("automation_rules")
    .select("*")
    .eq("trigger", trigger)
    .eq("enabled", true)
    .order("priority", { ascending: true });

  if (!rules || rules.length === 0) return { matched: 0, ran: 0, results: [] };

  let facts: Record<string, any> | null = null;
  if (ctx.productId) facts = await loadProductFacts(ctx.productId);

  const results: any[] = [];
  let matched = 0;
  let ran = 0;

  for (const row of rules) {
    const r = row as any as RuleRow;
    const conds = Array.isArray(r.conditions) ? r.conditions : [];
    const allMatch = conds.every((c) => {
      const actual = facts?.[c.field];
      return compare(actual, c.op, c.value);
    });
    if (!allMatch) {
      results.push({ rule: r.name, matched: false });
      continue;
    }
    matched++;
    const actionResults: string[] = [];
    for (const a of r.actions || []) {
      try {
        const msg = await applyAction(a, facts ?? {}, ctx);
        actionResults.push(`${a.type}: ${msg}`);
      } catch (e: any) {
        actionResults.push(`${a.type}: error ${e?.message ?? "unknown"}`);
      }
    }
    ran++;
    results.push({ rule: r.name, matched: true, actions: actionResults });
    // Refresh facts because actions may have mutated the row
    if (ctx.productId) facts = await loadProductFacts(ctx.productId);

    // Bookkeeping
    await supabaseAdmin
      .from("automation_rules")
      .update({
        run_count: (r.run_count || 0) + 1,
        last_run_at: new Date().toISOString(),
        last_result: { at: new Date().toISOString(), context: ctx, actions: actionResults },
      })
      .eq("id", r.id);
  }

  return { matched, ran, results };
}

export async function applyRuleActions(
  actions: RuleAction[],
  facts: Record<string, any>,
  ctx: Ctx,
): Promise<string[]> {
  const out: string[] = [];
  for (const a of actions) {
    try {
      out.push(`${a.type}: ${await applyAction(a, facts, ctx)}`);
    } catch (e: any) {
      out.push(`${a.type}: error ${e?.message ?? "unknown"}`);
    }
  }
  return out;
}
