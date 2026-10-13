/**
 * Manual (in-person / phone) order creation engine.
 *
 * Server-only module (never imported by the browser).
 *
 * Mirrors the storefront checkout path in `orders.functions.ts` (price snapshots,
 * atomic stock decrement via `adjust_variant_stock`, order_items snapshots,
 * audit + admin activity logging) but skips customer-facing guards that make no
 * sense for a counter sale: no rate limiting, no promo requirement, no
 * disposable-email check, and staff may set the delivery fee / discount /
 * payment + order status directly.
 */

export type ManualOrderInput = {
  customer_name: string;
  email?: string | null;
  phone: string;
  address: string;
  area: "dhaka" | "outside";
  district?: string | null;
  postal_code?: string | null;
  payment_method: string;
  payment_status: "pending" | "verified";
  status: "pending" | "confirmed" | "shipped" | "delivered";
  transaction_number?: string | null;
  delivery_fee_bdt: number;
  discount_bdt: number;
  promo_code?: string | null;
  internal_notes?: string | null;
  customer_notes?: string | null;
  allow_backorder: boolean;
  items: { variantId: string; qty: number; price_bdt?: number | null }[];
};

/**
 * Look up a returning customer by phone so staff never re-type an address.
 * Reads the most recent order for that phone number (admin-only path).
 */
export async function lookupManualCustomer(phone: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const digits = phone.replace(/\D/g, "").slice(-11);
  if (digits.length < 6) return null;
  const { data, error } = await supabaseAdmin
    .from("orders")
    .select(
      "customer_name, email, phone, address, area, district, postal_code, created_at, total_bdt",
    )
    .ilike("phone", `%${digits}%`)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error || !data?.length) return null;
  const latest = data[0]!;
  return {
    customer_name: latest.customer_name as string,
    email: (latest.email ?? null) as string | null,
    phone: latest.phone as string,
    address: latest.address as string,
    area: (latest.area ?? "dhaka") as "dhaka" | "outside",
    district: (latest.district ?? null) as string | null,
    postal_code: (latest.postal_code ?? null) as string | null,
    orders_count: data.length,
    lifetime_bdt: data.reduce((s, o: any) => s + (o.total_bdt ?? 0), 0),
    last_order_at: latest.created_at as string,
  };
}

/** Variant search used by the manual-order product picker. */
export async function searchVariantsForManualOrder(q: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let query = supabaseAdmin
    .from("product_variants")
    .select(
      "id, size, color, stock, sku, product_id, products!inner(id, name, price_bdt, active, product_images(url, sort_order))",
    )
    .order("size")
    .limit(60);
  if (q) query = query.ilike("products.name", `%${q}%`);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((v: any) => v.products)
    .map((v: any) => {
      const imgs = (v.products.product_images ?? []).sort(
        (a: any, b: any) => a.sort_order - b.sort_order,
      );
      return {
        variant_id: v.id as string,
        product_id: v.product_id as string,
        name: v.products.name as string,
        size: v.size as string,
        color: (v.color ?? null) as string | null,
        sku: (v.sku ?? null) as string | null,
        stock: v.stock as number,
        price_bdt: v.products.price_bdt as number,
        active: !!v.products.active,
        image_url: (imgs[0]?.url ?? null) as string | null,
      };
    });
}

