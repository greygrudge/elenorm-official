/**
 * Server functions backing the Mobile Admin Experience v2.
 *
 * Presentation-layer only: every handler reuses the existing RBAC helper
 * (`has_area_access`) and the same tables the desktop admin reads. The extra
 * value here is server-side pagination + filtering + search so a phone never
 * downloads 100k rows.
 *
 * Server function module — thin wrapper, no runtime helpers at module scope.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { DEFAULT_ADMIN_MOBILE, type AdminMobileSettings } from "./settings";

const ordersInput = z.object({
  cursor: z.number().int().min(0).default(0),
  limit: z.number().int().min(5).max(100).default(25),
  q: z.string().trim().max(120).default(""),
  status: z.string().trim().max(32).default("all"),
  payment_status: z.string().trim().max(32).default("all"),
  courier: z.string().trim().max(32).default("all"),
  channel: z.string().trim().max(32).default("all"),
  city: z.string().trim().max(80).default("all"),
  date_from: z.string().trim().max(40).default(""),
  date_to: z.string().trim().max(40).default(""),
  min_amount: z.number().int().min(0).nullable().default(null),
  max_amount: z.number().int().min(0).nullable().default(null),
  sort: z.enum(["newest", "oldest", "amount_desc", "amount_asc"]).default("newest"),
});

const productsInput = z.object({
  cursor: z.number().int().min(0).default(0),
  limit: z.number().int().min(5).max(100).default(25),
  q: z.string().trim().max(120).default(""),
  category: z.string().trim().max(80).default("all"),
  status: z
    .enum(["all", "active", "hidden", "featured", "sale", "low", "out"])
    .default("all"),
  min_price: z.number().int().min(0).nullable().default(null),
  max_price: z.number().int().min(0).nullable().default(null),
  sort: z.enum(["newest", "name", "price_asc", "price_desc", "stock_asc"]).default("newest"),
});

/** Staff-scoped read of the mobile-admin configuration (admin key, not public). */
export const getAdminMobileSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminMobileSettings> => {
    const { data: ok } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!ok) throw new Error("Forbidden");
    const { data } = await context.supabase
      .from("site_settings")
      .select("value")
      .eq("key", "admin_mobile")
      .maybeSingle();
    return { ...DEFAULT_ADMIN_MOBILE, ...((data?.value as object) ?? {}) };
  });

export const adminMobileListOrders = createServerFn({ method: "GET" })
  .validator((d: unknown) => ordersInput.parse(d ?? {}))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { listMobileOrders } = await import("./admin-mobile.server");
    return listMobileOrders(context.supabase, context.userId, data);
  });

export const adminMobileListProducts = createServerFn({ method: "GET" })
  .validator((d: unknown) => productsInput.parse(d ?? {}))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { listMobileProducts } = await import("./admin-mobile.server");
    return listMobileProducts(context.supabase, context.userId, data);
  });

/** Distinct filter values (cities, couriers, categories) for the filter drawer. */
export const adminMobileFacets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { mobileFacets } = await import("./admin-mobile.server");
    return mobileFacets(context.supabase, context.userId);
  });
