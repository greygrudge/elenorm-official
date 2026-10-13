/**
 * Server functions for the admin customers list (search, view profile, order history).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "customers",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export type SavedAddress = {
  display_name: string | null;
  phone: string | null;
  address: string | null;
  district: string | null;
  area: string | null;
  postal_code: string | null;
  pathao_city_name: string | null;
  pathao_zone_name: string | null;
  pathao_area_name: string | null;
  updated_at: string | null;
};

export type CustomerRow = {
  email: string;
  name: string;
  phone: string;
  address: string;
  username?: string | null;
  orderCount: number;
  totalSpent: number;
  itemsBought: number;
  firstOrderAt: string;
  lastOrderAt: string;
  avgOrderValue: number;
  loyalty: "new" | "returning" | "frequent" | "vip";
  notes?: string | null;
  tags?: string[];
  /** True when at least one order is linked to a signed-in account. */
  hasAccount: boolean;
  userIds: string[];
  /** Address saved on the customer's account (not the order snapshot). */
  savedAddress?: SavedAddress | null;
  /** Most recent IP seen on their orders + how many distinct IPs total. */
  lastIp?: string | null;
  ipCount: number;
  lastCity?: string | null;
  lastCountry?: string | null;
  deviceCount: number;
  riskScore: number;
  riskLevel?: string | null;
  deliveredCount: number;
  cancelledCount: number;
  pendingCount: number;
  newsletter: boolean;
  /** How many *other* customers were seen on any of this customer's IPs. */
  sharedIpUsers: number;
  /** Orders that were deleted but whose customer history is preserved. */
  archivedOrders: number;
};



type LoyaltyThresholds = {
  returning_min: number;
  frequent_min: number;
  vip_min_orders: number;
  vip_min_spend_bdt: number;
};

const DEFAULT_LOYALTY: LoyaltyThresholds = {
  returning_min: 2,
  frequent_min: 5,
  vip_min_orders: 10,
  vip_min_spend_bdt: 50000,
};

/** Tier thresholds are admin-configurable in Settings → Customer Tiers. */
function loyaltyTier(
  orders: number,
  spent: number,
  t: LoyaltyThresholds = DEFAULT_LOYALTY,
): CustomerRow["loyalty"] {
  if (spent >= t.vip_min_spend_bdt || orders >= t.vip_min_orders) return "vip";
  if (orders >= t.frequent_min) return "frequent";
  if (orders >= t.returning_min) return "returning";
  return "new";
}

