/**
 * Server functions for the admin notification bell (mark read, list).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { safeOrTerm } from "./postgrest";

type Category = "access" | "business" | "system";

async function assertAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Read the caller's category prefs (missing rows default to enabled=true).
export const listMyNotificationPrefs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;
    const { data } = await admin
      .from("admin_notification_prefs")
      .select("category, enabled")
      .eq("user_id", context.userId);
    const map: Record<Category, boolean> = { access: true, business: true, system: true };
    for (const row of (data ?? []) as { category: Category; enabled: boolean }[]) {
      map[row.category] = row.enabled;
    }
    return map;
  });

const updateSchema = z.object({
  category: z.enum(["access", "business", "system"]),
  enabled: z.boolean(),
});

export const updateNotificationPref = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;
    const { error } = await admin
      .from("admin_notification_prefs")
      .upsert(
        { user_id: context.userId, category: data.category, enabled: data.enabled },
        { onConflict: "user_id,category" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Notification audit log with rich filters + summary stats.
export const listNotificationsLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        category: z.enum(["access", "business", "system"]).optional(),
        event_type: z.string().trim().max(80).optional(),
        status: z.enum(["delivered", "partial", "failed", "skipped"]).optional(),
        search: z.string().trim().max(120).optional(),
        since_hours: z
          .number()
          .int()
          .min(1)
          .max(24 * 60)
          .optional(),
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).max(10000).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: isStaff } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!isStaff) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;

    const limit = data.limit ?? 100;
    const offset = data.offset ?? 0;
    const sinceIso = data.since_hours
      ? new Date(Date.now() - data.since_hours * 3600_000).toISOString()
      : null;

    const applyFilters = (q: any) => {
      if (data.category) q = q.eq("category", data.category);
      if (data.event_type) q = q.eq("event_type", data.event_type);
      if (sinceIso) q = q.gte("created_at", sinceIso);
      if (data.search) {
        const term = safeOrTerm(data.search);
        if (term) {
          q = q.or(`title.ilike.%${term}%,body.ilike.%${term}%,event_type.ilike.%${term}%`);
        }
      }
      if (data.status === "delivered")
        q = q.eq("skipped", false).gt("delivered_count", 0).eq("failed_count", 0);
      else if (data.status === "partial")
        q = q.eq("skipped", false).gt("delivered_count", 0).gt("failed_count", 0);
      else if (data.status === "failed")
        q = q.eq("skipped", false).eq("delivered_count", 0).gt("failed_count", 0);
      else if (data.status === "skipped") q = q.eq("skipped", true);
      return q;
    };

    const rowsQuery = applyFilters(
      admin
        .from("admin_notifications_log")
        .select(
          "id, category, event_type, title, body, url, target_user_id, delivered_count, failed_count, skipped, meta, created_at",
          { count: "exact" },
        ),
    )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    // Stats window: last 24h ignoring status/search so KPIs are stable.
    const statsSince = new Date(Date.now() - 24 * 3600_000).toISOString();
    let statsQuery = admin
      .from("admin_notifications_log")
      .select("delivered_count, failed_count, skipped, category, event_type")
      .gte("created_at", statsSince);
    if (data.category) statsQuery = statsQuery.eq("category", data.category);

    const [rowsRes, statsRes] = await Promise.all([rowsQuery, statsQuery]);
    if (rowsRes.error) throw new Error(rowsRes.error.message);
    if (statsRes.error) throw new Error(statsRes.error.message);

    const stats = (statsRes.data ?? []).reduce(
      (acc: any, r: any) => {
        acc.total += 1;
        if (r.skipped) acc.skipped += 1;
        else if (r.delivered_count > 0 && r.failed_count === 0) acc.delivered += 1;
        else if (r.delivered_count > 0 && r.failed_count > 0) acc.partial += 1;
        else if (r.delivered_count === 0 && r.failed_count > 0) acc.failed += 1;
        else acc.skipped += 1;
        acc.sent_devices += r.delivered_count ?? 0;
        acc.failed_devices += r.failed_count ?? 0;
        return acc;
      },
      {
        total: 0,
        delivered: 0,
        partial: 0,
        failed: 0,
        skipped: 0,
        sent_devices: 0,
        failed_devices: 0,
      },
    );

    const eventTypeCounts: Record<string, number> = {};
    for (const r of statsRes.data ?? []) {
      const k = (r as any).event_type as string;
      if (!k) continue;
      eventTypeCounts[k] = (eventTypeCounts[k] ?? 0) + 1;
    }
    const eventTypes = Object.entries(eventTypeCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 30)
      .map(([event_type, count]) => ({ event_type, count }));

    return {
      rows: rowsRes.data ?? [],
      total: rowsRes.count ?? 0,
      stats,
      event_types: eventTypes,
      window_hours: 24,
    };
  });

/**
 * Real admin notification feed. Counts and previews:
 *   - New orders (created after lastSeen.orders)
 *   - Pending return requests (created after lastSeen.returns)
 *   - Pending reviews awaiting moderation (created after lastSeen.reviews)
 *
 * "Seen" state lives in the client (localStorage) so no schema change is needed.
 */