export async function createManualOrder(userId: string, data: ManualOrderInput) {
  const { assertWritesAllowed } = await import("./maintenance.server");
  await assertWritesAllowed();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const variantIds = Array.from(new Set(data.items.map((i) => i.variantId)));
  const { data: variants, error: vErr } = await supabaseAdmin
    .from("product_variants")
    .select(
      "id, size, color, sku, stock, product_id, products(id, name, price_bdt, product_images(url, sort_order))",
    )
    .in("id", variantIds);
  if (vErr) throw new Error(vErr.message);
  if (!variants || variants.length !== variantIds.length) {
    throw new Error("One or more selected items no longer exist.");
  }

  const qtyByVariant = new Map<string, number>();
  for (const it of data.items)
    qtyByVariant.set(it.variantId, (qtyByVariant.get(it.variantId) ?? 0) + it.qty);

  let subtotal = 0;
  const lineItems: {
    variant: (typeof variants)[number];
    qty: number;
    price: number;
  }[] = [];
  for (const item of data.items) {
    const v = variants.find((x) => x.id === item.variantId)!;
    if (!data.allow_backorder && (qtyByVariant.get(v.id) ?? 0) > v.stock) {
      throw new Error(
        `Not enough stock for ${v.products?.name} (${v.size}). Enable backorder to override.`,
      );
    }
    // Staff may override the unit price for a counter sale; fall back to the
    // product's current selling price.
    const price =
      item.price_bdt != null && item.price_bdt >= 0
        ? item.price_bdt
        : (v.products?.price_bdt ?? 0);
    subtotal += price * item.qty;
    lineItems.push({ variant: v, qty: item.qty, price });
  }

  // Promo code (optional) — validated with the exact storefront rules so
  // usage limits, eligibility and windows stay honest for counter sales.
  let promoId: string | null = null;
  let promoSnapshot: any = null;
  let promoDiscount = 0;
  if (data.promo_code) {
    const { validatePromoInternal } = await import("./promo.functions");
    const res = await validatePromoInternal({
      code: data.promo_code,
      subtotal,
      email: data.email ?? null,
    });
    if (!res.ok) throw new Error(res.message);
    promoDiscount = res.discount;
    promoId = res.promo?.id ?? null;
    promoSnapshot = res.promo
      ? {
          code: res.promo.code,
          discount_type: res.promo.discount_type,
          discount_value: res.promo.discount_value,
          amount_applied: promoDiscount,
        }
      : null;
  }

  const discount = Math.min(Math.max(0, data.discount_bdt) + promoDiscount, subtotal);
  const deliveryFee = Math.max(0, data.delivery_fee_bdt);
  const total = Math.max(0, subtotal - discount + deliveryFee);

  const { data: pm } = await supabaseAdmin
    .from("payment_methods")
    .select("code, enabled, requires_txn")
    .eq("code", data.payment_method)
    .maybeSingle();
  if (!pm) throw new Error("Unknown payment method.");
  if (!pm.enabled) throw new Error("That payment method is disabled in settings.");
  if (pm.requires_txn && !data.transaction_number) {
    throw new Error("This payment method requires a transaction / reference number.");
  }

  const { data: order, error: oErr } = await supabaseAdmin
    .from("orders")
    .insert({
      customer_name: data.customer_name,
      email: data.email || null,
      phone: data.phone,
      address: data.address,
      area: data.area,
      district: data.district || null,
      postal_code: data.postal_code || null,
      subtotal_bdt: subtotal,
      delivery_fee_bdt: deliveryFee,
      discount_bdt: discount,
      total_bdt: total,
      status: data.status,
      payment_method: data.payment_method,
      payment_status: data.payment_status,
      transaction_number: data.transaction_number || null,
      customer_notes: data.customer_notes || null,
      promo_code_id: promoId,
      promo_snapshot: promoSnapshot,
      internal_notes: [`Manual order created in Admin`, data.internal_notes || null]
        .filter(Boolean)
        .join(" — "),
      device_type: "in_person",
    } as any)
    .select("id, order_number")
    .single();
  if (oErr) throw new Error(oErr.message);

  const { error: iErr } = await supabaseAdmin.from("order_items").insert(
    lineItems.map((li) => {
      const imgs = ((li.variant.products as any)?.product_images ?? []).sort(
        (a: any, b: any) => a.sort_order - b.sort_order,
      );
      return {
        order_id: order.id,
        product_id: li.variant.product_id,
        variant_id: li.variant.id,
        name_snapshot: li.variant.products!.name,
        size_snapshot: li.variant.size,
        sku_snapshot: li.variant.sku ?? null,
        color_snapshot: li.variant.color ?? null,
        image_snapshot: imgs[0]?.url ?? null,
        price_snapshot: li.price,
        qty: li.qty,
      };
    }),
  );
  if (iErr) {
    await supabaseAdmin.from("order_items").delete().eq("order_id", order.id);
    await supabaseAdmin.from("orders").delete().eq("id", order.id);
    throw new Error(iErr.message);
  }

  for (const li of lineItems) {
    const { error: sErr } = await supabaseAdmin.rpc("adjust_variant_stock", {
      _variant_id: li.variant.id,
      _delta: -li.qty,
      _reason: "manual_order",
      _order_id: order.id,
      _note: order.order_number,
      _allow_backorder: data.allow_backorder,
    });
    if (sErr) {
      const { releaseOrderStock } = await import("./order-stock.server");
      await releaseOrderStock(order.id, `rollback ${order.order_number}`);
      await supabaseAdmin.from("order_items").delete().eq("order_id", order.id);
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(
        /insufficient_stock/i.test(sErr.message)
          ? `${li.variant.products!.name} (${li.variant.size}) does not have enough stock. Enable backorder to override.`
          : "Could not reserve stock for this order.",
      );
    }
  }

  if (promoId) {
    const { error: rErr } = await supabaseAdmin.from("promo_redemptions").insert({
      promo_code_id: promoId,
      order_id: order.id,
      customer_email: (data.email || `manual+${order.order_number}@elenorm.local`).toLowerCase(),
      amount_bdt: promoDiscount,
    });
    if (rErr) {
      console.error("[manual-order] promo redemption not recorded:", rErr.message, {
        order_id: order.id,
      });
    }
  }



  try {
    const { logSecurityEvent } = await import("./audit/logger.server");
    void logSecurityEvent({
      event_type: "order.created_manual",
      event_category: "order",
      severity: "info",
      user_id: userId,
      message: `Manual order ${order.order_number} created (${total} BDT)`,
      meta: { order_id: order.id, order_number: order.order_number, total_bdt: total },
    });
  } catch {
    /* never break order creation */
  }

  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "create_manual_order",
    entity: "order",
    entity_id: order.id,
    meta: {
      order_number: order.order_number,
      total_bdt: total,
      items: lineItems.length,
      payment_method: data.payment_method,
      payment_status: data.payment_status,
      status: data.status,
    },
  });

  return { id: order.id, order_number: order.order_number, total_bdt: total };
}