export const adminListCustomers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CustomerRow[]> => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: liveOrders, error } = await supabaseAdmin
      .from("orders")
      .select(
        "email, phone, customer_name, address, total_bdt, created_at, user_id, status, ip_address, city, country, device_fingerprint, risk_score, risk_level, order_items(qty)",
      )
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);

    // Deleted orders keep the customer alive in this list.
    const { data: archived } = await supabaseAdmin
      .from("deleted_order_archive")
      .select(
        "email, phone, customer_name, address, total_bdt, items_qty, order_created_at, created_at, user_id, status, ip_address, city, country, device_fingerprint, risk_score, risk_level",
      )
      .order("created_at", { ascending: false })
      .limit(5000);

    const orders = [
      ...(liveOrders ?? []).map((o: any) => ({ ...o, _archived: false })),
      ...(archived ?? []).map((a: any) => ({
        email: a.email,
        phone: a.phone,
        customer_name: a.customer_name,
        address: a.address,
        total_bdt: a.total_bdt ?? 0,
        created_at: a.order_created_at ?? a.created_at,
        user_id: a.user_id,
        status: a.status,
        ip_address: a.ip_address,
        city: a.city,
        country: a.country,
        device_fingerprint: a.device_fingerprint,
        risk_score: a.risk_score,
        risk_level: a.risk_level,
        order_items: [{ qty: a.items_qty ?? 0 }],
        _archived: true,
      })),
    ].sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)));

    const { data: loyaltyRow } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "loyalty")
      .maybeSingle();
    const tiers: LoyaltyThresholds = {
      ...DEFAULT_LOYALTY,
      ...((loyaltyRow?.value as Partial<LoyaltyThresholds> | null) ?? {}),
    };

    type Agg = Omit<CustomerRow, "userIds" | "ipCount" | "deviceCount"> & {
      _userIds: Set<string>;
      _ips: Set<string>;
      _devices: Set<string>;
    };
    const byKey = new Map<string, Agg>();
    // Orders arrive newest-first, so the first row per key holds the latest
    // IP / geo / risk snapshot.
    for (const o of orders ?? []) {
      const key = (o.email?.toLowerCase().trim() || o.phone?.trim() || "unknown") as string;
      const existing = byKey.get(key);
      const items = (o.order_items ?? []).reduce((s: number, i: any) => s + i.qty, 0);
      if (existing) {
        existing.orderCount += 1;
        existing.totalSpent += o.total_bdt;
        existing.itemsBought += items;
        if (o.created_at < existing.firstOrderAt) existing.firstOrderAt = o.created_at;
        if (o.created_at > existing.lastOrderAt) existing.lastOrderAt = o.created_at;
        if (o.user_id) existing._userIds.add(o.user_id);
        if (o.ip_address) existing._ips.add(o.ip_address);
        if (o.device_fingerprint) existing._devices.add(o.device_fingerprint);
        existing.riskScore = Math.max(existing.riskScore, o.risk_score ?? 0);
        if ((o.risk_score ?? 0) >= existing.riskScore && o.risk_level)
          existing.riskLevel = o.risk_level;
        if (o.status === "delivered") existing.deliveredCount += 1;
        else if (o.status === "cancelled") existing.cancelledCount += 1;
        else existing.pendingCount += 1;
        if ((o as any)._archived) existing.archivedOrders += 1;
      } else {
        byKey.set(key, {
          email: o.email ?? "",
          name: o.customer_name,
          phone: o.phone,
          address: o.address,
          orderCount: 1,
          totalSpent: o.total_bdt,
          itemsBought: items,
          firstOrderAt: o.created_at,
          lastOrderAt: o.created_at,
          avgOrderValue: o.total_bdt,
          loyalty: "new",
          hasAccount: !!o.user_id,
          lastIp: o.ip_address ?? null,
          lastCity: o.city ?? null,
          lastCountry: o.country ?? null,
          riskScore: o.risk_score ?? 0,
          riskLevel: o.risk_level ?? null,
          deliveredCount: o.status === "delivered" ? 1 : 0,
          cancelledCount: o.status === "cancelled" ? 1 : 0,
          pendingCount: o.status === "delivered" || o.status === "cancelled" ? 0 : 1,
          newsletter: false,
          sharedIpUsers: 0,
          archivedOrders: (o as any)._archived ? 1 : 0,

          _userIds: new Set(o.user_id ? [o.user_id] : []),
          _ips: new Set(o.ip_address ? [o.ip_address] : []),
          _devices: new Set(o.device_fingerprint ? [o.device_fingerprint] : []),
        });
      }
    }

    // Shared-IP detection: which customer keys were seen on each IP.
    const ipOwners = new Map<string, Set<string>>();
    for (const [key, agg] of byKey) {
      for (const ip of agg._ips) {
        const set = ipOwners.get(ip) ?? new Set<string>();
        set.add(key);
        ipOwners.set(ip, set);
      }
    }

    const rows = [...byKey.values()].map(({ _userIds, _ips, _devices, ...r }) => {
      let shared = 0;
      for (const ip of _ips) {
        const owners = ipOwners.get(ip);
        if (owners && owners.size - 1 > shared) shared = owners.size - 1;
      }
      return {
        ...r,
        userIds: [..._userIds],
        ipCount: _ips.size,
        deviceCount: _devices.size,
        hasAccount: _userIds.size > 0,
        sharedIpUsers: shared,
        avgOrderValue: Math.round(r.totalSpent / r.orderCount),
        loyalty: loyaltyTier(r.orderCount, r.totalSpent, tiers),
      };
    }) as CustomerRow[];


    // Merge in profile data (notes, tags, overrides)
    const emails = rows.map((r) => r.email).filter(Boolean);
    if (emails.length) {
      const { data: profiles } = await supabaseAdmin
        .from("customer_profiles")
        .select("email, notes, manual_tags, loyalty_override")
        .in("email", emails);
      const map = new Map((profiles ?? []).map((p) => [p.email.toLowerCase(), p]));
      for (const r of rows) {
        const p = r.email ? map.get(r.email.toLowerCase()) : null;
        if (p) {
          r.notes = p.notes;
          r.tags = p.manual_tags ?? [];
          if (p.loyalty_override) r.loyalty = p.loyalty_override as CustomerRow["loyalty"];
        }
      }
    }

    // Newsletter subscription state
    if (emails.length) {
      const { data: subs } = await supabaseAdmin
        .from("newsletter_signups")
        .select("email")
        .in("email", emails)
        .is("unsubscribed_at", null);
      const subSet = new Set((subs ?? []).map((s: any) => String(s.email).toLowerCase()));
      for (const r of rows) if (r.email && subSet.has(r.email.toLowerCase())) r.newsletter = true;
    }

    // Attach account username + saved account address via linked user_ids
    const allUserIds = [...new Set(rows.flatMap((r) => r.userIds))];
    if (allUserIds.length) {
      const { data: unameRows } = await supabaseAdmin
        .from("profiles")
        .select(
          "user_id, username, display_name, phone, address, district, area, postal_code, pathao_city_name, pathao_zone_name, pathao_area_name, updated_at",
        )
        .in("user_id", allUserIds);
      const pMap = new Map((unameRows ?? []).map((p: any) => [p.user_id, p]));
      for (const r of rows) {
        for (const uid of r.userIds) {
          const p = pMap.get(uid);
          if (!p) continue;
          if (p.username && !r.username) r.username = p.username;
          if (!r.savedAddress && (p.address || p.district || p.pathao_city_name)) {
            r.savedAddress = {
              display_name: p.display_name ?? null,
              phone: p.phone ?? null,
              address: p.address ?? null,
              district: p.district ?? null,
              area: p.area ?? null,
              postal_code: p.postal_code ?? null,
              pathao_city_name: p.pathao_city_name ?? null,
              pathao_zone_name: p.pathao_zone_name ?? null,
              pathao_area_name: p.pathao_area_name ?? null,
              updated_at: p.updated_at ?? null,
            };
          }
        }
      }
    }

    rows.sort((a, b) => b.totalSpent - a.totalSpent);
    return rows;
  });