const inputSchema = z.object({
  lastSeen: z
    .object({
      orders: z.string().datetime().optional(),
      returns: z.string().datetime().optional(),
      reviews: z.string().datetime().optional(),
    })
    .default({}),
});

async function assertStaff(context: any) {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "orders",
    _mode: "read",
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

const EPOCH = "1970-01-01T00:00:00.000Z";

export const getAdminNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => inputSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const orderSince = data.lastSeen.orders ?? EPOCH;
    const returnSince = data.lastSeen.returns ?? EPOCH;
    const reviewSince = data.lastSeen.reviews ?? EPOCH;

    const [ordersRes, returnsRes, reviewsRes] = await Promise.all([
      supabaseAdmin
        .from("orders")
        .select("id, order_number, customer_name, total_bdt, status, created_at", {
          count: "exact",
        })
        .gt("created_at", orderSince)
        .order("created_at", { ascending: false })
        .limit(5),
      supabaseAdmin
        .from("return_requests")
        .select("id, order_id, reason, status, created_at", { count: "exact" })
        .eq("status", "requested")
        .gt("created_at", returnSince)
        .order("created_at", { ascending: false })
        .limit(5),
      supabaseAdmin
        .from("reviews")
        .select("id, product_id, customer_name, rating, created_at, products(name)", {
          count: "exact",
        })
        .eq("status", "pending")
        .gt("created_at", reviewSince)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    if (ordersRes.error) throw new Error(ordersRes.error.message);
    if (returnsRes.error) throw new Error(returnsRes.error.message);
    if (reviewsRes.error) throw new Error(reviewsRes.error.message);

    return {
      orders: {
        count: ordersRes.count ?? ordersRes.data?.length ?? 0,
        items: (ordersRes.data ?? []).map((o) => ({
          id: o.id,
          order_number: o.order_number,
          customer_name: o.customer_name,
          total_bdt: o.total_bdt,
          status: o.status,
          created_at: o.created_at,
        })),
      },
      returns: {
        count: returnsRes.count ?? returnsRes.data?.length ?? 0,
        items: (returnsRes.data ?? []).map((r) => ({
          id: r.id,
          order_id: r.order_id,
          reason: r.reason,
          created_at: r.created_at,
        })),
      },
      reviews: {
        count: reviewsRes.count ?? reviewsRes.data?.length ?? 0,
        items: (reviewsRes.data ?? []).map((r: any) => ({
          id: r.id,
          product_id: r.product_id,
          product_name: r.products?.name ?? "—",
          customer_name: r.customer_name,
          rating: r.rating,
          created_at: r.created_at,
        })),
      },
      fetched_at: new Date().toISOString(),
    };
  });
