/**
 * Operational dashboard server functions.
 *
 * Powers the admin home "today snapshot", action queue, recent orders and
 * best-sellers panels. Read-only: every query is gated behind the caller's
 * `dashboard` read capability, then executed with the privileged client so the
 * counts are store-wide rather than RLS-scoped to the staff member.
 *
 * Server function module — module scope holds only imports and exported
 * server-function declarations.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const adminDashboardOps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { days?: number } | undefined) => ({
    days: Math.min(365, Math.max(1, Math.trunc(data?.days ?? 30))),
  }))
  .handler(async ({ data, context }) => {
    const access = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "dashboard",
      _mode: "read",
    });
    if (access.error) throw new Error(access.error.message);
    if (!access.data) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayISO = startOfToday.toISOString();
    const yesterdayISO = new Date(startOfToday.getTime() - 86400000).toISOString();
    const windowSince = new Date(now - data.days * 86400000).toISOString();

    const [
      todayOrders,
      yesterdayOrders,
      pendingOrders,
      paymentsPending,
      returnsPending,
      reviewsPending,
      supportWaiting,
      openCarts,
      outOfStock,
      recentOrders,
      windowItems,
    ] = await Promise.all([
      supabaseAdmin
        .from("orders")
        .select("total_bdt")
        .gte("created_at", todayISO)
        .neq("status", "cancelled"),
      supabaseAdmin
        .from("orders")
        .select("total_bdt")
        .gte("created_at", yesterdayISO)
        .lt("created_at", todayISO)
        .neq("status", "cancelled"),
      supabaseAdmin
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabaseAdmin
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("payment_status", "pending")
        .neq("status", "cancelled"),
      supabaseAdmin
        .from("return_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabaseAdmin
        .from("reviews")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabaseAdmin
        .from("support_conversations")
        .select("id", { count: "exact", head: true })
        .not("escalated_at", "is", null)
        .is("assigned_to", null)
        .neq("status", "closed"),
      supabaseAdmin
        .from("abandoned_carts")
        .select("id", { count: "exact", head: true })
        .is("recovered_at", null)
        .gte("created_at", new Date(now - 7 * 86400000).toISOString()),
      supabaseAdmin
        .from("product_variants")
        .select("id", { count: "exact", head: true })
        .eq("stock", 0),

      supabaseAdmin
        .from("orders")
        .select("id, order_number, customer_name, total_bdt, status, payment_status, created_at")
        .order("created_at", { ascending: false })
        .limit(8),
      supabaseAdmin
        .from("order_items")
        .select("product_id, name_snapshot, qty, price_snapshot, orders!inner(created_at, status)")
        .gte("orders.created_at", windowSince)
        .neq("orders.status", "cancelled")
        .limit(5000),
    ]);

    const sum = (rows: Array<{ total_bdt: number }> | null) =>
      (rows ?? []).reduce((s, r) => s + (r.total_bdt ?? 0), 0);

    const todayRevenue = sum(todayOrders.data as any);
    const todayCount = (todayOrders.data ?? []).length;
    const yRevenue = sum(yesterdayOrders.data as any);
    const yCount = (yesterdayOrders.data ?? []).length;

    // Best sellers over the selected window, ranked by units sold.
    const byProduct = new Map<string, { name: string; units: number; revenue: number }>();
    for (const row of (windowItems.data ?? []) as any[]) {
      const key = String(row.product_id ?? row.name_snapshot ?? "unknown");
      const entry = byProduct.get(key) ?? {
        name: String(row.name_snapshot ?? "Unknown product"),
        units: 0,
        revenue: 0,
      };
      entry.units += Number(row.qty ?? 0);
      entry.revenue += Number(row.qty ?? 0) * Number(row.price_snapshot ?? 0);
      byProduct.set(key, entry);
    }
    const topProducts = Array.from(byProduct, ([product_id, v]) => ({ product_id, ...v }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 6);

    const unitsSold = Array.from(byProduct.values()).reduce((s, v) => s + v.units, 0);

    return {
      today: {
        orders: todayCount,
        revenue: todayRevenue,
        aov: todayCount ? Math.round(todayRevenue / todayCount) : 0,
        prevOrders: yCount,
        prevRevenue: yRevenue,
      },
      queue: {
        pendingOrders: pendingOrders.count ?? 0,
        paymentsPending: paymentsPending.count ?? 0,
        returnsPending: returnsPending.count ?? 0,
        reviewsPending: reviewsPending.count ?? 0,
        supportWaiting: supportWaiting.count ?? 0,
        openCarts: openCarts.count ?? 0,
        outOfStock: outOfStock.count ?? 0,
      },
      recentOrders: (recentOrders.data ?? []) as Array<{
        id: string;
        order_number: string;
        customer_name: string | null;
        total_bdt: number;
        status: string;
        payment_status: string;
        created_at: string;
      }>,
      topProducts,
      unitsSold,
      windowDays: data.days,
      generatedAt: new Date().toISOString(),
    };
  });