export type CustomerIpRow = {
  ip: string;
  orders: number;
  lastSeen: string;
  city: string | null;
  country: string | null;
  /** Other customer emails that ordered from the same IP. */
  sharedWith: string[];
};

/**
 * Deep detail for one customer: saved account address, IP history (with
 * shared-IP detection), devices, and order timeline.
 */
export const adminGetCustomerDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { email?: string; phone?: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let q = supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, total_bdt, status, payment_status, created_at, ip_address, city, country, device_fingerprint, device_type, browser, os, risk_score, risk_level, user_id, address, district, payment_method",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.email) q = q.ilike("email", data.email);
    else if (data.phone) q = q.eq("phone", data.phone);
    const { data: orders, error } = await q;
    if (error) throw new Error(error.message);

    // Deleted orders still belong to this customer's history.
    let aq = supabaseAdmin
      .from("deleted_order_archive")
      .select(
        "order_id, order_number, total_bdt, status, payment_status, order_created_at, created_at, ip_address, city, country, device_fingerprint, risk_score, risk_level, user_id, address, district, payment_method",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.email) aq = aq.ilike("email", data.email);
    else if (data.phone) aq = aq.eq("phone", data.phone);
    const { data: archivedOrders } = await aq;

    const list = [
      ...(orders ?? []).map((o: any) => ({ ...o, deleted: false })),
      ...(archivedOrders ?? []).map((a: any) => ({
        id: a.order_id ?? "",
        order_number: a.order_number ?? "—",
        total_bdt: a.total_bdt ?? 0,
        status: a.status ?? null,
        payment_status: a.payment_status ?? null,
        created_at: a.order_created_at ?? a.created_at,
        ip_address: a.ip_address,
        city: a.city,
        country: a.country,
        device_fingerprint: a.device_fingerprint,
        device_type: null,
        browser: null,
        os: null,
        risk_score: a.risk_score,
        risk_level: a.risk_level,
        user_id: a.user_id,
        address: a.address,
        district: a.district,
        payment_method: a.payment_method,
        deleted: true,
      })),
    ].sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at))) as any[];

    // IP aggregation
    const ipMap = new Map<string, CustomerIpRow>();
    for (const o of list) {
      if (!o.ip_address) continue;
      const cur = ipMap.get(o.ip_address);
      if (cur) {
        cur.orders += 1;
        if (o.created_at > cur.lastSeen) cur.lastSeen = o.created_at;
      } else {
        ipMap.set(o.ip_address, {
          ip: o.ip_address,
          orders: 1,
          lastSeen: o.created_at,
          city: o.city ?? null,
          country: o.country ?? null,
          sharedWith: [],
        });
      }
    }
    const ips = [...ipMap.values()].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1));
    if (ips.length) {
      const { data: shared } = await supabaseAdmin
        .from("orders")
        .select("email, ip_address")
        .in(
          "ip_address",
          ips.map((i) => i.ip),
        )
        .limit(2000);
      const self = (data.email ?? "").toLowerCase();
      for (const row of shared ?? []) {
        const e = (row.email ?? "").toLowerCase();
        if (!e || e === self || !row.ip_address) continue;
        const target = ipMap.get(row.ip_address);
        if (target && !target.sharedWith.includes(e)) target.sharedWith.push(e);
      }
    }

    // Devices
    const deviceMap = new Map<
      string,
      { fingerprint: string; orders: number; lastSeen: string; label: string }
    >();
    for (const o of list) {
      if (!o.device_fingerprint) continue;
      const cur = deviceMap.get(o.device_fingerprint);
      if (cur) {
        cur.orders += 1;
        if (o.created_at > cur.lastSeen) cur.lastSeen = o.created_at;
      } else {
        deviceMap.set(o.device_fingerprint, {
          fingerprint: o.device_fingerprint,
          orders: 1,
          lastSeen: o.created_at,
          label: [o.device_type, o.os, o.browser].filter(Boolean).join(" · ") || "Unknown device",
        });
      }
    }

    // Account (saved address) + username
    const userIds = [...new Set(list.map((o) => o.user_id).filter(Boolean))] as string[];
    let account: (SavedAddress & { username: string | null; user_id: string }) | null = null;
    if (userIds.length) {
      const { data: p } = await supabaseAdmin
        .from("profiles")
        .select(
          "user_id, username, display_name, phone, address, district, area, postal_code, pathao_city_name, pathao_zone_name, pathao_area_name, updated_at",
        )
        .in("user_id", userIds)
        .order("updated_at", { ascending: false })
        .limit(1);
      const row: any = (p ?? [])[0];
      if (row) {
        account = {
          user_id: row.user_id,
          username: row.username ?? null,
          display_name: row.display_name ?? null,
          phone: row.phone ?? null,
          address: row.address ?? null,
          district: row.district ?? null,
          area: row.area ?? null,
          postal_code: row.postal_code ?? null,
          pathao_city_name: row.pathao_city_name ?? null,
          pathao_zone_name: row.pathao_zone_name ?? null,
          pathao_area_name: row.pathao_area_name ?? null,
          updated_at: row.updated_at ?? null,
        };
      }
    }

    // Payment method mix + distinct shipping addresses used on orders
    const paymentMix = new Map<string, number>();
    const addresses = new Map<string, { address: string; district: string | null; uses: number }>();
    for (const o of list) {
      paymentMix.set(o.payment_method, (paymentMix.get(o.payment_method) ?? 0) + 1);
      const key = `${o.address}|${o.district ?? ""}`;
      const cur = addresses.get(key);
      if (cur) cur.uses += 1;
      else addresses.set(key, { address: o.address, district: o.district ?? null, uses: 1 });
    }

    // Captured device signals (browser/GPU/screen/automation hints)
    const fingerprints = [...deviceMap.keys()];
    let deviceSignals: any[] = [];
    if (fingerprints.length) {
      const { data: sig } = await (supabaseAdmin as any)
        .from("device_signals")
        .select(
          "fingerprint, browser, os, device_type, screen, platform, languages, gpu_renderer, bot_suspected, hits, orders_count, abuse_score, last_ip, last_city, last_country, first_seen, last_seen",
        )
        .in("fingerprint", fingerprints);
      deviceSignals = sig ?? [];
    }

    // Active watchlist flags touching this customer (email / phone / IPs / devices)
    const flagValues = [
      ...(data.email ? [data.email.toLowerCase()] : []),
      ...(data.phone ? [data.phone] : []),
      ...ips.map((i) => i.ip),
      ...fingerprints,
    ];
    let flags: any[] = [];
    if (flagValues.length) {
      const { data: f } = await (supabaseAdmin as any)
        .from("identity_flags")
        .select("id, kind, value, reason, severity, active, hits, last_hit_at, created_at")
        .in("value", flagValues)
        .order("created_at", { ascending: false });
      flags = f ?? [];
    }

    // Returned orders (fulfilment ratio) + immutable admin audit trail
    const orderIds = list.map((o) => o.id);
    let returnedCount = 0;
    if (orderIds.length) {
      const { count } = await (supabaseAdmin as any)
        .from("return_requests")
        .select("id", { count: "exact", head: true })
        .in("order_id", orderIds);
      returnedCount = count ?? 0;
    }

    const auditKeys = [
      ...(data.email ? [data.email.toLowerCase(), data.email] : []),
      ...(data.phone ? [data.phone] : []),
      ...orderIds,
    ];
    let audit: any[] = [];
    if (auditKeys.length) {
      const { data: a } = await (supabaseAdmin as any)
        .from("admin_activity_log")
        .select("id, action, entity, entity_id, meta, created_at, user_id, ip_address")
        .in("entity_id", auditKeys)
        .order("created_at", { ascending: false })
        .limit(100);
      audit = a ?? [];
    }

    return {
      account,
      ips,
      deviceSignals,
      flags,
      audit,
      returnedCount,
      devices: [...deviceMap.values()].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1)),

      orders: list.map((o) => ({
        id: o.id,
        order_number: o.order_number,
        total_bdt: o.total_bdt,
        status: o.status,
        payment_status: o.payment_status,
        payment_method: o.payment_method,
        created_at: o.created_at,
        ip_address: o.ip_address,
        risk_score: o.risk_score,
        risk_level: o.risk_level,
      })),
      paymentMix: [...paymentMix.entries()].map(([method, count]) => ({ method, count })),
      addresses: [...addresses.values()].sort((a, b) => b.uses - a.uses),
    };
  });


