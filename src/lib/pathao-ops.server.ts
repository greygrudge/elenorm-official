/**
 * Server-only Pathao business operations (public cached location lookups,
 * dispatch creation, reliability lookup + persistent cache, bulk dispatch)
 * invoked by thin RPC wrappers in `src/lib/pathao.functions.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { pathaoFetch } from "./pathao.server";

export async function assertPathaoAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  mode: "read" | "write" = "write",
) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "pathao",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

async function publicRateLimit(bucket: string) {
  const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
  const { getRequest } = await import("@tanstack/react-start/server");
  const ip = clientIpFromRequest(getRequest());
  const ok = await checkRateLimit(`pathao_public:${bucket}:${ip}`, 60, 60);
  if (!ok) throw new Error("Too many requests. Please try again in a moment.");
}

type LocationCacheEntry<T> = { data: T; expiresAt: number };
const locationCache = new Map<string, LocationCacheEntry<unknown>>();
const LOCATION_TTL_MS = 24 * 60 * 60 * 1000;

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

const PATHAO_SECRET_MASK = "••••••••";
const PATHAO_SECRET_FIELDS = ["client_secret", "password", "webhook_secret"] as const;

export async function pathaoGetSettingsServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ settings: any; token_status: { has_token: boolean; expires_at: string | null } }> {
  await assertPathaoAdmin(supabase, userId, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [settings, token] = await Promise.all([
    supabaseAdmin.from("site_settings").select("value").eq("key", "pathao").maybeSingle(),
    supabaseAdmin.from("site_settings").select("value").eq("key", "pathao_token").maybeSingle(),
  ]);
  const raw = (settings.data?.value as Record<string, unknown>) ?? {};
  const masked: Record<string, unknown> = { ...raw };
  for (const field of PATHAO_SECRET_FIELDS) {
    const val = typeof raw[field] === "string" ? (raw[field] as string).trim() : "";
    masked[`has_${field}`] = val.length > 0;
    masked[field] = val.length > 0 ? PATHAO_SECRET_MASK : "";
  }
  const t = token.data?.value as { expires_at?: string | null } | undefined;
  return {
    settings: masked,
    token_status: t
      ? { has_token: true, expires_at: t.expires_at ?? null }
      : { has_token: false, expires_at: null },
  };
}

export async function pathaoSaveSettingsServer(
  _supabase: SupabaseClient<Database>,
  userId: string,
  data: Record<string, unknown> & {
    stores?: Array<{ id: number; name: string; is_default: boolean }>;
    default_store_id?: number | string;
  },
) {
  // Only admin/owner may update courier credentials or webhook_secret.
  const { assertAdminOrOwner } = await import("./authz.server");
  await assertAdminOrOwner(userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: existingRow } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "pathao")
    .maybeSingle();
  const existing = (existingRow?.value as Record<string, unknown>) ?? {};

  const nextData: Record<string, unknown> = { ...data };
  for (const field of PATHAO_SECRET_FIELDS) {
    const incoming = typeof nextData[field] === "string" ? (nextData[field] as string).trim() : "";
    if (!incoming || incoming === PATHAO_SECRET_MASK) {
      if (typeof existing[field] === "string" && (existing[field] as string).trim()) {
        nextData[field] = existing[field];
      } else {
        delete nextData[field];
      }
    }
    delete nextData[`has_${field}`];
  }

  let normalizedStores = nextData.stores as
    | Array<{ id: number; name: string; is_default: boolean }>
    | undefined;
  if (normalizedStores && normalizedStores.length) {
    const defaultId =
      nextData.default_store_id != null
        ? Number(nextData.default_store_id)
        : (normalizedStores.find((s) => s.is_default)?.id ?? normalizedStores[0].id);
    normalizedStores = normalizedStores.map((s) => ({ ...s, is_default: s.id === defaultId }));
    nextData.default_store_id = defaultId;
    nextData.stores = normalizedStores;
  }

  await supabaseAdmin
    .from("site_settings")
    .upsert({ key: "pathao", value: nextData as never }, { onConflict: "key" });
  await supabaseAdmin.from("site_settings").delete().eq("key", "pathao_token");
  return { ok: true };
}

export async function pathaoTestConnectionServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ ok: boolean; stores?: any[]; error?: string }> {
  await assertPathaoAdmin(supabase, userId, "write");
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stores: any = await pathaoFetch("/aladdin/api/v1/stores");
    return { ok: true, stores: stores?.data?.data ?? [] };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function pathaoAdminLookupServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  endpoint: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  await assertPathaoAdmin(supabase, userId, "read");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await pathaoFetch(endpoint);
  return r?.data?.data ?? [];
}

export async function pathaoPublicCitiesServer() {
  const cached = locationCache.get("cities") as
    LocationCacheEntry<typeof FALLBACK_CITIES> | undefined;
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.data;

  await publicRateLimit("cities");
  try {
    const r = (await pathaoFetch("/aladdin/api/v1/city-list")) as {
      data?: { data?: Array<{ city_id: number; city_name: string }> };
    };
    const list = (r?.data?.data ?? []).map((c) => ({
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
}

export async function pathaoPublicZonesServer(cityId: number) {
  const key = `zones:${cityId}`;
  const cached = locationCache.get(key) as
    LocationCacheEntry<Array<{ zone_id: number; zone_name: string }>> | undefined;
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.data;

  await publicRateLimit("zones");
  try {
    const r = (await pathaoFetch(`/aladdin/api/v1/cities/${cityId}/zone-list`)) as {
      data?: { data?: Array<{ zone_id: number; zone_name: string }> };
    };
    const list = (r?.data?.data ?? []).map((z) => ({
      zone_id: z.zone_id,
      zone_name: z.zone_name,
    }));
    if (list.length > 0) {
      locationCache.set(key, { data: list, expiresAt: now + LOCATION_TTL_MS });
      return list;
    }
  } catch (err) {
    console.warn(`[pathao] zones fetch failed for city ${cityId}:`, (err as Error).message);
  }
  return cached?.data ?? [];
}

export async function pathaoPublicAreasServer(zoneId: number) {
  const key = `areas:${zoneId}`;
  const cached = locationCache.get(key) as
    LocationCacheEntry<Array<{ area_id: number; area_name: string }>> | undefined;
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.data;

  await publicRateLimit("areas");
  try {
    const r = (await pathaoFetch(`/aladdin/api/v1/zones/${zoneId}/area-list`)) as {
      data?: { data?: Array<{ area_id: number; area_name: string }> };
    };
    const list = (r?.data?.data ?? []).map((a) => ({
      area_id: a.area_id,
      area_name: a.area_name,
    }));
    if (list.length > 0) {
      locationCache.set(key, { data: list, expiresAt: now + LOCATION_TTL_MS });
      return list;
    }
  } catch (err) {
    console.warn(`[pathao] areas fetch failed for zone ${zoneId}:`, (err as Error).message);
  }
  return cached?.data ?? [];
}

export async function pathaoPublicPriceServer(data: {
  store_id?: number;
  item_type: number;
  delivery_type: number;
  item_weight: number;
  recipient_city: number;
  recipient_zone: number;
}) {
  await publicRateLimit("price");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let store_id = data.store_id;
  if (!store_id) {
    const { data: cfg } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const s = (cfg?.value as { default_store_id?: unknown; store_id?: unknown }) ?? {};
    store_id = Number(s.default_store_id ?? s.store_id ?? 0);
  }
  if (!store_id) return { price: null, message: "No store configured" };

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
      price: (d.final_price ?? d.price ?? null) as number | null,
      base: (d.price ?? null) as number | null,
      cod_fee: (d.cod_fee ?? 0) as number,
      promo_discount: (d.promo_discount ?? 0) as number,
      additional_charge: (d.additional_charge ?? 0) as number,
    };
  } catch (e) {
    return { price: null, message: (e as Error).message };
  }
}

export async function pathaoCreateOrderServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: {
    order_id: string;
    store_id?: number;
    recipient_city: number;
    recipient_zone: number;
    recipient_area?: number;
    delivery_type: number;
    item_type: number;
    item_quantity: number;
    item_weight: number;
    amount_to_collect: number;
    item_description: string;
    special_instruction: string;
  },
) {
  await assertPathaoAdmin(supabase, userId, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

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
  const s =
    (settingsRow?.value as {
      default_store_id?: unknown;
      store_id?: unknown;
      stores?: Array<{ id?: unknown }>;
    }) ?? {};

  let storeId = data.store_id;
  if (!storeId) storeId = Number(s.default_store_id ?? 0);
  if (!storeId && Array.isArray(s.stores) && s.stores.length) {
    storeId = Number(s.stores[0]?.id ?? 0);
  }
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

  const r = (await pathaoFetch("/aladdin/api/v1/orders", {
    method: "POST",
    body: JSON.stringify(body),
  })) as { data?: { consignment_id?: string; order_status?: string }; consignment_id?: string };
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
}

export async function pathaoRefreshStatusServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  orderId: string,
) {
  await assertPathaoAdmin(supabase, userId, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("pathao_consignment_id")
    .eq("id", orderId)
    .maybeSingle();
  if (!order?.pathao_consignment_id) throw new Error("This order has no Pathao consignment.");
  const r = (await pathaoFetch(`/aladdin/api/v1/orders/${order.pathao_consignment_id}/info`)) as {
    data?: { order_status?: string };
    order_status?: string;
  };
  const status = r?.data?.order_status ?? r?.order_status ?? "unknown";
  await supabaseAdmin
    .from("orders")
    .update({
      pathao_status: status,
      pathao_last_synced_at: new Date().toISOString(),
    })
    .eq("id", orderId);
  if (status === "Delivered") {
    try {
      const { markOrderDeliveredFromCourier } = await import("./order-delivery.server");
      await markOrderDeliveredFromCourier(orderId);
    } catch (e) {
      console.warn("[pathao-refresh] deliver notify skipped:", (e as Error).message);
    }
  }
  return { status };
}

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MemEntry = { at: number; ttl: number; value: any };
const MEM_CACHE = new Map<string, MemEntry>();
const DEFAULT_TTL_MIN = 60;

async function getReliabilityTtlMs(
  supabaseAdmin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"],
): Promise<number> {
  try {
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "pathao")
      .maybeSingle();
    const mins = Number(
      (data?.value as { reliability_cache_ttl_minutes?: unknown })?.reliability_cache_ttl_minutes,
    );
    if (Number.isFinite(mins) && mins > 0 && mins <= 60 * 24 * 30) {
      return mins * 60 * 1000;
    }
  } catch {
    // default fallback
  }
  return DEFAULT_TTL_MIN * 60 * 1000;
}

export async function pathaoCustomerReliabilityServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  rawPhone: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  await assertPathaoAdmin(supabase, userId, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const norm = normalizeBdPhone(rawPhone);
  if (norm.error) return { ok: false as const, phone: norm.phone, error: norm.error };
  const phone = norm.phone;

  const ttlMs = await getReliabilityTtlMs(supabaseAdmin);

  const mem = MEM_CACHE.get(phone);
  if (mem && Date.now() - mem.at < mem.ttl) {
    return { ...mem.value, cached: true, cache_source: "memory" as const };
  }

  try {
    const { data: row } = await supabaseAdmin
      .from("pathao_reliability_cache")
      .select("payload, expires_at, hit_count")
      .eq("phone", phone)
      .maybeSingle();
    if (row && new Date(row.expires_at).getTime() > Date.now()) {
      supabaseAdmin
        .from("pathao_reliability_cache")
        .update({ hit_count: (row.hit_count ?? 0) + 1 })
        .eq("phone", phone)
        .then(
          () => {},
          () => {},
        );
      MEM_CACHE.set(phone, {
        at: Date.now(),
        ttl: ttlMs,
        value: row.payload,
      });
      return {
        ...(row.payload as Record<string, unknown>),
        cached: true,
        cache_source: "db" as const,
      };
    }
  } catch {
    // proceed to live lookup
  }

  const RATING_RATIO: Record<string, number> = {
    excellent_customer: 95,
    good_customer: 85,
    moderate_customer: 70,
    bad_customer: 40,
    new_customer: 0,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let value: any = null;
  let lastError = "";
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = await pathaoFetch("/aladdin/api/v1/user/success", {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
    if (r?.error === true) throw new Error(String(r?.message ?? "Unauthorized"));
    const d = r?.data ?? {};
    const rating: string | null = d.customer_rating ?? null;
    const showCount = d.show_count === true;
    const total = Number(d.total_delivery ?? d.total_order ?? NaN);
    const success = Number(d.successful_delivery ?? d.success_delivery ?? NaN);
    const hasCounts = showCount && Number.isFinite(total) && Number.isFinite(success);
    const cancelled = hasCounts ? Math.max(0, total - success) : null;
    const addressBook = Array.isArray(d.address_book)
      ? (d.address_book as Array<{ customer_name?: string | null }>)
      : [];

    value = {
      ok: true as const,
      phone,
      rating,
      rating_label: rating ? rating.replace(/_/g, " ") : null,
      counts_available: hasCounts,
      total_orders: hasCounts ? total : null,
      successful: hasCounts ? success : null,
      cancelled,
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

  try {
    const { data: own } = await supabaseAdmin
      .from("orders")
      .select("status")
      .eq("phone", phone)
      .limit(500);
    const rows = own ?? [];
    const delivered = rows.filter((o) => o.status === "delivered").length;
    const failed = rows.filter((o) =>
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

  const effectiveTtl = value.ok ? ttlMs : Math.min(ttlMs, 10 * 60 * 1000);
  MEM_CACHE.set(phone, { at: Date.now(), ttl: effectiveTtl, value });
  try {
    const expiresAt = new Date(Date.now() + effectiveTtl).toISOString();
    await supabaseAdmin.from("pathao_reliability_cache").upsert(
      {
        phone,
        payload: value as never,
        ok: Boolean(value.ok),
        expires_at: expiresAt,
        hit_count: 0,
        created_at: new Date().toISOString(),
      },
      { onConflict: "phone" },
    );
  } catch {
    // non-fatal
  }
  return value;
}

export async function pathaoReliabilityCacheStatsServer(
  supabase: SupabaseClient<Database>,
  userId: string,
) {
  await assertPathaoAdmin(supabase, userId, "read");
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
}

export async function pathaoClearReliabilityCacheServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { mode: "all" | "expired" | "phone"; phone?: string },
) {
  await assertPathaoAdmin(supabase, userId, "write");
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
      user_id: userId,
      action: "pathao.reliability_cache.clear",
      meta: { mode: data.mode, deleted },
    });
  } catch {
    // non-fatal
  }
  return { ok: true, deleted };
}

export async function pathaoRefreshStoresServer(
  supabase: SupabaseClient<Database>,
  userId: string,
) {
  await assertPathaoAdmin(supabase, userId, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = (await pathaoFetch("/aladdin/api/v1/stores")) as {
    data?: {
      data?: Array<{ store_id?: unknown; id?: unknown; store_name?: string; name?: string }>;
    };
  };
  const remote = r?.data?.data ?? [];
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
  const cfg = (cfgRow?.value as Record<string, unknown>) ?? {};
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
    .upsert({ key: "pathao", value: nextCfg as never }, { onConflict: "key" });
  return { ok: true, count: stores.length, stores: withDefault };
}

export async function pathaoBulkDispatchServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  orderIds: string[],
) {
  await assertPathaoAdmin(supabase, userId, "write");
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("admin_bulk_actions"))) {
    throw new Error("Bulk actions are disabled by the admin_bulk_actions feature flag.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows } = await supabaseAdmin
    .from("orders")
    .select(
      "id, order_number, customer_name, phone, address, total_bdt, pathao_consignment_id, pathao_city_id, pathao_zone_id, pathao_area_id",
    )
    .in("id", orderIds);
  const orders = (rows ?? []).filter((o) => !o.pathao_consignment_id);
  if (!orders.length) return { ok: true, dispatched: 0, skipped: orderIds.length, results: [] };

  const { data: cfgRow } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "pathao")
    .maybeSingle();
  const cfg =
    (cfgRow?.value as {
      default_store_id?: unknown;
      store_id?: unknown;
      stores?: Array<{ id?: unknown }>;
    }) ?? {};
  const storeId = Number(cfg.default_store_id ?? cfg.store_id ?? cfg.stores?.[0]?.id ?? 0);
  if (!storeId) throw new Error("No default Pathao store configured.");

  const results: Array<{ order_id: string; ok: boolean; consignment_id?: string; error?: string }> =
    [];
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
    const r = (await pathaoFetch("/aladdin/api/v1/orders/bulk", {
      method: "POST",
      body: JSON.stringify(payload),
    })) as {
      data?: Array<{
        consignment_id?: string;
        order_status?: string;
        message?: string;
        data?: { consignment_id?: string };
      }>;
    };
    const created = r?.data ?? [];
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
      dispatched: results.filter((r2) => r2.ok).length,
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
}
