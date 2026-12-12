/**
 * Server-only admin analytics, product catalog mutations, order status/edit/delete
 * workflows, and CSV import/export invoked by `src/lib/admin.functions.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";

export type AdminProductInput = {
  id?: string;
  slug: string;
  name: string;
  description: string;
  category?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  price_bdt: number;
  compare_at_price_bdt?: number | null;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  featured: boolean;
  active: boolean;
  allows_custom_design?: boolean;
  returnable?: boolean;
  ip_review_needed?: boolean;
  images: string[];
  imagePaths?: (string | null)[];
  variants: Array<{ size: string; color: string; stock: number }>;
};

const csvProductSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).default(""),
  category: z.string().trim().max(80).nullable().optional(),
  price_bdt: z.number().int().min(0).max(1000000),
  compare_at_price_bdt: z.number().int().min(0).max(1000000).optional().nullable(),
  sale_starts_at: z.string().optional().nullable(),
  sale_ends_at: z.string().optional().nullable(),
  featured: z.boolean(),
  active: z.boolean(),
  allows_custom_design: z.boolean().optional().default(false),
  returnable: z.boolean().optional().default(true),
  images: z.array(z.string().url()).max(5),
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

export async function assertAdminAccess(
  supabase: SupabaseClient<Database>,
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

export async function checkIsAdminServer(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("is_staff", { _user_id: userId });
  if (error) return { isAdmin: false };
  return { isAdmin: !!data };
}

export async function adminStatsServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  days: number,
) {
  await assertAdminAccess(supabase, userId, "dashboard", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const now = Date.now();
  const windowMs = days * 86400000;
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

  const revenue = (revAgg.data ?? []).reduce((s, r) => s + r.total_bdt, 0);
  const windowRevenue = (windowOrders.data ?? []).reduce((s, r) => s + r.total_bdt, 0);
  const prevRevenue = (prevOrders.data ?? []).reduce((s, r) => s + r.total_bdt, 0);
  const prevOrdersCount = (prevOrders.data ?? []).length;

  const daily = new Map<
    string,
    { orders: number; revenue: number; prevOrders: number; prevRevenue: number }
  >();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
    daily.set(d, { orders: 0, revenue: 0, prevOrders: 0, prevRevenue: 0 });
  }
  for (const o of windowOrders.data ?? []) {
    const d = new Date(o.created_at).toISOString().slice(0, 10);
    const cur = daily.get(d);
    if (cur) {
      cur.orders += 1;
      cur.revenue += o.total_bdt;
    }
  }
  for (const o of prevOrders.data ?? []) {
    const shifted = new Date(new Date(o.created_at).getTime() + windowMs)
      .toISOString()
      .slice(0, 10);
    const cur = daily.get(shifted);
    if (cur) {
      cur.prevOrders += 1;
      cur.prevRevenue += o.total_bdt;
    }
  }

  const statusCounts: Record<string, number> = {
    pending: 0,
    confirmed: 0,
    shipped: 0,
    delivered: 0,
  };
  for (const o of windowOrders.data ?? []) {
    const s = String(o.status ?? "");
    if (s in statusCounts) statusCounts[s] += 1;
  }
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

  const byEmail = new Map<string, number>();
  for (const o of allOrdersForLoyalty.data ?? []) {
    const e = String(o.email ?? "").toLowerCase();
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
    windowDays: days,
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
      .filter((v) => (v.products as { active?: boolean } | null)?.active)
      .map((v) => {
        const prod = v.products as { id?: string; name?: string; slug?: string } | null;
        return {
          product_id: prod?.id,
          name: prod?.name,
          slug: prod?.slug,
          size: v.size,
          stock: v.stock,
        };
      }),
  };
}

export async function adminListProductsServer(supabase: SupabaseClient<Database>, userId: string) {
  await assertAdminAccess(supabase, userId, "products", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("products")
    .select(
      "id, slug, name, description, category, seo_title, seo_description, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, featured, active, allows_custom_design, returnable, ip_review_needed, product_images(url, storage_path, sort_order), product_variants(id, size, color, stock)",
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
        (p.product_images ?? []).sort((a, b) => a.sort_order - b.sort_order)[0]?.url ?? null,
      totalStock,
      saleStatus,
      discountPct,
    };
  });
}

function dedupeVariants(
  variants: Array<{ size: string; color?: string; stock: number }>,
  productId: string,
) {
  const seen = new Set<string>();
  return variants
    .filter((v) => {
      const key = `${v.size}::${v.color ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((v) => ({
      product_id: productId,
      size: v.size,
      color: v.color ?? "",
      stock: v.stock,
    }));
}

export async function adminUpsertProductServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: AdminProductInput,
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const productPayload = {
    slug: data.slug,
    name: data.name,
    description: data.description,
    category: data.category?.trim() ? data.category.trim() : null,
    seo_title: data.seo_title?.trim() ? data.seo_title.trim() : null,
    seo_description: data.seo_description?.trim() ? data.seo_description.trim() : null,
    price_bdt: data.price_bdt,
    compare_at_price_bdt:
      data.compare_at_price_bdt && data.compare_at_price_bdt > 0 ? data.compare_at_price_bdt : null,
    sale_starts_at: data.sale_starts_at || null,
    sale_ends_at: data.sale_ends_at || null,
    featured: data.featured,
    active: data.active,
    allows_custom_design: !!data.allows_custom_design,
    returnable: data.returnable !== false,
    ip_review_needed: Boolean(data.ip_review_needed),
  };

  let productId = data.id;
  if (productId) {
    const { error } = await supabaseAdmin
      .from("products")
      .update(productPayload as never)
      .eq("id", productId);
    if (error) throw new Error(error.message);
  } else {
    const { data: created, error } = await supabaseAdmin
      .from("products")
      .insert(productPayload as never)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    productId = created.id;
  }

  const { data: prevRows } = await supabaseAdmin
    .from("product_images")
    .select("url, storage_path")
    .eq("product_id", productId);
  const submitted = new Set(data.images);
  const paths = (prevRows ?? [])
    .filter((r) => !submitted.has(r.url))
    .map((r) => r.storage_path)
    .filter((p): p is string => !!p);
  if (paths.length) {
    const { getStorage } = await import("@/lib/storage/r2.server");
    (await getStorage()).delete(paths).catch(() => {});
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
  await supabaseAdmin.from("product_variants").insert(dedupeVariants(data.variants, productId));
  return { id: productId };
}

export async function adminDeleteProductServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  id: string,
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: imgs } = await supabaseAdmin
    .from("product_images")
    .select("storage_path")
    .eq("product_id", id);
  const paths = (imgs ?? []).map((r) => r.storage_path).filter((p): p is string => !!p);
  if (paths.length) {
    const { getStorage } = await import("@/lib/storage/r2.server");
    (await getStorage()).delete(paths).catch(() => {});
  }

  const { error } = await supabaseAdmin.from("products").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function adminBulkUpdateProductsServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  ids: string[],
  patchInput: { active?: boolean; featured?: boolean },
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const patch: { active?: boolean; featured?: boolean } = {};
  if (patchInput.active !== undefined) patch.active = patchInput.active;
  if (patchInput.featured !== undefined) patch.featured = patchInput.featured;

  const { data: rows, error } = await supabaseAdmin
    .from("products")
    .update(patch)
    .in("id", ids)
    .select("id");
  if (error) throw new Error(error.message);

  const { logAdminActivity } = await import("@/lib/admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "products.bulk_update",
    entity: "products",
    entity_id: null,
    meta: { count: rows?.length ?? 0, patch },
  }).catch(() => {});

  return { updated: rows?.length ?? 0 };
}

export async function adminBulkApplyDiscountServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  input: {
    ids: string[];
    mode: "apply" | "clear";
    discount_percent?: number;
    sale_starts_at?: string | null;
    sale_ends_at?: string | null;
    restore_original_price?: boolean;
  },
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { computeBulkDiscountUpdate } = await import("@/lib/pricing");

  const { data: products, error: fetchErr } = await supabaseAdmin
    .from("products")
    .select("id, price_bdt, compare_at_price_bdt")
    .in("id", input.ids);
  if (fetchErr) throw new Error(fetchErr.message);

  let updatedCount = 0;

  if (input.mode === "apply") {
    const pct = input.discount_percent;
    if (pct == null || pct < 1 || pct > 90) {
      throw new Error("Discount percentage must be between 1 and 90.");
    }
    const startsIso = input.sale_starts_at ? new Date(input.sale_starts_at).toISOString() : null;
    const endsIso = input.sale_ends_at ? new Date(input.sale_ends_at).toISOString() : null;
    if (startsIso && endsIso && Date.parse(endsIso) <= Date.parse(startsIso)) {
      throw new Error("Sale end time must be after sale start time.");
    }

    await Promise.all(
      (products ?? []).map(async (row) => {
        const next = computeBulkDiscountUpdate(
          {
            price_bdt: Number(row.price_bdt),
            compare_at_price_bdt:
              row.compare_at_price_bdt != null ? Number(row.compare_at_price_bdt) : null,
          },
          pct,
        );
        const { error: upErr } = await supabaseAdmin
          .from("products")
          .update({
            price_bdt: next.price_bdt,
            compare_at_price_bdt: next.compare_at_price_bdt,
            sale_starts_at: startsIso,
            sale_ends_at: endsIso,
          })
          .eq("id", row.id);
        if (upErr) throw new Error(upErr.message);
        updatedCount += 1;
      }),
    );
  } else {
    if (input.restore_original_price) {
      await Promise.all(
        (products ?? []).map(async (row) => {
          const cmp =
            row.compare_at_price_bdt != null ? Number(row.compare_at_price_bdt) : null;
          const restoredPrice =
            cmp !== null && cmp > Number(row.price_bdt) ? cmp : Number(row.price_bdt);
          const { error: upErr } = await supabaseAdmin
            .from("products")
            .update({
              price_bdt: restoredPrice,
              compare_at_price_bdt: null,
              sale_starts_at: null,
              sale_ends_at: null,
            })
            .eq("id", row.id);
          if (upErr) throw new Error(upErr.message);
          updatedCount += 1;
        }),
      );
    } else {
      const { data: clearedRows, error: clearErr } = await supabaseAdmin
        .from("products")
        .update({
          compare_at_price_bdt: null,
          sale_starts_at: null,
          sale_ends_at: null,
        })
        .in("id", input.ids)
        .select("id");
      if (clearErr) throw new Error(clearErr.message);
      updatedCount = clearedRows?.length ?? 0;
    }
  }

  const { logAdminActivity } = await import("@/lib/admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "products.bulk_discount",
    entity: "products",
    entity_id: null,
    meta: {
      mode: input.mode,
      count: updatedCount,
      discount_percent: input.discount_percent ?? null,
      sale_starts_at: input.sale_starts_at ?? null,
      sale_ends_at: input.sale_ends_at ?? null,
      restore_original_price: Boolean(input.restore_original_price),
    },
  }).catch(() => {});

  return { updated: updatedCount };
}

export async function adminQuickUpdateProductStockServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { productId: string; variantId?: string; delta?: number; newStock?: number },
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let q = supabaseAdmin
    .from("product_variants")
    .select("id, size, color, stock")
    .eq("product_id", data.productId);
  if (data.variantId) q = q.eq("id", data.variantId);
  const { data: variants, error } = await q;
  if (error) throw new Error(error.message);
  if (!variants || variants.length === 0) throw new Error("No variants found for product");

  const target = variants[0];
  let updatedStock = target.stock;
  if (data.newStock !== undefined) updatedStock = data.newStock;
  else if (data.delta !== undefined) updatedStock = Math.max(0, target.stock + data.delta);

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
      created_by: userId,
    });
  } catch {
    // best-effort ledger write
  }

  return { ok: true, variantId: target.id, newStock: updatedStock };
}

export async function adminQuickUpdateProductPriceServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { productId: string; price_bdt: number; compare_at_price_bdt?: number | null },
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const patch: { price_bdt: number; compare_at_price_bdt?: number | null } = {
    price_bdt: data.price_bdt,
  };
  if (data.compare_at_price_bdt !== undefined) {
    patch.compare_at_price_bdt = data.compare_at_price_bdt;
  }
  const { error } = await supabaseAdmin.from("products").update(patch).eq("id", data.productId);
  if (error) throw new Error(error.message);
  return { ok: true, price_bdt: data.price_bdt };
}

export async function adminListOrdersServer(supabase: SupabaseClient<Database>, userId: string) {
  await assertAdminAccess(supabase, userId, "orders", "read");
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
}

type CustomerHistoryOrder = {
  id: string;
  order_number: string;
  total_bdt: number;
  status: string;
  payment_status: string | null;
  created_at: string;
};

export async function adminGetOrderServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  id: string,
) {
  await assertAdminAccess(supabase, userId, "orders", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: order, error } = await supabaseAdmin
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!order) return null;
  let history: CustomerHistoryOrder[] = [];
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
    history = (hist ?? []) as CustomerHistoryOrder[];
  }
  return { ...order, customer_history: history };
}

async function emitOrderStatusSideEffects(opts: {
  orderId: string;
  userId: string;
  beforeStatus: string;
  newStatus: string;
  orderNumber: string;
  customerName: string;
  email: string | null;
  totalBdt: number;
  triggeredBy: string;
}) {
  if (opts.beforeStatus === opts.newStatus) return;

  const { syncStockForStatusChange } = await import("./order-stock.server");
  await syncStockForStatusChange(opts.orderId, opts.beforeStatus, opts.newStatus, opts.orderNumber);

  if (opts.email && ["confirmed", "shipped", "delivered", "cancelled"].includes(opts.newStatus)) {
    try {
      const { sendEmail, tplOrderStatus, statusToEvent } = await import("./email.server");
      const t = await tplOrderStatus({
        order_number: opts.orderNumber,
        customer_name: opts.customerName,
        status: opts.newStatus as "confirmed" | "shipped" | "delivered" | "cancelled",
      });
      const evt = statusToEvent(opts.newStatus)!;
      await sendEmail({
        to: opts.email,
        subject: t.subject,
        html: t.html,
        event: evt,
        order_id: opts.orderId,
        triggered_by: opts.triggeredBy,
      });
    } catch (e) {
      console.warn("[order] status email skipped:", (e as Error).message);
    }
  }

  if (opts.newStatus === "cancelled") {
    try {
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "business",
        event_type: "order.cancelled",
        title: `Order cancelled · ${opts.orderNumber}`,
        body: `${opts.customerName ?? "Customer"} · ৳${opts.totalBdt ?? 0}`,
        url: `/admin/orders/${opts.orderId}`,
        tag: `cancel:${opts.orderNumber}`,
        meta: {
          order_id: opts.orderId,
          order_number: opts.orderNumber,
          actor_user_id: opts.userId,
        },
      });
    } catch (e) {
      console.warn("[order] cancel push skipped:", (e as Error).message);
    }
  }
}

export async function adminUpdateOrderStatusServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { id: string; status: "pending" | "confirmed" | "shipped" | "delivered" | "cancelled" },
) {
  await assertAdminAccess(supabase, userId, "orders", "write");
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

  if (before && before.status !== data.status) {
    await emitOrderStatusSideEffects({
      orderId: data.id,
      userId,
      beforeStatus: before.status,
      newStatus: data.status,
      orderNumber: before.order_number,
      customerName: before.customer_name,
      email: before.email,
      totalBdt: before.total_bdt,
      triggeredBy: "admin_status_change",
    });

    try {
      const { recordOrderTimelineAndNotify } = await import("./customer-notifications.server");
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
          event_type: evt as "confirmed" | "shipped" | "delivered" | "cancelled" | "order_received",
          actor_user_id: userId,
        });
      }
    } catch (e) {
      console.warn("[customer-notify] status change failed:", (e as Error).message);
    }
  }
  return { ok: true };
}

export async function adminBulkUpdateOrderStatusServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: { ids: string[]; status: "pending" | "confirmed" | "shipped" | "delivered" | "cancelled" },
) {
  await assertAdminAccess(supabase, userId, "orders", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: rows, error: fetchErr } = await supabaseAdmin
    .from("orders")
    .select("id, status, order_number")
    .in("id", data.ids);
  if (fetchErr) throw new Error(fetchErr.message);
  if (!rows || rows.length === 0) return { ok: true, updated: 0 };

  const { error: updateErr } = await supabaseAdmin
    .from("orders")
    .update({ status: data.status })
    .in("id", data.ids);
  if (updateErr) throw new Error(updateErr.message);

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
    user_id: userId,
    action: "orders.bulk_status_update",
    entity: "orders",
    meta: { count: rows.length, status: data.status },
  }).catch(() => {});

  return { ok: true, updated: rows.length };
}

export async function adminUpdateOrderServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  data: {
    id: string;
    status?: "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";
    payment_status?: "pending" | "verified" | "rejected" | "refunded";
    transaction_number?: string | null;
    internal_notes?: string | null;
  },
) {
  await assertAdminAccess(supabase, userId, "orders", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const patch: Database["public"]["Tables"]["orders"]["Update"] = {};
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
    await emitOrderStatusSideEffects({
      orderId: data.id,
      userId,
      beforeStatus: before.status,
      newStatus: data.status,
      orderNumber: before.order_number,
      customerName: before.customer_name,
      email: before.email,
      totalBdt: before.total_bdt,
      triggeredBy: "admin_edit_order",
    });
  }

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
          actor_user_id: userId,
        },
      });
    } catch (e) {
      console.warn("[order] refund push skipped:", (e as Error).message);
    }
  }
  return { ok: true };
}

export async function adminDeleteOrderServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  id: string,
) {
  await assertAdminAccess(supabase, userId, "orders", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: existing } = await supabaseAdmin
    .from("orders")
    .select(
      "id, order_number, customer_name, email, phone, address, district, total_bdt, status, payment_status, payment_method, user_id, ip_address, city, country, device_fingerprint, risk_score, risk_level, created_at, order_items(qty)",
    )
    .eq("id", id)
    .maybeSingle();

  if (existing) {
    const { archiveOrderForCustomerHistory } = await import("./customer-archive.server");
    await archiveOrderForCustomerHistory(existing as never, userId);
  }

  const { error } = await supabaseAdmin.from("orders").delete().eq("id", id);
  if (error) throw new Error(error.message);

  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "delete_order",
    entity: "order",
    entity_id: id,
    meta: (existing as Record<string, unknown> | null) ?? null,
  });

  try {
    const { sendNotification } = await import("./notifications.server");
    await sendNotification({
      category: "business",
      event_type: "order.deleted",
      title: `Order deleted · ${existing?.order_number ?? id}`,
      body: `${existing?.customer_name ?? "Customer"} · ৳${existing?.total_bdt ?? 0}`,
      url: `/admin/orders`,
      tag: `delete:${existing?.order_number ?? id}`,
      meta: {
        order_id: id,
        order_number: existing?.order_number,
        actor_user_id: userId,
      },
    });
  } catch (e) {
    console.warn("[order] delete push skipped:", (e as Error).message);
  }
  return { ok: true };
}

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
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
    } else if (c === '"') inQ = true;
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
  if (field.length || cur.length) {
    cur.push(field);
    rows.push(cur);
  }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0].trim() !== ""));
}

const parseBool = (v: string, dflt = false) => {
  const s = (v ?? "").trim().toLowerCase();
  if (["1", "true", "yes", "y", "t"].includes(s)) return true;
  if (["0", "false", "no", "n", "f"].includes(s)) return false;
  return dflt;
};

const parseInt0 = (v: string) => {
  const n = parseInt((v ?? "").trim(), 10);
  return Number.isFinite(n) ? n : 0;
};

const parseVariants = (cell: string) =>
  (cell || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((t) => {
      const parts = t.split(":");
      return {
        size: (parts[0] ?? "").trim(),
        color: (parts[1] ?? "").trim(),
        stock: parseInt0(parts[2] ?? "0"),
      };
    })
    .filter((v) => v.size.length > 0);

const parseImages = (cell: string) =>
  (cell || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);

export async function exportProductsCsvServer(supabase: SupabaseClient<Database>, userId: string) {
  await assertAdminAccess(supabase, userId, "products", "read");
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
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((i) => i.url)
      .slice(0, 5)
      .join(" | ");
    const variants = (p.product_variants ?? [])
      .map((v) => `${v.size}:${v.color ?? ""}:${v.stock}`)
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
}

export async function importProductsCsvServer(
  supabase: SupabaseClient<Database>,
  userId: string,
  csv: string,
  dryRun: boolean,
) {
  await assertAdminAccess(supabase, userId, "products", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const rows = parseCsv(csv);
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
  let created = 0;
  let updated = 0;
  let errors = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const g = (k: string) => (row[idx(k)] ?? "").trim();
    const slug = g("slug");
    try {
      const parsed = csvProductSchema.parse({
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

      if (dryRun) {
        report.push({ line: r + 1, slug, action: existing ? "update" : "create" });
        continue;
      }

      const productPayload = {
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
          .update(productPayload as never)
          .eq("id", existing.id);
        if (error) throw new Error(error.message);
        productId = existing.id;
        updated++;
      } else {
        const { data: ins, error } = await supabaseAdmin
          .from("products")
          .insert(productPayload as never)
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
      await supabaseAdmin
        .from("product_variants")
        .insert(dedupeVariants(parsed.variants, productId));
      report.push({ line: r + 1, slug, action: existing ? "update" : "create" });
    } catch (e) {
      errors++;
      report.push({
        line: r + 1,
        slug,
        action: "error",
        message: (e as Error)?.message ?? String(e),
      });
    }
  }

  if (!dryRun) {
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "import_products_csv",
      entity: "product",
      entity_id: null,
      meta: { created, updated, errors, rows: rows.length - 1 },
    });
  }
  return { report, created, updated, errors };
}
