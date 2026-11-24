/**
 * Server-only customer rollup queries, shared-IP forensic detail, profile updates,
 * and deletion workflows invoked by `src/lib/customers.functions.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { CustomerIpRow, CustomerRow, SavedAddress } from "./customers.functions";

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

type AdminCustomerSummaryRpcRow = {
  customer_key: string;
  email: string;
  name: string;
  phone: string;
  address: string;
  username: string | null;
  order_count: number;
  total_spent: number;
  items_bought: number;
  first_order_at: string;
  last_order_at: string;
  avg_order_value: number;
  notes: string | null;
  tags: string[] | null;
  loyalty_override: string | null;
  has_account: boolean;
  user_ids: string[] | null;
  saved_address: SavedAddress | null;
  last_ip: string | null;
  ip_count: number;
  last_city: string | null;
  last_country: string | null;
  device_count: number;
  risk_score: number;
  risk_level: string | null;
  delivered_count: number;
  cancelled_count: number;
  pending_count: number;
  newsletter: boolean;
  shared_ip_users: number;
  archived_orders: number;
};

type AdminSharedIpPeerRpcRow = {
  ip_address: string;
  peer_email: string;
};

export async function assertCustomerAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  mode: "read" | "write" = "write",
) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "customers",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

type AdminCustomerSummaryRpcClient = {
  rpc: (fn: string) => Promise<{
    data: AdminCustomerSummaryRpcRow[] | null;
    error: { message: string } | null;
  }>;
};

export async function adminListCustomersServer(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<CustomerRow[]> {
  await assertCustomerAdmin(supabase, userId, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const [{ data: rpcRows, error: rpcErr }, { data: loyaltyRow }] = await Promise.all([
    (supabaseAdmin as unknown as AdminCustomerSummaryRpcClient).rpc("admin_customers_summary"),
    supabaseAdmin.from("site_settings").select("value").eq("key", "loyalty").maybeSingle(),
  ]);
  if (rpcErr) throw new Error(rpcErr.message);

  const tiers: LoyaltyThresholds = {
    ...DEFAULT_LOYALTY,
    ...((loyaltyRow?.value as Partial<LoyaltyThresholds> | null) ?? {}),
  };

  const rows: CustomerRow[] = (rpcRows ?? []).map((r) => {
    const orderCount = Number(r.order_count ?? 0);
    const totalSpent = Number(r.total_spent ?? 0);
    const override = r.loyalty_override as CustomerRow["loyalty"] | null;
    return {
      email: r.email ?? "",
      name: r.name ?? "",
      phone: r.phone ?? "",
      address: r.address ?? "",
      username: r.username ?? null,
      orderCount,
      totalSpent,
      itemsBought: Number(r.items_bought ?? 0),
      firstOrderAt: r.first_order_at,
      lastOrderAt: r.last_order_at,
      avgOrderValue: Number(r.avg_order_value ?? 0),
      loyalty: override ?? loyaltyTier(orderCount, totalSpent, tiers),
      notes: r.notes ?? undefined,
      tags: r.tags ?? undefined,
      hasAccount: Boolean(r.has_account),
      userIds: r.user_ids ?? [],
      savedAddress: r.saved_address ?? null,
      lastIp: r.last_ip ?? null,
      ipCount: Number(r.ip_count ?? 0),
      lastCity: r.last_city ?? null,
      lastCountry: r.last_country ?? null,
      deviceCount: Number(r.device_count ?? 0),
      riskScore: Number(r.risk_score ?? 0),
      riskLevel: r.risk_level ?? null,
      deliveredCount: Number(r.delivered_count ?? 0),
      cancelledCount: Number(r.cancelled_count ?? 0),
      pendingCount: Number(r.pending_count ?? 0),
      newsletter: Boolean(r.newsletter),
      sharedIpUsers: Number(r.shared_ip_users ?? 0),
      archivedOrders: Number(r.archived_orders ?? 0),
    };
  });

  rows.sort((a, b) => b.totalSpent - a.totalSpent);
  return rows;
}

export async function adminGetCustomerDetailServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { email?: string; phone?: string },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  await assertCustomerAdmin(supabase, userId, "read");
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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const list: any[] = [
    ...(orders ?? []).map((o) => ({ ...o, deleted: false })),
    ...(archivedOrders ?? []).map((a) => ({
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
  ].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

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
    const { data: shared } = await (
      supabaseAdmin as unknown as {
        rpc: (
          fn: string,
          args: { _ips: string[]; _self_email: string },
        ) => Promise<{ data: AdminSharedIpPeerRpcRow[] | null }>;
      }
    ).rpc("admin_shared_ip_peers", {
      _ips: ips.map((i) => i.ip),
      _self_email: data.email ?? "",
    });
    for (const row of shared ?? []) {
      if (!row.peer_email || !row.ip_address) continue;
      const target = ipMap.get(row.ip_address);
      if (target && !target.sharedWith.includes(row.peer_email)) {
        target.sharedWith.push(row.peer_email);
      }
    }
  }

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
    const row = (p ?? [])[0];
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

  const paymentMix = new Map<string, number>();
  const addresses = new Map<string, { address: string; district: string | null; uses: number }>();
  for (const o of list) {
    paymentMix.set(o.payment_method, (paymentMix.get(o.payment_method) ?? 0) + 1);
    const key = `${o.address}|${o.district ?? ""}`;
    const cur = addresses.get(key);
    if (cur) cur.uses += 1;
    else addresses.set(key, { address: o.address, district: o.district ?? null, uses: 1 });
  }

  const fingerprints = [...deviceMap.keys()];
  let deviceSignals: unknown[] = [];
  if (fingerprints.length) {
    const { data: sig } = await supabaseAdmin
      .from("device_signals" as never)
      .select(
        "fingerprint, browser, os, device_type, screen, platform, languages, gpu_renderer, bot_suspected, hits, orders_count, abuse_score, last_ip, last_city, last_country, first_seen, last_seen",
      )
      .in("fingerprint", fingerprints);
    deviceSignals = sig ?? [];
  }

  const flagValues = [
    ...(data.email ? [data.email.toLowerCase()] : []),
    ...(data.phone ? [data.phone] : []),
    ...ips.map((i) => i.ip),
    ...fingerprints,
  ];
  let flags: unknown[] = [];
  if (flagValues.length) {
    const { data: f } = await supabaseAdmin
      .from("identity_flags" as never)
      .select("id, kind, value, reason, severity, active, hits, last_hit_at, created_at")
      .in("value", flagValues)
      .order("created_at", { ascending: false });
    flags = f ?? [];
  }

  const orderIds = list.map((o) => o.id);
  let returnedCount = 0;
  if (orderIds.length) {
    const { count } = await supabaseAdmin
      .from("return_requests" as never)
      .select("id", { count: "exact", head: true })
      .in("order_id", orderIds);
    returnedCount = count ?? 0;
  }

  const auditKeys = [
    ...(data.email ? [data.email.toLowerCase(), data.email] : []),
    ...(data.phone ? [data.phone] : []),
    ...orderIds,
  ];
  let audit: unknown[] = [];
  if (auditKeys.length) {
    const { data: a } = await supabaseAdmin
      .from("admin_activity_log" as never)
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
}

export async function adminGetCustomerOrdersServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { email?: string; phone?: string },
) {
  await assertCustomerAdmin(supabase, userId, "read");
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
}

export async function adminUpdateCustomerProfileServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: {
    email: string;
    notes?: string | null;
    manual_tags?: string[];
    loyalty_override?: "new" | "returning" | "frequent" | "vip" | null;
  },
) {
  await assertCustomerAdmin(supabase, userId, "write");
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
}

export async function adminDeleteCustomerServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { email?: string | null; phone?: string | null },
) {
  await assertCustomerAdmin(supabase, userId, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let q = supabaseAdmin.from("orders").select("id, total_bdt");
  if (data.email) q = q.ilike("email", data.email);
  else if (data.phone) q = q.eq("phone", data.phone);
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
    user_id: userId,
    action: "delete_customer",
    entity: "customer",
    entity_id: data.email || data.phone || null,
    meta: { orders_deleted: ids.length, total_spent: totalSpent },
  });

  return { ok: true, ordersDeleted: ids.length, totalSpent };
}
