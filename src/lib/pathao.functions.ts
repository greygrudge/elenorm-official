/**
 * Server functions for Pathao integration: get cities/zones/areas, create order, refresh token.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "pathao",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// -------------- Admin settings --------------

export const pathaoGetSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [settings, token] = await Promise.all([
      supabaseAdmin.from("site_settings").select("value").eq("key", "pathao").maybeSingle(),
      supabaseAdmin.from("site_settings").select("value").eq("key", "pathao_token").maybeSingle(),
    ]);
    const s = (settings.data?.value as any) ?? {};
    const t = token.data?.value as any;
    return {
      settings: s,
      token_status: t
        ? { has_token: true, expires_at: t.expires_at }
        : { has_token: false, expires_at: null },
    };
  });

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

export const pathaoSaveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => settingsSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Enforce a single default store if `stores` provided
    let normalizedStores = data.stores ?? [];
    if (normalizedStores.length) {
      const defaultId =
        data.default_store_id != null
          ? Number(data.default_store_id)
          : (normalizedStores.find((s) => s.is_default)?.id ?? normalizedStores[0].id);
      normalizedStores = normalizedStores.map((s) => ({ ...s, is_default: s.id === defaultId }));
      (data as any).default_store_id = defaultId;
      (data as any).stores = normalizedStores;
    }

    await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "pathao", value: data as any }, { onConflict: "key" });
    await supabaseAdmin.from("site_settings").delete().eq("key", "pathao_token");
    return { ok: true };
  });

export const pathaoTestConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { pathaoFetch } = await import("./pathao.server");
    try {
      const stores: any = await pathaoFetch("/aladdin/api/v1/stores");
      return { ok: true, stores: stores?.data?.data ?? [] };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });

// -------------- Admin cascading lookups (kept for backward compat) --------------

export const pathaoListCities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { pathaoFetch } = await import("./pathao.server");
    const r: any = await pathaoFetch("/aladdin/api/v1/city-list");
    return r?.data?.data ?? [];
  });

export const pathaoListZones = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { city_id: number }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { pathaoFetch } = await import("./pathao.server");
    const r: any = await pathaoFetch(`/aladdin/api/v1/cities/${data.city_id}/zone-list`);
    return r?.data?.data ?? [];
  });

export const pathaoListAreas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { zone_id: number }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { pathaoFetch } = await import("./pathao.server");
    const r: any = await pathaoFetch(`/aladdin/api/v1/zones/${data.zone_id}/area-list`);
    return r?.data?.data ?? [];
  });

// -------------- Public (checkout) lookups — rate-limited, no admin gate --------------

async function publicRateLimit(bucket: string) {
  const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
  const { getRequest } = await import("@tanstack/react-start/server");
  const ip = clientIpFromRequest(getRequest());
  const ok = await checkRateLimit(`pathao_public:${bucket}:${ip}`, 60, 60);
  if (!ok) throw new Error("Too many requests. Please try again in a moment.");
}

type LocationCacheEntry<T> = { data: T; expiresAt: number };
const locationCache = new Map<string, LocationCacheEntry<any>>();
const LOCATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const FALLBACK_CITIES = [
  { city_id: 1, city_name: "Dhaka" },
  { city_id: 2, city_name: "Chittagong" },
  { city_id: 3, city_name: "Sylhet" },
  { city_id: 4, city_name: "Khulna" },
  { city_id: 5, city_name: "Rajshahi" },
  { city_id: 6, city_name: "Barisal" },
  { city_id: 7, city_name: "Rangpur" },
  { city_id: 8, city_name: "Mymensingh" },
  { city_id: 9, city_name: "Gazipur" },
  { city_id: 10, city_name: "Narayanganj" },
];

export const pathaoPublicCities = createServerFn({ method: "GET" }).handler(async () => {
  const cached = locationCache.get("cities");
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.data;

  await publicRateLimit("cities");
  try {
    const { pathaoFetch } = await import("./pathao.server");
    const r: any = await pathaoFetch("/aladdin/api/v1/city-list");
    const list = (r?.data?.data ?? []).map((c: any) => ({
      city_id: c.city_id,
      city_name: c.city_name,
    }));
    if (list.length > 0) {
      locationCache.set("cities", { data: list, expiresAt: now + LOCATION_TTL_MS });
      return list;
    }
  } catch (err) {
    console.warn("[pathao] cities fetch failed, using fallback:", (err as Error).message);
  }
  return cached?.data ?? FALLBACK_CITIES;
});

export const pathaoPublicZones = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ city_id: z.number().int() }).parse(d))
  .handler(async ({ data }) => {
    const key = `zones:${data.city_id}`;
    const cached = locationCache.get(key);
    const now = Date.now();
    if (cached && cached.expiresAt > now) return cached.data;

    await publicRateLimit("zones");
    try {
      const { pathaoFetch } = await import("./pathao.server");
      const r: any = await pathaoFetch(`/aladdin/api/v1/cities/${data.city_id}/zone-list`);
      const list = (r?.data?.data ?? []).map((z: any) => ({
        zone_id: z.zone_id,
        zone_name: z.zone_name,
      }));
      if (list.length > 0) {
        locationCache.set(key, { data: list, expiresAt: now + LOCATION_TTL_MS });
        return list;
      }
    } catch (err) {
      console.warn(`[pathao] zones fetch failed for city ${data.city_id}:`, (err as Error).message);
    }
    return cached?.data ?? [];
  });

export const pathaoPublicAreas = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ zone_id: z.number().int() }).parse(d))
  .handler(async ({ data }) => {
    const key = `areas:${data.zone_id}`;
    const cached = locationCache.get(key);
    const now = Date.now();
    if (cached && cached.expiresAt > now) return cached.data;

    await publicRateLimit("areas");
    try {
      const { pathaoFetch } = await import("./pathao.server");
      const r: any = await pathaoFetch(`/aladdin/api/v1/zones/${data.zone_id}/area-list`);
      const list = (r?.data?.data ?? []).map((a: any) => ({
        area_id: a.area_id,
        area_name: a.area_name,
      }));
      if (list.length > 0) {
        locationCache.set(key, { data: list, expiresAt: now + LOCATION_TTL_MS });
        return list;
      }
    } catch (err) {
      console.warn(`[pathao] areas fetch failed for zone ${data.zone_id}:`, (err as Error).message);
    }
    return cached?.data ?? [];
  });

// -------------- Live shipping price (public) --------------

const priceSchema = z.object({
  store_id: z.number().int().optional(),
  item_type: z.number().int().default(2),
  delivery_type: z.number().int().default(48),
  item_weight: z.number().min(0.1).default(0.5),
  recipient_city: z.number().int(),
  recipient_zone: z.number().int(),
});

export const pathaoPublicPrice = createServerFn({ method: "POST" })
  .validator((d: unknown) => priceSchema.parse(d))
  .handler(async ({ data }) => {
    await publicRateLimit("price");
    const { pathaoFetch } = await import("./pathao.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let store_id = data.store_id;
    if (!store_id) {
      const { data: cfg } = await supabaseAdmin
        .from("site_settings")
        .select("value")
        .eq("key", "pathao")
        .maybeSingle();
      const s: any = cfg?.value ?? {};
      store_id = Number(s.default_store_id ?? s.store_id ?? 0);
    }
    if (!store_id) return { price: null, message: "No store configured" };

    try {
      const r: any = await pathaoFetch("/aladdin/api/v1/merchant/price-plan", {
        method: "POST",
        body: JSON.stringify({
          store_id,
          item_type: data.item_type,
          delivery_type: data.delivery_type,
          item_weight: data.item_weight,
          recipient_city: data.recipient_city,
          recipient_zone: data.recipient_zone,
        }),
      });
      const d = r?.data ?? {};
      return {
        price: d.final_price ?? d.price ?? null,
        base: d.price ?? null,
        cod_fee: d.cod_fee ?? 0,
        promo_discount: d.promo_discount ?? 0,
        additional_charge: d.additional_charge ?? 0,
      };
    } catch (e) {
      return { price: null, message: (e as Error).message };
    }
  });

// -------------- Create dispatch --------------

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

export const pathaoCreateOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => createOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pathaoFetch } = await import("./pathao.server");

    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, customer_name, phone, address, total_bdt, pathao_consignment_id")
      .eq("id", data.order_id)
      .maybeSingle();
    if (!order) throw new Error("Order not found");
    if (order.pathao_consignment_id) throw new Error("This order was already sent to Pathao.");

    const { data: settingsRow } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const s: any = settingsRow?.value ?? {};

    // Resolve store: explicit → default_store_id → first store → legacy store_id
    let storeId = data.store_id;
    if (!storeId) storeId = Number(s.default_store_id ?? 0);
    if (!storeId && Array.isArray(s.stores) && s.stores.length)
      storeId = Number(s.stores[0]?.id ?? 0);
    if (!storeId) storeId = Number(s.store_id ?? 0);
    if (!storeId) throw new Error("No Pathao store is configured. Add one under Admin → Pathao.");

    const body = {
      store_id: storeId,
      merchant_order_id: order.order_number,
      recipient_name: order.customer_name,
      recipient_phone: order.phone,
      recipient_address: order.address,
      recipient_city: data.recipient_city,
      recipient_zone: data.recipient_zone,
      recipient_area: data.recipient_area,
      delivery_type: data.delivery_type,
      item_type: data.item_type,
      item_quantity: data.item_quantity,
      item_weight: data.item_weight,
      amount_to_collect: data.amount_to_collect || order.total_bdt,
      item_description: data.item_description,
      special_instruction: data.special_instruction || undefined,
    };

    const r: any = await pathaoFetch("/aladdin/api/v1/orders", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const consignmentId = r?.data?.consignment_id ?? r?.consignment_id;
    if (!consignmentId) throw new Error("Pathao did not return a consignment id.");

    const trackingUrl = `https://merchant.pathao.com/tracking?consignment_id=${consignmentId}`;
    await supabaseAdmin
      .from("orders")
      .update({
        pathao_consignment_id: consignmentId,
        pathao_status: r?.data?.order_status ?? "pending",
        pathao_tracking_url: trackingUrl,
        pathao_merchant_order_id: order.order_number,
        pathao_last_synced_at: new Date().toISOString(),
        pathao_store_id: storeId,
      })
      .eq("id", data.order_id);

    return {
      ok: true,
      consignment_id: consignmentId,
      tracking_url: trackingUrl,
      store_id: storeId,
    };
  });

export const pathaoRefreshStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { order_id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pathaoFetch } = await import("./pathao.server");
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("pathao_consignment_id")
      .eq("id", data.order_id)
      .maybeSingle();
    if (!order?.pathao_consignment_id) throw new Error("This order has no Pathao consignment.");
    const r: any = await pathaoFetch(`/aladdin/api/v1/orders/${order.pathao_consignment_id}/info`);
    const status = r?.data?.order_status ?? r?.order_status ?? "unknown";
    await supabaseAdmin
      .from("orders")
      .update({
        pathao_status: status,
        pathao_last_synced_at: new Date().toISOString(),
      })
      .eq("id", data.order_id);
    // Mirror the webhook: when Pathao reports Delivered, finalize the order
    // (idempotent — no-op if already delivered) and fire the single
    // customer-facing delivery notification.
    if (status === "Delivered") {
      try {
        const { markOrderDeliveredFromCourier } = await import("./order-delivery.server");
        await markOrderDeliveredFromCourier(data.order_id);
      } catch (e) {
        console.warn("[pathao-refresh] deliver notify skipped:", (e as Error).message);
      }
    }
    return { status };

  });

// -------------- Customer reliability lookup --------------
// Pathao's "Customer Info" endpoint returns lifetime delivery stats for a phone
// on the Pathao network. Owners use it to gauge COD reliability before dispatch.
//
// Phase 1 hardening:
//   - Strict BD phone normalization (handles +88, 88, 088, spaces, dashes);
//     Pathao silently returns 0 matches when the phone isn't exactly 11 digits
//     starting with 01, which used to look like "endpoint broken".
//   - In-process 10-minute TTL cache so repeated admin lookups don't hammer
//     the API and feel instant.
//   - Real underlying error surfaced (HTTP status + provider message) instead
//     of always collapsing to "No data".

const phoneSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(6)
    .max(20)
    .regex(/^[0-9+\-\s()]+$/, "Invalid phone"),
});

const BD_PHONE_RE = /^01[3-9]\d{8}$/;

function normalizeBdPhone(raw: string): { phone: string; error?: string } {
  let phone = raw.replace(/\D/g, "");
  if (phone.startsWith("880")) phone = phone.slice(3);
  else if (phone.startsWith("88") && phone.length > 11) phone = phone.slice(2);
  if (phone.length === 10 && phone.startsWith("1")) phone = "0" + phone;
  if (!BD_PHONE_RE.test(phone)) {
    return { phone, error: "Invalid BD phone. Use 11-digit 01XXXXXXXXX format." };
  }
  return { phone };
}

// Persistent DB-backed cache (see migration `pathao_reliability_cache`).
// TTL is configurable via site_settings.pathao.reliability_cache_ttl_minutes
// (default 60min). An in-process fast-path avoids DB round-trips for hot
// lookups within the same worker.
type MemEntry = { at: number; ttl: number; value: any };
const MEM_CACHE = new Map<string, MemEntry>();
const DEFAULT_TTL_MIN = 60;

async function getReliabilityTtlMs(supabaseAdmin: any): Promise<number> {
  try {
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const mins = Number((data?.value as any)?.reliability_cache_ttl_minutes);
    if (Number.isFinite(mins) && mins > 0 && mins <= 60 * 24 * 30) {
      return mins * 60 * 1000;
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_TTL_MIN * 60 * 1000;
}

export const pathaoCustomerReliability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => phoneSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { pathaoFetch } = await import("./pathao.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const norm = normalizeBdPhone(data.phone);
    if (norm.error) return { ok: false as const, phone: norm.phone, error: norm.error };
    const phone = norm.phone;

    const ttlMs = await getReliabilityTtlMs(supabaseAdmin);

    // 1) In-process fast-path
    const mem = MEM_CACHE.get(phone);
    if (mem && Date.now() - mem.at < mem.ttl) {
      return { ...mem.value, cached: true, cache_source: "memory" as const };
    }

    // 2) DB cache lookup (respect expires_at)
    try {
      const { data: row } = await supabaseAdmin
        .from("pathao_reliability_cache")
        .select("payload, expires_at, hit_count")
        .eq("phone", phone)
        .maybeSingle();
      if (row && new Date(row.expires_at).getTime() > Date.now()) {
        // best-effort hit counter
        supabaseAdmin
          .from("pathao_reliability_cache")
          .update({ hit_count: (row.hit_count ?? 0) + 1 })
          .eq("phone", phone)
          .then(
            () => {},
            () => {},
          );
        MEM_CACHE.set(phone, { at: Date.now(), ttl: ttlMs, value: row.payload });
        return { ...(row.payload as any), cached: true, cache_source: "db" as const };
      }
    } catch {
      /* fall through */
    }

    // 3) Live lookup — Pathao Merchant API v2 "user success" endpoint.
    //    POST /aladdin/api/v1/user/success { phone } is the only customer
    //    reliability endpoint Pathao exposes to merchant API tokens today.
    //    It returns a `customer_rating` bucket, an address book, and — only
    //    for merchants Pathao has enabled counters for (`show_count: true`) —
    //    numeric delivery counts.
    const RATING_RATIO: Record<string, number> = {
      excellent_customer: 95,
      good_customer: 85,
      moderate_customer: 70,
      bad_customer: 40,
      new_customer: 0,
    };

    let value: any = null;
    let lastError = "";
    try {
      const r: any = await pathaoFetch("/aladdin/api/v1/user/success", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
      if (r?.error === true) throw new Error(String(r?.message ?? "Unauthorized"));
      const d: any = r?.data ?? {};
      const rating: string | null = d.customer_rating ?? null;
      const showCount = d.show_count === true;
      const total = Number(d.total_delivery ?? d.total_order ?? NaN);
      const success = Number(d.successful_delivery ?? d.success_delivery ?? NaN);
      const hasCounts = showCount && Number.isFinite(total) && Number.isFinite(success);
      const cancelled = hasCounts ? Math.max(0, total - success) : null;
      const addressBook = Array.isArray(d.address_book) ? d.address_book : [];

      value = {
        ok: true as const,
        phone,
        rating,
        rating_label: rating ? rating.replace(/_/g, " ") : null,
        counts_available: hasCounts,
        total_orders: hasCounts ? total : null,
        successful: hasCounts ? success : null,
        cancelled,
        // Ratio is exact when Pathao shares counts, otherwise an indicative
        // value derived from Pathao's own rating bucket.
        success_ratio: hasCounts
          ? total > 0
            ? Math.round((success / total) * 100)
            : null
          : rating && rating in RATING_RATIO && rating !== "new_customer"
            ? RATING_RATIO[rating]
            : null,
        ratio_is_estimate: !hasCounts,
        known_addresses: addressBook.length,
        customer_name: addressBook[0]?.customer_name ?? null,
        source: "pathao:/aladdin/api/v1/user/success",
      };
    } catch (e) {
      lastError = (e as Error).message;
    }

    // 4) Always attach this store's own delivery history for the phone —
    //    real, verifiable numbers even when Pathao hides its counters.
    try {
      const { data: own } = await supabaseAdmin
        .from("orders")
        .select("status")
        .eq("phone", phone)
        .limit(500);
      const rows = own ?? [];
      const delivered = rows.filter((o: any) => o.status === "delivered").length;
      const failed = rows.filter((o: any) =>
        ["cancelled", "returned", "refunded"].includes(o.status),
      ).length;
      const store = {
        total: rows.length,
        delivered,
        failed,
        ratio: delivered + failed > 0 ? Math.round((delivered / (delivered + failed)) * 100) : null,
      };
      if (value) value.store = store;
      else value = { ok: false as const, phone, error: lastError || "No data", store };
    } catch {
      if (!value) value = { ok: false as const, phone, error: lastError || "No data" };
    }

    if (!value.ok) console.error("[pathao] reliability lookup failed", { phone, lastError });

    // Persist to both caches (shorter TTL for negative results so a real
    // provider outage doesn't poison the cache for the full window).
    const effectiveTtl = value.ok ? ttlMs : Math.min(ttlMs, 10 * 60 * 1000);
    MEM_CACHE.set(phone, { at: Date.now(), ttl: effectiveTtl, value });
    try {
      const expiresAt = new Date(Date.now() + effectiveTtl).toISOString();
      await supabaseAdmin.from("pathao_reliability_cache").upsert(
        {
          phone,
          payload: value,
          ok: value.ok,
          expires_at: expiresAt,
          hit_count: 0,
          created_at: new Date().toISOString(),
        },
        { onConflict: "phone" },
      );
    } catch {
      /* non-fatal */
    }
    return value;
  });


