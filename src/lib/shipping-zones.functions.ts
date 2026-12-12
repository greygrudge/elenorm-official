/**
 * Server functions for reading active `public.shipping_zones`.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { PublicShippingZone } from "./policies";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

let cachedZones: { data: PublicShippingZone[]; expiresAt: number } | null = null;

export function bustShippingZonesCache() {
  cachedZones = null;
}

export const getPublicShippingZones = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicShippingZone[]> => {
    const now = Date.now();
    if (cachedZones && cachedZones.expiresAt > now) {
      return cachedZones.data;
    }

    const sb = publicClient();
    const { data, error } = await sb
      .from("shipping_zones")
      .select("id, name, districts, fee_bdt, free_threshold_bdt, sort_order")
      .eq("enabled", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) throw new Error(error.message);

    const seen = new Set<string>();
    const deduped: PublicShippingZone[] = [];
    for (const row of data ?? []) {
      const key = (row.name ?? "").trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push({
        id: row.id,
        name: row.name,
        districts: Array.isArray(row.districts) ? row.districts : [],
        fee_bdt: Number(row.fee_bdt ?? 0),
        free_threshold_bdt: row.free_threshold_bdt == null ? null : Number(row.free_threshold_bdt),
        sort_order: Number(row.sort_order ?? 0),
      });
    }

    cachedZones = { data: deduped, expiresAt: now + 60_000 };
    return deduped;
  },
);
