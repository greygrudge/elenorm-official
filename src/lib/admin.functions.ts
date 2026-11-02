/**
 * General admin server functions (dashboard stats, quick actions).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(
  supabase: any,
  userId: string,
  area: string = "orders",
  mode: "read" | "write" = "write",
) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: area,
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Legacy name — returns { isAdmin } but semantically means "any staff role".
// New code should call checkMyCapabilities from authz.functions.ts.
export const checkIsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (error) return { isAdmin: false };
    return { isAdmin: !!data };
  });

export const adminStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { days?: number } | undefined) => ({ days: data?.days ?? 30 }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "dashboard", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = Date.now();
    const windowMs = data.days * 86400000;
    const since = new Date(now - windowMs).toISOString();
    const prevSince = new Date(now - windowMs * 2).toISOString();
    const prevUntil = since;

    const [
      { count: products },
      { count: orders },
      { count: pending },
      revAgg,
      windowOrders,
      prevOrders,
      lowStock,
      allOrdersForLoyalty,
    ] = await Promise.all([
      supabaseAdmin.from("products").select("*", { count: "exact", head: true }),
      supabaseAdmin.from("orders").select("*", { count: "exact", head: true }),
      supabaseAdmin
        .from("orders")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending"),
      supabaseAdmin.from("orders").select("total_bdt").neq("status", "cancelled"),
      supabaseAdmin
        .from("orders")
        .select("total_bdt, created_at, status")
        .gte("created_at", since)
        .neq("status", "cancelled"),
      supabaseAdmin
        .from("orders")
        .select("total_bdt, created_at, status")
        .gte("created_at", prevSince)
        .lt("created_at", prevUntil)
        .neq("status", "cancelled"),
      supabaseAdmin
        .from("product_variants")
        .select("stock, size, products(id, name, slug, active)")
        .lte("stock", 5)
        .order("stock", { ascending: true })
        .limit(20),
      supabaseAdmin
        .from("orders")
        .select("email, total_bdt")
        .neq("status", "cancelled")
        .not("email", "is", null),
    ]);

    const revenue = (revAgg.data ?? []).reduce((s: number, r: any) => s + r.total_bdt, 0);
    const windowRevenue = (windowOrders.data ?? []).reduce(
      (s: number, r: any) => s + r.total_bdt,
      0,
    );
    const prevRevenue = (prevOrders.data ?? []).reduce((s: number, r: any) => s + r.total_bdt, 0);
    const prevOrdersCount = (prevOrders.data ?? []).length;

    // Daily series — current window and previous, aligned by day-index for comparison charts.
    const daily = new Map<
      string,
      { orders: number; revenue: number; prevOrders: number; prevRevenue: number }
    >();
    for (let i = data.days - 1; i >= 0; i--) {
      const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
      daily.set(d, { orders: 0, revenue: 0, prevOrders: 0, prevRevenue: 0 });
    }
    for (const o of windowOrders.data ?? []) {
      const d = new Date(o.created_at as string).toISOString().slice(0, 10);
      const cur = daily.get(d);
      if (cur) {
        cur.orders += 1;
        cur.revenue += o.total_bdt as number;
      }
    }
    // Map prev-period orders forward by exactly `windowMs` so they align to the same day-of-window.
    for (const o of prevOrders.data ?? []) {
      const shifted = new Date(new Date(o.created_at as string).getTime() + windowMs)
        .toISOString()
        .slice(0, 10);
      const cur = daily.get(shifted);
      if (cur) {
        cur.prevOrders += 1;
        cur.prevRevenue += o.total_bdt as number;
      }
    }

    // Order-status funnel from the current window (real data — no view/cart events tracked).
    const statusCounts: Record<string, number> = {
      pending: 0,
      confirmed: 0,
      shipped: 0,
      delivered: 0,
    };
    for (const o of windowOrders.data ?? []) {
      const s = (o.status as string) ?? "";
      if (s in statusCounts) statusCounts[s] += 1;
    }
    // Cumulative funnel (an order that's shipped has passed confirmed, etc.)
    const statusFunnel = [
      {
        stage: "Pending",
        count:
          statusCounts.pending +
          statusCounts.confirmed +
          statusCounts.shipped +
          statusCounts.delivered,
      },
      {
        stage: "Confirmed",
        count: statusCounts.confirmed + statusCounts.shipped + statusCounts.delivered,
      },
      { stage: "Shipped", count: statusCounts.shipped + statusCounts.delivered },
      { stage: "Delivered", count: statusCounts.delivered },
    ];

    // Loyalty tiers by lifetime order count per customer email.
    const byEmail = new Map<string, number>();
    for (const o of allOrdersForLoyalty.data ?? []) {
      const e = String((o as any).email ?? "").toLowerCase();
      if (!e) continue;
      byEmail.set(e, (byEmail.get(e) ?? 0) + 1);
    }
    const loyalty = { new: 0, returning: 0, frequent: 0, vip: 0 };
    for (const n of byEmail.values()) {
      if (n >= 10) loyalty.vip += 1;
      else if (n >= 4) loyalty.frequent += 1;
      else if (n >= 2) loyalty.returning += 1;
      else loyalty.new += 1;
    }

    return {
      products: products ?? 0,
      orders: orders ?? 0,
      pending: pending ?? 0,
      revenue,
      windowDays: data.days,
      windowOrders: (windowOrders.data ?? []).length,
      windowRevenue,
      prevOrders: prevOrdersCount,
      prevRevenue,
      series: Array.from(daily, ([date, v]) => ({ date, ...v })),
      statusFunnel,
      funnelNote:
        "Funnel is based on order status (Pending → Delivered). Page-view and add-to-cart events are not tracked yet.",
      loyalty,
      lowStock: (lowStock.data ?? [])
        .filter((v: any) => v.products?.active)
        .map((v: any) => ({
          product_id: v.products?.id,
          name: v.products?.name,
          slug: v.products?.slug,
          size: v.size,
          stock: v.stock,
        })),
    };
  });

export const adminListProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("products")
      .select(
        "id, slug, name, description, category, seo_title, seo_description, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, featured, active, allows_custom_design, returnable, product_images(url, storage_path, sort_order), product_variants(id, size, color, stock)",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const now = Date.now();
    return (data ?? []).map((p) => {
      const totalStock = (p.product_variants ?? []).reduce((s, v) => s + v.stock, 0);
      let saleStatus: "none" | "active" | "scheduled" | "expired" = "none";
      if (p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt) {
        const startsAt = p.sale_starts_at ? new Date(p.sale_starts_at).getTime() : null;
        const endsAt = p.sale_ends_at ? new Date(p.sale_ends_at).getTime() : null;
        if (startsAt && startsAt > now) saleStatus = "scheduled";
        else if (endsAt && endsAt < now) saleStatus = "expired";
        else saleStatus = "active";
      }
      const discountPct =
        p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt
          ? Math.round(((p.compare_at_price_bdt - p.price_bdt) / p.compare_at_price_bdt) * 100)
          : null;
      return {
        ...p,
        thumbnail:
          (p.product_images ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order)[0]?.url ??
          null,
        totalStock,
        saleStatus,
        discountPct,
      };
    });
  });

const productSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).default(""),
  category: z.string().trim().max(80).nullable().optional(),
  seo_title: z.string().trim().max(120).nullable().optional(),
  seo_description: z.string().trim().max(300).nullable().optional(),
  price_bdt: z.number().int().min(0).max(1000000),
  compare_at_price_bdt: z.number().int().min(0).max(1000000).optional().nullable(),
  sale_starts_at: z.string().optional().nullable(),
  sale_ends_at: z.string().optional().nullable(),
  featured: z.boolean(),
  active: z.boolean(),
  allows_custom_design: z.boolean().optional().default(false),
  returnable: z.boolean().optional().default(true),

  images: z.array(z.string().url()).max(5),
  imagePaths: z.array(z.string().nullable()).max(5).optional(),
  variants: z
    .array(
      z.object({
        size: z.string().trim().min(1).max(40),
        color: z.string().trim().max(40).default(""),
        stock: z.number().int().min(0).max(10000),
      }),
    )
    .min(1)
    .max(200),
});

export const adminUpsertProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => productSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const productPayload: any = {
      slug: data.slug,
      name: data.name,
      description: data.description,
      category: data.category?.trim() ? data.category.trim() : null,
      seo_title: data.seo_title?.trim() ? data.seo_title.trim() : null,
      seo_description: data.seo_description?.trim() ? data.seo_description.trim() : null,
      price_bdt: data.price_bdt,
      compare_at_price_bdt:
        data.compare_at_price_bdt && data.compare_at_price_bdt > 0
          ? data.compare_at_price_bdt
          : null,
      sale_starts_at: data.sale_starts_at || null,
      sale_ends_at: data.sale_ends_at || null,
      featured: data.featured,
      active: data.active,
      allows_custom_design: !!data.allows_custom_design,
      returnable: data.returnable !== false,
    };

    let productId = data.id;
    if (productId) {
      const { error } = await supabaseAdmin
        .from("products")
        .update(productPayload)
        .eq("id", productId);
      if (error) throw new Error(error.message);
    } else {
      const { data: created, error } = await supabaseAdmin
        .from("products")
        .insert(productPayload)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      productId = created.id;
    }

    // Diff existing rows vs the incoming URL list. Any URL that is no longer
    // in the submitted set is deleted from Supabase Storage (if we know its
    // storage_path) before we wipe the DB rows.
    const { data: prevRows } = await supabaseAdmin
      .from("product_images")
      .select("url, storage_path")
      .eq("product_id", productId);
    const submitted = new Set(data.images);
    const toDelete = (prevRows ?? []).filter((r: any) => !submitted.has(r.url));
    const paths = toDelete
      .map((r: any) => r.storage_path)
      .filter((p: string | null): p is string => !!p);
    if (paths.length) {
      const { getStorage } = await import("@/lib/storage/r2.server");
      (await getStorage())
        .delete(paths)
        .catch(() => {
          /* best effort */
        });
    }


    await supabaseAdmin.from("product_images").delete().eq("product_id", productId);
    if (data.images.length) {
      const inputPaths = data.imagePaths ?? [];
      await supabaseAdmin.from("product_images").insert(
        data.images.map((url, i) => ({
          product_id: productId!,
          url,
          storage_path: inputPaths[i] ?? null,
          sort_order: i,
        })),
      );
    }

    await supabaseAdmin.from("product_variants").delete().eq("product_id", productId);
    // Deduplicate (size,color) — client shouldn't send dupes but be defensive
    const seen = new Set<string>();
    const uniqueVariants = data.variants.filter((v) => {
      const key = `${v.size}::${v.color ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    await supabaseAdmin.from("product_variants").insert(
      uniqueVariants.map((v) => ({
        product_id: productId!,
        size: v.size,
        color: v.color ?? "",
        stock: v.stock,
      })),
    );

    return { id: productId };
  });

export const adminDeleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Fetch storage paths so we can delete files from the bucket first.
    const { data: imgs } = await supabaseAdmin
      .from("product_images")
      .select("storage_path")
      .eq("product_id", data.id);
    const paths = (imgs ?? [])
      .map((r: any) => r.storage_path)
      .filter((p: string | null): p is string => !!p);
    if (paths.length) {
      const { getStorage } = await import("@/lib/storage/r2.server");
      (await getStorage())
        .delete(paths)
        .catch(() => {
          /* best effort */
        });
    }


    const { error } = await supabaseAdmin.from("products").delete().eq("id", data.id);

    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Bulk visibility / feature toggle for products.
 * Same permission surface as single-product writes; every run is audit logged.
 */
export const adminBulkUpdateProducts = createServerFn({ method: "POST" })
  .validator((data: { ids: string[]; patch: { active?: boolean; featured?: boolean } }) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(500),
        patch: z
          .object({ active: z.boolean().optional(), featured: z.boolean().optional() })
          .refine((p) => p.active !== undefined || p.featured !== undefined, {
            message: "Nothing to update",
          }),
      })
      .parse(data),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: { active?: boolean; featured?: boolean } = {};
    if (data.patch.active !== undefined) patch.active = data.patch.active;
    if (data.patch.featured !== undefined) patch.featured = data.patch.featured;

    const { data: rows, error } = await supabaseAdmin
      .from("products")
      .update(patch)
      .in("id", data.ids)
      .select("id");
    if (error) throw new Error(error.message);

    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "products.bulk_update",
      entity: "products",
      entity_id: null,
      meta: { count: rows?.length ?? 0, patch },
    }).catch(() => {
      /* audit must never block the action */
    });

    return { updated: rows?.length ?? 0 };
  });

/** Quick inline stock adjustments without a full product form round-trip. */
export const adminQuickUpdateProductStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional(),
        delta: z.number().int().optional(),
        newStock: z.number().int().min(0).max(100000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let q = supabaseAdmin
      .from("product_variants")
      .select("id, size, color, stock")
      .eq("product_id", data.productId);
    if (data.variantId) {
      q = q.eq("id", data.variantId);
    }
    const { data: variants, error } = await q;
    if (error) throw new Error(error.message);
    if (!variants || variants.length === 0) throw new Error("No variants found for product");

    const target = variants[0];
    let updatedStock = target.stock;
    if (data.newStock !== undefined) {
      updatedStock = data.newStock;
    } else if (data.delta !== undefined) {
      updatedStock = Math.max(0, target.stock + data.delta);
    }

    const { error: updateErr } = await supabaseAdmin
      .from("product_variants")
      .update({ stock: updatedStock })
      .eq("id", target.id);
    if (updateErr) throw new Error(updateErr.message);

    try {
      await supabaseAdmin.from("stock_movements").insert({
        product_id: data.productId,
        variant_id: target.id,
        delta: updatedStock - target.stock,
        reason: "admin_quick_adjust",
        created_by: context.userId,
      });
    } catch {
      /* best-effort ledger write */
    }

    return { ok: true, variantId: target.id, newStock: updatedStock };
  });

/** Quick inline price toggle/edit without navigating away. */
export const adminQuickUpdateProductPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        price_bdt: z.number().min(0).max(10000000),
        compare_at_price_bdt: z.number().min(0).max(10000000).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: any = { price_bdt: data.price_bdt };
    if (data.compare_at_price_bdt !== undefined) {
      patch.compare_at_price_bdt = data.compare_at_price_bdt;
    }
    const { error } = await supabaseAdmin
      .from("products")
      .update(patch)
      .eq("id", data.productId);
    if (error) throw new Error(error.message);
    return { ok: true, price_bdt: data.price_bdt };
  });



export const adminListOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, email, phone, area, total_bdt, status, payment_method, payment_status, created_at, order_items(qty)",
      )
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map((o) => ({
      ...o,
      item_count: (o.order_items ?? []).reduce((s, i) => s + i.qty, 0),
    }));
  });

export const adminGetOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("*, order_items(*)")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) return null;
    // History from same email/phone
    let history: any[] = [];
    if (order.email || order.phone) {
      const q = supabaseAdmin
        .from("orders")
        .select("id, order_number, total_bdt, status, payment_status, created_at")
        .order("created_at", { ascending: false })
        .neq("id", order.id)
        .limit(20);
      const { data: hist } = order.email
        ? await q.ilike("email", order.email)
        : await q.eq("phone", order.phone);
      history = hist ?? [];
    }
    return { ...order, customer_history: history };
  });

export const adminUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: before } = await supabaseAdmin
      .from("orders")
      .select("status, order_number, customer_name, email, total_bdt")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await supabaseAdmin
      .from("orders")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    // Keep inventory in step with the status: cancelling returns the units,
    // reinstating takes them back. Idempotent via the stock_movements ledger.
    if (before && before.status !== data.status) {
      const { syncStockForStatusChange } = await import("./order-stock.server");
      await syncStockForStatusChange(data.id, before.status, data.status, before.order_number);
    }
    if (
      before &&
      before.status !== data.status &&
      before.email &&
      ["confirmed", "shipped", "delivered", "cancelled"].includes(data.status)
    ) {
      try {
        const { sendEmail, tplOrderStatus, statusToEvent } = await import("./email.server");
        const t = await tplOrderStatus({
          order_number: before.order_number,
          customer_name: before.customer_name,
          status: data.status as any,
        });
        const evt = statusToEvent(data.status)!;
        await sendEmail({
          to: before.email,
          subject: t.subject,
          html: t.html,
          event: evt,
          order_id: data.id,
          triggered_by: "admin_status_change",
        });
      } catch (e) {
        console.warn("[order] status email skipped:", (e as Error).message);
      }
    }
    // Business push: order cancelled
    if (before && before.status !== data.status && data.status === "cancelled") {
      try {
        const { sendNotification } = await import("./notifications.server");
        await sendNotification({
          category: "business",
          event_type: "order.cancelled",
          title: `Order cancelled · ${before.order_number}`,
          body: `${before.customer_name ?? "Customer"} · ৳${before.total_bdt ?? 0}`,
          url: `/admin/orders/${data.id}`,
          tag: `cancel:${before.order_number}`,
          meta: {
            order_id: data.id,
            order_number: before.order_number,
            actor_user_id: context.userId,
          },
        });
      } catch (e) {
        console.warn("[order] cancel push skipped:", (e as Error).message);
      }
    }
    // Customer-side timeline + notification (in-app + push + email per prefs)
    if (before && before.status !== data.status) {
      try {
        const { recordOrderTimelineAndNotify } = await import(
          "./customer-notifications.server"
        );
        const eventMap: Record<string, string> = {
          confirmed: "confirmed",
          shipped: "shipped",
          delivered: "delivered",
          cancelled: "cancelled",
          pending: "order_received",
        };
        const evt = eventMap[data.status];
        if (evt) {
          await recordOrderTimelineAndNotify({
            order_id: data.id,
            event_type: evt as any,
            actor_user_id: context.userId,
          });
        }
      } catch (e) {
        console.warn("[customer-notify] status change failed:", (e as Error).message);
      }
    }
    return { ok: true };
  });

/** Multi-select bulk status updates for orders. */
export const adminBulkUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows, error: fetchErr } = await supabaseAdmin
      .from("orders")
      .select("id, status, order_number, customer_name, email, total_bdt")
      .in("id", data.ids);

    if (fetchErr) throw new Error(fetchErr.message);
    if (!rows || rows.length === 0) return { ok: true, updated: 0 };

    const { error: updateErr } = await supabaseAdmin
      .from("orders")
      .update({ status: data.status })
      .in("id", data.ids);
    if (updateErr) throw new Error(updateErr.message);

    // Sync inventory stock for transitions
    const { syncStockForStatusChange } = await import("./order-stock.server");
    for (const r of rows) {
      if (r.status !== data.status) {
        try {
          await syncStockForStatusChange(r.id, r.status, data.status, r.order_number);
        } catch (e) {
          console.warn("[order-stock] bulk sync error:", (e as Error).message);
        }
      }
    }

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "orders.bulk_status_update",
      entity: "orders",
      meta: { count: rows.length, status: data.status },
    }).catch(() => {});

    return { ok: true, updated: rows.length };
  });

export const adminUpdateOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]).optional(),
        payment_status: z.enum(["pending", "verified", "rejected", "refunded"]).optional(),
        transaction_number: z.string().trim().max(80).nullable().optional(),
        internal_notes: z.string().trim().max(4000).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: any = {};
    if (data.status !== undefined) patch.status = data.status;
    if (data.payment_status !== undefined) patch.payment_status = data.payment_status;
    if (data.transaction_number !== undefined) patch.transaction_number = data.transaction_number;
    if (data.internal_notes !== undefined) patch.internal_notes = data.internal_notes;
    if (Object.keys(patch).length === 0) return { ok: true };
    const { data: before } = await supabaseAdmin
      .from("orders")
      .select("status, payment_status, order_number, customer_name, email, total_bdt")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await supabaseAdmin.from("orders").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (data.status !== undefined && before && before.status !== data.status) {
      const { syncStockForStatusChange } = await import("./order-stock.server");
      await syncStockForStatusChange(data.id, before.status, data.status, before.order_number);
    }
    if (
      data.status !== undefined &&
      before &&
      before.status !== data.status &&
      before.email &&
      ["confirmed", "shipped", "delivered", "cancelled"].includes(data.status)
    ) {
      try {
        const { sendEmail, tplOrderStatus, statusToEvent } = await import("./email.server");
        const t = await tplOrderStatus({
          order_number: before.order_number,
          customer_name: before.customer_name,
          status: data.status as any,
        });
        const evt = statusToEvent(data.status)!;
        await sendEmail({
          to: before.email,
          subject: t.subject,
          html: t.html,
          event: evt,
          order_id: data.id,
          triggered_by: "admin_edit_order",
        });
      } catch (e) {
        console.warn("[order] status email skipped:", (e as Error).message);
      }
    }
    // Business push: cancellation
    if (data.status === "cancelled" && before && before.status !== "cancelled") {
      try {
        const { sendNotification } = await import("./notifications.server");
        await sendNotification({
          category: "business",
          event_type: "order.cancelled",
          title: `Order cancelled · ${before.order_number}`,
          body: `${before.customer_name ?? "Customer"} · ৳${before.total_bdt ?? 0}`,
          url: `/admin/orders/${data.id}`,
          tag: `cancel:${before.order_number}`,
          meta: {
            order_id: data.id,
            order_number: before.order_number,
            actor_user_id: context.userId,
          },
        });
      } catch (e) {
        console.warn("[order] cancel push skipped:", (e as Error).message);
      }
    }
    // Business push: refund
    if (data.payment_status === "refunded" && before && before.payment_status !== "refunded") {
      try {
        const { sendNotification } = await import("./notifications.server");
        await sendNotification({
          category: "business",
          event_type: "payment.refunded",
          title: `Refund issued · ${before.order_number}`,
          body: `${before.customer_name ?? "Customer"} · ৳${before.total_bdt ?? 0} refunded`,
          url: `/admin/orders/${data.id}`,
          tag: `refund:${before.order_number}`,
          meta: {
            order_id: data.id,
            order_number: before.order_number,
            actor_user_id: context.userId,
          },
        });
      } catch (e) {
        console.warn("[order] refund push skipped:", (e as Error).message);
      }
    }
    return { ok: true };
  });

export const adminDeleteOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "orders", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, email, phone, address, district, total_bdt, status, payment_status, payment_method, user_id, ip_address, city, country, device_fingerprint, risk_score, risk_level, created_at, order_items(qty)",
      )
      .eq("id", data.id)
      .maybeSingle();

    // Preserve the customer record before the order row disappears, so the
    // Customers tab keeps the person, their contact details and their spend.
    if (existing) {
      const { archiveOrderForCustomerHistory } = await import("./customer-archive.server");
      await archiveOrderForCustomerHistory(existing as any, context.userId);
    }

    const { error } = await supabaseAdmin.from("orders").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "delete_order",
      entity: "order",
      entity_id: data.id,
      meta: existing ?? null,
    });
    // Business push: order deleted (destructive — always notify other admins)
    try {
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "business",
        event_type: "order.deleted",
        title: `Order deleted · ${existing?.order_number ?? data.id}`,
        body: `${existing?.customer_name ?? "Customer"} · ৳${existing?.total_bdt ?? 0}`,
        url: `/admin/orders`,
        tag: `delete:${existing?.order_number ?? data.id}`,
        meta: {
          order_id: data.id,
          order_number: existing?.order_number,
          actor_user_id: context.userId,
        },
      });
    } catch (e) {
      console.warn("[order] delete push skipped:", (e as Error).message);
    }
    return { ok: true };
  });

// ---------- CSV export / import ----------

const CSV_HEADERS = [
  "slug",
  "name",
  "category",
  "description",
  "price_bdt",
  "compare_at_price_bdt",
  "sale_starts_at",
  "sale_ends_at",
  "active",
  "featured",
  "returnable",
  "allows_custom_design",
  "images",
  "variants",
] as const;

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function toCsvRow(vals: unknown[]): string {
  return vals.map(csvEscape).join(",");
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQ = false;
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQ) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQ = false;
      } else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ",") {
        cur.push(field);
        field = "";
      } else if (c === "\n") {
        cur.push(field);
        rows.push(cur);
        cur = [];
        field = "";
      } else field += c;
    }
  }
  if (field.length || cur.length) {
    cur.push(field);
    rows.push(cur);
  }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0].trim() !== ""));
}

export const exportProductsCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("products")
      .select(
        "slug, name, description, category, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, active, featured, returnable, allows_custom_design, product_images(url, sort_order), product_variants(size, color, stock)",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const lines: string[] = [toCsvRow([...CSV_HEADERS])];
    for (const p of data ?? []) {
      const images = (p.product_images ?? [])
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((i: any) => i.url)
        .slice(0, 5)
        .join(" | ");
      const variants = (p.product_variants ?? [])
        .map((v: any) => `${v.size}:${v.color ?? ""}:${v.stock}`)
        .join(" | ");
      lines.push(
        toCsvRow([
          p.slug,
          p.name,
          p.category ?? "",
          p.description ?? "",
          p.price_bdt,
          p.compare_at_price_bdt ?? "",
          p.sale_starts_at ?? "",
          p.sale_ends_at ?? "",
          p.active ? "true" : "false",
          p.featured ? "true" : "false",
          p.returnable === false ? "false" : "true",
          p.allows_custom_design ? "true" : "false",
          images,
          variants,
        ]),
      );
    }
    return { csv: lines.join("\n") + "\n", count: (data ?? []).length };
  });

function parseBool(v: string, dflt = false): boolean {
  const s = (v ?? "").trim().toLowerCase();
  if (["1", "true", "yes", "y", "t"].includes(s)) return true;
  if (["0", "false", "no", "n", "f"].includes(s)) return false;
  return dflt;
}
function parseInt0(v: string): number {
  const n = parseInt((v ?? "").trim(), 10);
  return Number.isFinite(n) ? n : 0;
}
function parseVariants(cell: string): { size: string; color: string; stock: number }[] {
  return (cell || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((t) => {
      const parts = t.split(":");
      const size = (parts[0] ?? "").trim();
      const color = (parts[1] ?? "").trim();
      const stock = parseInt0(parts[2] ?? "0");
      return { size, color, stock };
    })
    .filter((v) => v.size.length > 0);
}
function parseImages(cell: string): string[] {
  return (cell || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);
}

export const importProductsCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ csv: z.string().min(1).max(2_000_000), dryRun: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "products", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const rows = parseCsv(data.csv);
    if (rows.length === 0) return { report: [], created: 0, updated: 0, errors: 0 };
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (k: string) => header.indexOf(k);
    const missing = CSV_HEADERS.filter((h) => idx(h) === -1);
    if (missing.length) throw new Error(`CSV missing columns: ${missing.join(", ")}`);

    const report: {
      line: number;
      slug: string;
      action: "create" | "update" | "skip" | "error";
      message?: string;
    }[] = [];
    let created = 0,
      updated = 0,
      errors = 0;

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const g = (k: string) => (row[idx(k)] ?? "").trim();
      const slug = g("slug");
      try {
        const parsed = productSchema.parse({
          slug,
          name: g("name"),
          description: g("description") || "",
          category: g("category") || null,
          price_bdt: parseInt0(g("price_bdt")),
          compare_at_price_bdt: g("compare_at_price_bdt")
            ? parseInt0(g("compare_at_price_bdt"))
            : null,
          sale_starts_at: g("sale_starts_at") || null,
          sale_ends_at: g("sale_ends_at") || null,
          active: parseBool(g("active"), false),
          featured: parseBool(g("featured"), false),
          returnable: parseBool(g("returnable"), true),
          allows_custom_design: parseBool(g("allows_custom_design"), false),
          images: parseImages(g("images")),
          variants: parseVariants(g("variants")),
        });

        const { data: existing } = await supabaseAdmin
          .from("products")
          .select("id")
          .eq("slug", parsed.slug)
          .maybeSingle();

        if (data.dryRun) {
          report.push({ line: r + 1, slug, action: existing ? "update" : "create" });
          continue;
        }

        const productPayload: any = {
          slug: parsed.slug,
          name: parsed.name,
          description: parsed.description,
          category: parsed.category?.trim() ? parsed.category.trim() : null,
          price_bdt: parsed.price_bdt,
          compare_at_price_bdt:
            parsed.compare_at_price_bdt && parsed.compare_at_price_bdt > 0
              ? parsed.compare_at_price_bdt
              : null,
          sale_starts_at: parsed.sale_starts_at || null,
          sale_ends_at: parsed.sale_ends_at || null,
          featured: parsed.featured,
          active: parsed.active,
          allows_custom_design: !!parsed.allows_custom_design,
          returnable: parsed.returnable !== false,
        };

        let productId: string;
        if (existing) {
          const { error } = await supabaseAdmin
            .from("products")
            .update(productPayload)
            .eq("id", existing.id);
          if (error) throw new Error(error.message);
          productId = existing.id;
          updated++;
        } else {
          const { data: ins, error } = await supabaseAdmin
            .from("products")
            .insert(productPayload)
            .select("id")
            .single();
          if (error) throw new Error(error.message);
          productId = ins.id;
          created++;
        }

        await supabaseAdmin.from("product_images").delete().eq("product_id", productId);
        if (parsed.images.length) {
          await supabaseAdmin
            .from("product_images")
            .insert(parsed.images.map((url, i) => ({ product_id: productId, url, sort_order: i })));
        }
        await supabaseAdmin.from("product_variants").delete().eq("product_id", productId);
        const seen = new Set<string>();
        const uniq = parsed.variants.filter((v) => {
          const key = `${v.size}::${v.color ?? ""}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        await supabaseAdmin.from("product_variants").insert(
          uniq.map((v) => ({
            product_id: productId,
            size: v.size,
            color: v.color ?? "",
            stock: v.stock,
          })),
        );

        report.push({ line: r + 1, slug, action: existing ? "update" : "create" });
      } catch (e: any) {
        errors++;
        report.push({ line: r + 1, slug, action: "error", message: e?.message ?? String(e) });
      }
    }

    if (!data.dryRun) {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "import_products_csv",
        entity: "product",
        entity_id: null,
        meta: { created, updated, errors, rows: rows.length - 1 },
      });
    }
    return { report, created, updated, errors };
  });