// -------------- Reliability cache management --------------

export const pathaoReliabilityCacheStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const [{ count: total }, { count: active }, { count: expired }, { data: topRow }] =
      await Promise.all([
        supabaseAdmin.from("pathao_reliability_cache").select("*", { count: "exact", head: true }),
        supabaseAdmin
          .from("pathao_reliability_cache")
          .select("*", { count: "exact", head: true })
          .gt("expires_at", now),
        supabaseAdmin
          .from("pathao_reliability_cache")
          .select("*", { count: "exact", head: true })
          .lte("expires_at", now),
        supabaseAdmin
          .from("pathao_reliability_cache")
          .select("phone, hit_count, expires_at, ok")
          .order("hit_count", { ascending: false })
          .limit(5),
      ]);
    const ttlMs = await getReliabilityTtlMs(supabaseAdmin);
    return {
      total: total ?? 0,
      active: active ?? 0,
      expired: expired ?? 0,
      ttl_minutes: Math.round(ttlMs / 60_000),
      memory_entries: MEM_CACHE.size,
      top: topRow ?? [],
    };
  });

const clearCacheSchema = z.object({
  mode: z.enum(["all", "expired", "phone"]).default("expired"),
  phone: z.string().trim().max(20).optional(),
});

export const pathaoClearReliabilityCache = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => clearCacheSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let deleted = 0;
    if (data.mode === "all") {
      MEM_CACHE.clear();
      const { count } = await supabaseAdmin
        .from("pathao_reliability_cache")
        .delete({ count: "exact" })
        .not("phone", "is", null);
      deleted = count ?? 0;
    } else if (data.mode === "expired") {
      const { count } = await supabaseAdmin
        .from("pathao_reliability_cache")
        .delete({ count: "exact" })
        .lte("expires_at", new Date().toISOString());
      deleted = count ?? 0;
    } else if (data.mode === "phone" && data.phone) {
      const norm = normalizeBdPhone(data.phone);
      if (!norm.error) {
        MEM_CACHE.delete(norm.phone);
        const { count } = await supabaseAdmin
          .from("pathao_reliability_cache")
          .delete({ count: "exact" })
          .eq("phone", norm.phone);
        deleted = count ?? 0;
      }
    }
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "pathao.reliability_cache.clear",
        meta: { mode: data.mode, deleted },
      });
    } catch {
      /* non-fatal */
    }
    return { ok: true, deleted };
  });

