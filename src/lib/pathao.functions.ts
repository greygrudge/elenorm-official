/**
 * Server functions for Pathao integration: settings, locations, pricing,
 * dispatch, status sync, reliability lookup, and bulk dispatch.
 *
 * Thin RPC layer; business logic resides in `src/lib/pathao-ops.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const storeSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((v) => Number(v)),
  name: z.string().trim().min(1).max(120),
  is_default: z.boolean().optional().default(false),
});

const settingsSchema = z.object({
  client_id: z.string().trim().max(200).optional().default(""),
  client_secret: z.string().trim().max(400).optional().default(""),
  username: z.string().trim().max(200).optional().default(""),
  password: z.string().trim().max(200).optional().default(""),
  store_id: z.union([z.string(), z.number()]).optional(),
  stores: z.array(storeSchema).optional().default([]),
  default_store_id: z.union([z.number(), z.string()]).optional(),
  sender_name: z.string().trim().max(120).optional().default(""),
  sender_phone: z.string().trim().max(20).optional().default(""),
  sender_address: z.string().trim().max(400).optional().default(""),
  sandbox: z.boolean().optional().default(true),
  webhook_secret: z.string().trim().max(200).optional().default(""),
});

const priceSchema = z.object({
  store_id: z.number().int().optional(),
  item_type: z.number().int().default(2),
  delivery_type: z.number().int().default(48),
  item_weight: z.number().min(0.1).default(0.5),
  recipient_city: z.number().int(),
  recipient_zone: z.number().int(),
});

const createOrderSchema = z.object({
  order_id: z.string().uuid(),
  store_id: z.number().int().optional(),
  recipient_city: z.number().int(),
  recipient_zone: z.number().int(),
  recipient_area: z.number().int().optional(),
  delivery_type: z.number().int().default(48),
  item_type: z.number().int().default(2),
  item_quantity: z.number().int().min(1).default(1),
  item_weight: z.number().min(0.1).default(0.5),
  amount_to_collect: z.number().int().min(0).default(0),
  item_description: z.string().trim().max(300).default("Apparel"),
  special_instruction: z.string().trim().max(300).optional().default(""),
});

const phoneSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(6)
    .max(20)
    .regex(/^[0-9+\-\s()]+$/, "Invalid phone"),
});

const clearCacheSchema = z.object({
  mode: z.enum(["all", "expired", "phone"]).default("expired"),
  phone: z.string().trim().max(20).optional(),
});

const bulkSchema = z.object({
  order_ids: z.array(z.string().uuid()).min(1).max(50),
});

export const pathaoGetSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { pathaoGetSettingsServer } = await import("./pathao-ops.server");
    return pathaoGetSettingsServer(context.supabase, context.userId);
  });

export const pathaoSaveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => settingsSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { pathaoSaveSettingsServer } = await import("./pathao-ops.server");
    return pathaoSaveSettingsServer(context.supabase, context.userId, data);
  });

export const pathaoTestConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { pathaoTestConnectionServer } = await import("./pathao-ops.server");
    return pathaoTestConnectionServer(context.supabase, context.userId);
  });

export const pathaoListCities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { pathaoAdminLookupServer } = await import("./pathao-ops.server");
    return pathaoAdminLookupServer(context.supabase, context.userId, "/aladdin/api/v1/city-list");
  });

export const pathaoListZones = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { city_id: number }) => d)
  .handler(async ({ data, context }) => {
    const { pathaoAdminLookupServer } = await import("./pathao-ops.server");
    return pathaoAdminLookupServer(
      context.supabase,
      context.userId,
      `/aladdin/api/v1/cities/${data.city_id}/zone-list`,
    );
  });

export const pathaoListAreas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { zone_id: number }) => d)
  .handler(async ({ data, context }) => {
    const { pathaoAdminLookupServer } = await import("./pathao-ops.server");
    return pathaoAdminLookupServer(
      context.supabase,
      context.userId,
      `/aladdin/api/v1/zones/${data.zone_id}/area-list`,
    );
  });

export const pathaoPublicCities = createServerFn({ method: "GET" }).handler(async () => {
  const { pathaoPublicCitiesServer } = await import("./pathao-ops.server");
  return pathaoPublicCitiesServer();
});

export const pathaoPublicZones = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ city_id: z.number().int() }).parse(d))
  .handler(async ({ data }) => {
    const { pathaoPublicZonesServer } = await import("./pathao-ops.server");
    return pathaoPublicZonesServer(data.city_id);
  });

export const pathaoPublicAreas = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ zone_id: z.number().int() }).parse(d))
  .handler(async ({ data }) => {
    const { pathaoPublicAreasServer } = await import("./pathao-ops.server");
    return pathaoPublicAreasServer(data.zone_id);
  });

export const pathaoPublicPrice = createServerFn({ method: "POST" })
  .validator((d: unknown) => priceSchema.parse(d))
  .handler(async ({ data }) => {
    const { pathaoPublicPriceServer } = await import("./pathao-ops.server");
    return pathaoPublicPriceServer(data);
  });

export const pathaoCreateOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => createOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { pathaoCreateOrderServer } = await import("./pathao-ops.server");
    return pathaoCreateOrderServer(context.supabase, context.userId, data);
  });

export const pathaoRefreshStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { order_id: string }) => d)
  .handler(async ({ data, context }) => {
    const { pathaoRefreshStatusServer } = await import("./pathao-ops.server");
    return pathaoRefreshStatusServer(context.supabase, context.userId, data.order_id);
  });

export const pathaoCustomerReliability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => phoneSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { pathaoCustomerReliabilityServer } = await import("./pathao-ops.server");
    return pathaoCustomerReliabilityServer(context.supabase, context.userId, data.phone);
  });

export const pathaoReliabilityCacheStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { pathaoReliabilityCacheStatsServer } = await import("./pathao-ops.server");
    return pathaoReliabilityCacheStatsServer(context.supabase, context.userId);
  });

export const pathaoClearReliabilityCache = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => clearCacheSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { pathaoClearReliabilityCacheServer } = await import("./pathao-ops.server");
    return pathaoClearReliabilityCacheServer(context.supabase, context.userId, data);
  });

export const pathaoRefreshStores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { pathaoRefreshStoresServer } = await import("./pathao-ops.server");
    return pathaoRefreshStoresServer(context.supabase, context.userId);
  });

export const pathaoBulkDispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { pathaoBulkDispatchServer } = await import("./pathao-ops.server");
    return pathaoBulkDispatchServer(context.supabase, context.userId, data.order_ids);
  });
