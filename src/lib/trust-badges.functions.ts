/**
 * Server functions for the trust badges shown at checkout.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export type TrustBadgeLocation = "homepage" | "product" | "cart" | "checkout" | "footer";

export type TrustBadge = {
  id: string;
  title: string;
  description: string;
  icon_name: string;
  link_url: string | null;
  locations: string[];
  display_order: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

// ---------- Public read ----------

let cachedTrustBadges: { data: TrustBadge[]; expiresAt: number } | null = null;
const TRUST_BADGES_CACHE_TTL = 60_000; // 60s in-memory server cache

export function invalidateTrustBadgesCache() {
  cachedTrustBadges = null;
}

export const listTrustBadges = createServerFn({ method: "GET" })
  .validator((data: { location?: TrustBadgeLocation } = {}) => data)
  .handler(async ({ data }): Promise<TrustBadge[]> => {
    const now = Date.now();
    let all: TrustBadge[];
    if (cachedTrustBadges && cachedTrustBadges.expiresAt > now) {
      all = cachedTrustBadges.data;
    } else {
      const sb = publicClient();
      const { data: rows, error } = await sb
        .from("trust_badges")
        .select("*")
        .eq("enabled", true)
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw new Error(error.message);
      all = (rows ?? []) as TrustBadge[];
      cachedTrustBadges = { data: all, expiresAt: now + TRUST_BADGES_CACHE_TTL };
    }
    if (!data.location) return all;
    return all.filter((b) => b.locations.includes(data.location as string));
  });

// ---------- Admin ----------

async function assertSettingsWrite(context: any) {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "settings",
    _mode: "write",
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

async function assertSettingsRead(context: any) {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "settings",
    _mode: "read",
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export const adminListTrustBadges = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TrustBadge[]> => {
    await assertSettingsRead(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("trust_badges")
      .select("*")
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as TrustBadge[];
  });

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).default(""),
  icon_name: z.string().trim().min(1).max(64),
  link_url: z.string().trim().max(400).nullish(),
  locations: z.array(z.enum(["homepage", "product", "cart", "checkout", "footer"])).min(1),
  display_order: z.number().int().min(0).max(9999).default(0),
  enabled: z.boolean().default(true),
});

export const adminUpsertTrustBadge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => upsertSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertSettingsWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = {
      title: data.title,
      description: data.description,
      icon_name: data.icon_name,
      link_url: data.link_url || null,
      locations: data.locations,
      display_order: data.display_order,
      enabled: data.enabled,
    };
    if (data.id) {
      const { error } = await supabaseAdmin.from("trust_badges").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      invalidateTrustBadgesCache();
      return { ok: true, id: data.id };
    }
    const { data: inserted, error } = await supabaseAdmin
      .from("trust_badges")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    invalidateTrustBadgesCache();
    return { ok: true, id: inserted.id };
  });

export const adminDeleteTrustBadge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSettingsWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("trust_badges").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateTrustBadgesCache();
    return { ok: true };
  });

export const adminReorderTrustBadges = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSettingsWrite(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Update display_order to match array index
    for (let i = 0; i < data.ids.length; i++) {
      const { error } = await supabaseAdmin
        .from("trust_badges")
        .update({ display_order: i })
        .eq("id", data.ids[i]);
      if (error) throw new Error(error.message);
    }
    invalidateTrustBadgesCache();
    return { ok: true };
  });