// -------------- Refresh cached Pathao stores list --------------

export const pathaoRefreshStores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pathaoFetch } = await import("./pathao.server");

    const r: any = await pathaoFetch("/aladdin/api/v1/stores");
    const remote: any[] = r?.data?.data ?? [];
    const stores = remote.map((s) => ({
      id: Number(s.store_id ?? s.id),
      name: String(s.store_name ?? s.name ?? `Store ${s.store_id ?? s.id}`),
      is_default: false,
    }));

    const { data: cfgRow } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const cfg: any = cfgRow?.value ?? {};
    const prevDefault = Number(cfg.default_store_id ?? 0);
    const withDefault = stores.map((s) => ({
      ...s,
      is_default: prevDefault ? s.id === prevDefault : false,
    }));
    const nextCfg = {
      ...cfg,
      stores: withDefault,
      default_store_id:
        prevDefault && withDefault.some((s) => s.id === prevDefault)
          ? prevDefault
          : (withDefault[0]?.id ?? null),
    };
    await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "pathao", value: nextCfg }, { onConflict: "key" });
    return { ok: true, count: stores.length, stores: withDefault };
  });

// -------------- Bulk dispatch --------------

const bulkSchema = z.object({
  order_ids: z.array(z.string().uuid()).min(1).max(50),
});

