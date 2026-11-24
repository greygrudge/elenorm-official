/**
 * CXP Analytics — staff-only aggregates over `cms_events`.
 * Uses the authenticated Supabase client so the `cms_events staff read`
 * RLS policy applies.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const rangeSchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page_slug: z.string().max(200).optional(),
});

export type CxpKpiRow = {
  block_id: string | null;
  block_kind: string | null;
  impressions: number;
  clicks: number;
  ctr: number;
  product_clicks: number;
  add_to_cart: number;
  conversions: number;
};

export type CxpAnalyticsSummary = {
  totals: {
    impressions: number;
    clicks: number;
    ctr: number;
    product_clicks: number;
    add_to_cart: number;
    conversions: number;
    sessions: number;
  };
  by_block: CxpKpiRow[];
  by_day: Array<{ day: string; impressions: number; clicks: number }>;
  top_products: Array<{ product_id: string; clicks: number }>;
  experiments: Array<{
    experiment_key: string;
    variant_id: string | null;
    impressions: number;
    clicks: number;
    conversions: number;
  }>;
};

function defaultRange(from?: string, to?: string): { fromIso: string; toIso: string } {
  const toDate = to ? new Date(to) : new Date();
  const fromDate = from ? new Date(from) : new Date(toDate.getTime() - 14 * 86400_000);
  return { fromIso: fromDate.toISOString(), toIso: toDate.toISOString() };
}

export const getCxpAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => rangeSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<CxpAnalyticsSummary> => {
    const { fromIso, toIso } = defaultRange(data.from, data.to);
    let q = context.supabase
      .from("cms_events")
      .select(
        "event_type, block_id, block_kind, product_id, experiment_key, variant_id, session_id, created_at",
      )
      .gte("created_at", fromIso)
      .lt("created_at", toIso)
      .limit(50000);
    if (data.page_slug) q = q.eq("page_slug", data.page_slug);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);

    const totals = {
      impressions: 0,
      clicks: 0,
      ctr: 0,
      product_clicks: 0,
      add_to_cart: 0,
      conversions: 0,
      sessions: 0,
    };
    const sessions = new Set<string>();
    const byBlock = new Map<string, CxpKpiRow>();
    const byDay = new Map<string, { impressions: number; clicks: number }>();
    const productClicks = new Map<string, number>();
    const experiments = new Map<
      string,
      {
        impressions: number;
        clicks: number;
        conversions: number;
        variant_id: string | null;
        experiment_key: string;
      }
    >();

    for (const r of rows ?? []) {
      if (r.session_id) sessions.add(r.session_id);
      const day = (r.created_at as string).slice(0, 10);
      const bucket = byDay.get(day) ?? { impressions: 0, clicks: 0 };
      const key = r.block_id ?? `kind:${r.block_kind ?? "unknown"}`;
      const b = byBlock.get(key) ?? {
        block_id: r.block_id,
        block_kind: r.block_kind,
        impressions: 0,
        clicks: 0,
        ctr: 0,
        product_clicks: 0,
        add_to_cart: 0,
        conversions: 0,
      };
      switch (r.event_type) {
        case "impression":
          totals.impressions++;
          b.impressions++;
          bucket.impressions++;
          break;
        case "click":
        case "cta_click":
          totals.clicks++;
          b.clicks++;
          bucket.clicks++;
          break;
        case "product_click":
          totals.product_clicks++;
          b.product_clicks++;
          if (r.product_id)
            productClicks.set(r.product_id, (productClicks.get(r.product_id) ?? 0) + 1);
          break;
        case "add_to_cart":
          totals.add_to_cart++;
          break;
        case "conversion":
          totals.conversions++;
          b.conversions++;
          break;
      }
      if (r.experiment_key) {
        const ekey = `${r.experiment_key}::${r.variant_id ?? ""}`;
        const e = experiments.get(ekey) ?? {
          experiment_key: r.experiment_key,
          variant_id: r.variant_id,
          impressions: 0,
          clicks: 0,
          conversions: 0,
        };
        if (r.event_type === "impression") e.impressions++;
        else if (
          r.event_type === "click" ||
          r.event_type === "cta_click" ||
          r.event_type === "product_click"
        )
          e.clicks++;
        else if (r.event_type === "conversion") e.conversions++;
        experiments.set(ekey, e);
      }
      byBlock.set(key, b);
      byDay.set(day, bucket);
    }

    totals.sessions = sessions.size;
    totals.ctr = totals.impressions ? totals.clicks / totals.impressions : 0;

    const by_block: CxpKpiRow[] = Array.from(byBlock.values())
      .map((b) => ({ ...b, ctr: b.impressions ? b.clicks / b.impressions : 0 }))
      .sort((a, b) => b.impressions - a.impressions);

    const by_day = Array.from(byDay.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, v]) => ({ day, ...v }));

    const top_products = Array.from(productClicks.entries())
      .map(([product_id, clicks]) => ({ product_id, clicks }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 10);

    return {
      totals,
      by_block,
      by_day,
      top_products,
      experiments: Array.from(experiments.values()),
    };
  });