export const adminGetCustomerOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { email?: string; phone?: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("orders")
      .select("id, order_number, total_bdt, status, payment_status, created_at")
      .order("created_at", { ascending: false });
    if (data.email) q = q.ilike("email", data.email);
    else if (data.phone) q = q.eq("phone", data.phone);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const adminUpdateCustomerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        notes: z.string().max(2000).optional().nullable(),
        manual_tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
        loyalty_override: z.enum(["new", "returning", "frequent", "vip"]).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("customer_profiles").upsert(
      {
        email: data.email.toLowerCase(),
        notes: data.notes ?? null,
        manual_tags: data.manual_tags ?? [],
        loyalty_override: data.loyalty_override ?? null,
      },
      { onConflict: "email" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminDeleteCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email().optional().nullable(),
        phone: z.string().trim().min(3).max(40).optional().nullable(),
      })
      .refine((d) => !!(d.email || d.phone), { message: "email or phone required" })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Find every matching order (order_items cascade on delete)
    let q = supabaseAdmin.from("orders").select("id, total_bdt");
    if (data.email) q = q.ilike("email", data.email);
    else if (data.phone) q = q.eq("phone", data.phone!);
    const { data: matches, error: findErr } = await q;
    if (findErr) throw new Error(findErr.message);
    const ids = (matches ?? []).map((o) => o.id);
    const totalSpent = (matches ?? []).reduce((s, o) => s + o.total_bdt, 0);

    if (ids.length) {
      const { error: delErr } = await supabaseAdmin.from("orders").delete().in("id", ids);
      if (delErr) throw new Error(delErr.message);
    }

    if (data.email) {
      await supabaseAdmin.from("customer_profiles").delete().eq("email", data.email.toLowerCase());
    }

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "delete_customer",
      entity: "customer",
      entity_id: data.email || data.phone || null,
      meta: { orders_deleted: ids.length, total_spent: totalSpent },
    });

    return { ok: true, ordersDeleted: ids.length, totalSpent };
  });
