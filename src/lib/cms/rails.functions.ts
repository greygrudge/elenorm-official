/**
 * Public server functions for CXP product rails and experience settings.
 *
 * Rails resolve product lists from a range of dynamic data sources
 * (manual, newest, bestsellers, on-sale, featured, category, tag).
 * Personalized sources (recently_viewed, recommended) are resolved on
 * the client using local state; this endpoint hydrates IDs when the
 * client passes them.
 *
 * Server function module — safe to import from routes and components.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import {
  PRODUCT_LIST_SELECT,
  hydrateProductRow,
  fetchRatingsMap,
  type ProductListItem,
} from "@/lib/products.functions";

function pub() {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
  return createClient<Database>(process.env.SUPABASE_URL!, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

const railInput = z.object({
  source_kind: z
    .enum([
      "manual",
      "newest",
      "bestsellers",
      "on_sale",
      "featured",
      "category",
      "tag",
      "recently_viewed",
      "recommended",
    ])
    .default("newest"),
  product_ids: z.array(z.string().uuid()).optional().default([]),
  category: z.string().optional().default(""),
  tag: z.string().optional().default(""),
  limit: z.number().int().min(1).max(60).default(20),
  pin_ids: z.array(z.string().uuid()).optional().default([]),
  exclude_ids: z.array(z.string().uuid()).optional().default([]),
  exclude_out_of_stock: z.boolean().optional().default(false),
  only_on_sale: z.boolean().optional().default(false),
});

export type RailInput = z.infer<typeof railInput>;
export type RailResult = { products: ProductListItem[]; total: number };

export const getRailProducts = createServerFn({ method: "GET" })
  .validator((d: unknown) => railInput.parse(d ?? {}))
  .handler(async ({ data }): Promise<RailResult> => {
    const supabase = pub();
    const excludeSet = new Set<string>(data.exclude_ids);

    // sel is opaque string to keep supabase-js from parsing the select
    // shape into every branch below (performance).
    const sel = (s: string) => s;

    let ids: string[] = [];

    const nowIso = new Date().toISOString();

    switch (data.source_kind) {
      case "manual":
      case "recently_viewed":
      case "recommended": {
        ids = (data.product_ids ?? []).filter((id) => !excludeSet.has(id)).slice(0, data.limit);
        break;
      }
      case "newest": {
        const q = supabase
          .from("products")
          .select(sel("id"))
          .eq("active", true)
          .order("created_at", { ascending: false })
          .limit(data.limit * 2);
        const { data: rows } = await q;
        ids = ((rows as { id: string }[] | null) ?? [])
          .map((r) => r.id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
      case "featured": {
        const q = supabase
          .from("products")
          .select(sel("id"))
          .eq("active", true)
          .eq("featured", true)
          .order("created_at", { ascending: false })
          .limit(data.limit * 2);
        const { data: rows } = await q;
        ids = ((rows as { id: string }[] | null) ?? [])
          .map((r) => r.id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
      case "on_sale": {
        const q = supabase
          .from("products")
          .select(sel("id, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at"))
          .eq("active", true)
          .not("compare_at_price_bdt", "is", null)
          .order("created_at", { ascending: false })
          .limit(data.limit * 3);
        const { data: rows } = await q;
        type Row = {
          id: string;
          price_bdt: number | null;
          compare_at_price_bdt: number | null;
          sale_starts_at: string | null;
          sale_ends_at: string | null;
        };
        ids = ((rows as Row[] | null) ?? [])
          .filter((r) => {
            if (!r.compare_at_price_bdt || !r.price_bdt) return false;
            if (r.compare_at_price_bdt <= r.price_bdt) return false;
            if (r.sale_starts_at && r.sale_starts_at > nowIso) return false;
            if (r.sale_ends_at && r.sale_ends_at < nowIso) return false;
            return true;
          })
          .map((r) => r.id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
      case "category": {
        if (!data.category) break;
        const q = supabase
          .from("products")
          .select(sel("id"))
          .eq("active", true)
          .eq("category", data.category)
          .order("created_at", { ascending: false })
          .limit(data.limit * 2);
        const { data: rows } = await q;
        ids = ((rows as { id: string }[] | null) ?? [])
          .map((r) => r.id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
      case "tag": {
        if (!data.tag) break;
        const q = supabase
          .from("products")
          .select(sel("id, tags"))
          .eq("active", true)
          .contains("tags", [data.tag])
          .order("created_at", { ascending: false })
          .limit(data.limit * 2);
        const { data: rows } = await q;
        ids = ((rows as { id: string }[] | null) ?? [])
          .map((r) => r.id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
      case "bestsellers": {
        // Aggregate top order_items by product_id from last 60 days.
        const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
        const { data: rows } = await supabase
          .from("order_items")
          .select(sel("product_id, quantity, orders!inner(created_at, status)"))
          .gte("orders.created_at", since)
          .in("orders.status", ["confirmed", "shipped", "delivered"])
          .limit(1000);
        const counts = new Map<string, number>();
        for (const r of (rows as { product_id: string; quantity: number }[] | null) ?? []) {
          counts.set(r.product_id, (counts.get(r.product_id) ?? 0) + (r.quantity ?? 0));
        }
        ids = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([id]) => id)
          .filter((id) => !excludeSet.has(id))
          .slice(0, data.limit);
        break;
      }
    }

    // Prepend pinned IDs, dedupe, cap.
    const finalIds: string[] = [];
    const seen = new Set<string>();
    for (const id of [...data.pin_ids, ...ids]) {
      if (excludeSet.has(id)) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      finalIds.push(id);
      if (finalIds.length >= data.limit) break;
    }

    if (finalIds.length === 0) return { products: [], total: 0 };

    // Hydrate the full product cards.
    const { data: hydrated, error } = await supabase
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .in("id", finalIds)
      .eq("active", true);
    if (error) throw new Error(error.message);

    const ratings = await fetchRatingsMap(supabase, finalIds);

    const byId = new Map<string, ProductListItem>();
    for (const row of (hydrated as unknown[] | null) ?? []) {
      const item = hydrateProductRow(row, ratings);
      if (!item) continue;
      if (data.exclude_out_of_stock && item.sizes_in_stock.length === 0) continue;
      if (data.only_on_sale && !item.sale_active) continue;
      byId.set(item.id, item);
    }

    // Preserve requested order.
    const products = finalIds.map((id) => byId.get(id)).filter((p): p is ProductListItem => !!p);
    return { products, total: products.length };
  });

// ---- Global experience settings ---------------------------------

export type ExperienceSettings = {
  container_max_width: number;
  section_spacing: string;
  typography_scale: string;
  animation_intensity: string;
  transition_speed_ms: number;
  scroll_behaviour: string;
  default_card_variant: string;
  default_image_aspect: string;
  skeleton_style: string;
  performance_mode: string;
  reduced_motion_respect: boolean;
};

export const getExperienceSettings = createServerFn({ method: "GET" }).handler(
  async (): Promise<ExperienceSettings> => {
    const supabase = pub();
    const { data } = await supabase
      .from("cms_experience_settings")
      .select("*")
      .eq("id", true)
      .maybeSingle();
    const row = (data as Partial<ExperienceSettings> | null) ?? null;
    return {
      container_max_width: row?.container_max_width ?? 1280,
      section_spacing: row?.section_spacing ?? "md",
      typography_scale: row?.typography_scale ?? "md",
      animation_intensity: row?.animation_intensity ?? "soft",
      transition_speed_ms: row?.transition_speed_ms ?? 200,
      scroll_behaviour: row?.scroll_behaviour ?? "smooth",
      default_card_variant: row?.default_card_variant ?? "standard",
      default_image_aspect: row?.default_image_aspect ?? "4/5",
      skeleton_style: row?.skeleton_style ?? "shimmer",
      performance_mode: row?.performance_mode ?? "balanced",
      reduced_motion_respect: row?.reduced_motion_respect ?? true,
    };
  },
);