export const pathaoBulkDispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "write");
    // Bulk admin actions are behind `admin_bulk_actions`; the UI hides the
    // controls, this makes the flag authoritative for the actual mutation.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("admin_bulk_actions"))) {
      throw new Error("Bulk actions are disabled by the admin_bulk_actions feature flag.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pathaoFetch } = await import("./pathao.server");

    const { data: rows } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, phone, address, total_bdt, pathao_consignment_id, pathao_city_id, pathao_zone_id, pathao_area_id",
      )
      .in("id", data.order_ids);
    const orders = (rows ?? []).filter((o) => !o.pathao_consignment_id);
    if (!orders.length)
      return { ok: true, dispatched: 0, skipped: data.order_ids.length, results: [] };

    const { data: cfgRow } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const cfg: any = cfgRow?.value ?? {};
    const storeId = Number(cfg.default_store_id ?? cfg.store_id ?? cfg.stores?.[0]?.id ?? 0);
    if (!storeId) throw new Error("No default Pathao store configured.");

    const results: Array<{
      order_id: string;
      ok: boolean;
      consignment_id?: string;
      error?: string;
    }> = [];

    // Pathao bulk endpoint takes up to 50 orders in one call.
    const payload = {
      orders: orders
        .filter((o) => o.pathao_city_id && o.pathao_zone_id)
        .map((o) => ({
          store_id: storeId,
          merchant_order_id: o.order_number,
          recipient_name: o.customer_name,
          recipient_phone: o.phone,
          recipient_address: o.address,
          recipient_city: o.pathao_city_id,
          recipient_zone: o.pathao_zone_id,
          recipient_area: o.pathao_area_id ?? undefined,
          delivery_type: 48,
          item_type: 2,
          item_quantity: 1,
          item_weight: 0.5,
          amount_to_collect: o.total_bdt,
          item_description: "Apparel",
        })),
    };
    if (!payload.orders.length) {
      return {
        ok: true,
        dispatched: 0,
        skipped: orders.length,
        results,
        error: "No selected orders had Pathao city/zone captured.",
      };
    }

    try {
      const r: any = await pathaoFetch("/aladdin/api/v1/orders/bulk", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const created: any[] = r?.data ?? [];
      for (let i = 0; i < payload.orders.length; i++) {
        const source = orders.find((o) => o.order_number === payload.orders[i].merchant_order_id)!;
        const remote = created[i] ?? {};
        const cid = remote.consignment_id ?? remote.data?.consignment_id;
        if (cid) {
          const trackingUrl = `https://merchant.pathao.com/tracking?consignment_id=${cid}`;
          await supabaseAdmin
            .from("orders")
            .update({
              pathao_consignment_id: cid,
              pathao_status: remote.order_status ?? "pending",
              pathao_tracking_url: trackingUrl,
              pathao_merchant_order_id: source.order_number,
              pathao_last_synced_at: new Date().toISOString(),
              pathao_store_id: storeId,
            })
            .eq("id", source.id);
          results.push({ order_id: source.id, ok: true, consignment_id: cid });
        } else {
          results.push({
            order_id: source.id,
            ok: false,
            error: remote.message ?? "no consignment id",
          });
        }
      }
      return {
        ok: true,
        dispatched: results.filter((r) => r.ok).length,
        skipped: orders.length - payload.orders.length,
        results,
      };
    } catch (e) {
      return {
        ok: false,
        dispatched: 0,
        skipped: orders.length,
        error: (e as Error).message,
        results,
      };
    }
  });
