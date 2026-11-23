/**
 * Big file: server functions for orders — place order, list, update status, refund, admin filtering.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { validatePromoInternal } from "./promo.functions";
import { stripHtmlTags } from "./sanitize";

const checkoutSchema = z.object({
  customer_name: z.string().trim().min(2).max(120).transform(stripHtmlTags),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(10).max(20),
  address: z.string().trim().min(8).max(500).transform(stripHtmlTags),
  area: z.enum(["dhaka", "outside"]),
  district: z.string().trim().max(80).optional().transform((v) => (v ? stripHtmlTags(v) : v)),
  postal_code: z.string().trim().max(20).optional().transform((v) => (v ? stripHtmlTags(v) : v)),
  notes: z.string().trim().max(500).optional().transform((v) => (v ? stripHtmlTags(v) : v)),
  payment_method: z.string().trim().min(2).max(40).default("cod"),
  transaction_number: z.string().trim().max(80).optional().transform((v) => (v ? stripHtmlTags(v) : v)),
  promo_code: z.string().trim().max(60).optional(),
  // Per-attempt submission key. Makes order placement idempotent: a retried or
  // double-fired request with the same key returns the original order instead
  // of creating a second one.
  submission_key: z.string().trim().min(8).max(80).optional(),
  // Browser authenticity fingerprint (collected client-side, used for
  // fraud review only — never used to reject an order).
  device_fingerprint: z.string().trim().min(8).max(128).optional(),

  // Pathao destination (captured at checkout, auto-filled into admin dispatch panel)
  pathao_city_id: z.number().int().optional(),
  pathao_city_name: z.string().trim().max(120).optional(),
  pathao_zone_id: z.number().int().optional(),
  pathao_zone_name: z.string().trim().max(120).optional(),
  pathao_area_id: z.number().int().optional(),
  pathao_area_name: z.string().trim().max(120).optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        qty: z.number().int().positive().max(20),
        custom_design_url: z.string().trim().url().max(500).optional(),
        custom_design_file_path: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(20),
});

const DEFAULT_DELIVERY = { dhaka: 70, outside: 130, free_shipping_threshold: 0 };

function effectivePrice(p: {
  price_bdt: number;
  compare_at_price_bdt: number | null;
  sale_starts_at: string | null;
  sale_ends_at: string | null;
}): number {
  const now = Date.now();
  // Enforce authoritative sale time windows
  if (p.sale_starts_at && new Date(p.sale_starts_at).getTime() > now) {
    return p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt
      ? p.compare_at_price_bdt
      : p.price_bdt;
  }
  if (p.sale_ends_at && new Date(p.sale_ends_at).getTime() < now) {
    return p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt
      ? p.compare_at_price_bdt
      : p.price_bdt;
  }
  return p.price_bdt;
}

export const createOrder = createServerFn({ method: "POST" })
  .validator((data: unknown) => checkoutSchema.parse(data))
  .handler(async ({ data }) => {
    // Maintenance mode (read-only) pauses checkout.
    const { assertWritesAllowed } = await import("./maintenance.server");
    await assertWritesAllowed();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertCheckoutRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    const ip = clientIpFromRequest(req);

    // 5 checkout attempts per IP per 10 minutes (returns HTTP 429 when exceeded)
    await assertCheckoutRateLimit(ip);

    // Best-effort: identify signed-in customer via optional bearer token
    let userId: string | null = null;
    try {
      const authHeader = req.headers.get("authorization") || "";
      const token = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
      if (token) {
        const { data: u } = await supabaseAdmin.auth.getUser(token);
        userId = u?.user?.id ?? null;
      }
    } catch {
      /* ignore — order remains a guest order */
    }

    // Duplicate-submit guard. Checked before the rate limiter so an honest
    // retry of an order that already landed never counts against the limit.
    const submissionKey = data.submission_key ?? null;
    if (submissionKey) {
      const { data: existing } = await supabaseAdmin
        .from("orders")
        .select("id, order_number")
        .eq("idempotency_key", submissionKey)
        .maybeSingle();
      if (existing) return { id: existing.id, order_number: existing.order_number };
    }


    // Consolidated site settings read: fetch all relevant config keys in a single round-trip
    const { data: settingsRows } = await supabaseAdmin
      .from("site_settings")
      .select("key, value")
      .in("key", ["delivery", "integrations", "store", "low_stock_threshold", "analytics"]);

    const settingsMap = new Map((settingsRows ?? []).map((r: any) => [r.key, r.value]));
    const cfg = { ...DEFAULT_DELIVERY, ...((settingsMap.get("delivery") as any) ?? {}) };
    const intFlags: any = settingsMap.get("integrations") ?? {};
    const store: any = settingsMap.get("store") ?? {};
    const analyticsCfg: any = settingsMap.get("analytics") ?? {};
    const legacyThresholdVal = settingsMap.get("low_stock_threshold") as any;

    // Optional disposable-email block (feature-flagged, silent on API failure).
    try {
      const { isFlagOn } = await import("./feature-flags.server");
      const flagOn = await isFlagOn("disposable_email_block");
      if (flagOn && intFlags.block_disposable_email !== false) {
        const { isDisposableEmail } = await import("./free-apis.functions");
        if (await isDisposableEmail(data.email)) {
          throw new Error("Disposable email addresses are not allowed. Please use a real email.");
        }
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Disposable email")) throw e;
      // any other failure = silent pass
    }

    const variantIds = Array.from(new Set(data.items.map((i) => i.variantId)));
    const { data: variants, error: vErr } = await supabaseAdmin
      .from("product_variants")
      .select(
        "id, size, stock, sku, color, product_id, products(id, name, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, active, product_images(url, sort_order))",
      )
      .in("id", variantIds);
    if (vErr) throw new Error(vErr.message);
    if (!variants || variants.length !== variantIds.length) {
      throw new Error("Some items are no longer available.");
    }

    // Sum required quantity across duplicate variant lines (custom-design items
    // create separate lines even when they share a variant).
    const qtyByVariant = new Map<string, number>();
    for (const it of data.items)
      qtyByVariant.set(it.variantId, (qtyByVariant.get(it.variantId) ?? 0) + it.qty);

    let subtotal = 0;
    const lineItems: {
      variant: (typeof variants)[number];
      qty: number;
      price: number;
      custom_design_url?: string | null;
      custom_design_file_path?: string | null;
    }[] = [];
    for (const item of data.items) {
      const v = variants.find((x) => x.id === item.variantId);
      if (!v || !v.products?.active) throw new Error("Item unavailable.");
      const required = qtyByVariant.get(v.id) ?? 0;
      if (required > v.stock) {
        throw new Error(`Not enough stock for ${v.products.name} (${v.size}).`);
      }
      const price = effectivePrice(v.products as any);
      subtotal += price * item.qty;
      lineItems.push({
        variant: v,
        qty: item.qty,
        price,
        custom_design_url: item.custom_design_url ?? null,
        custom_design_file_path: item.custom_design_file_path ?? null,
      });
    }

    // Store rules (Admin → Settings → Store & Invoicing) are enforced here so
    // the client UI limits cannot be bypassed by a crafted request.
    const maxQty = Number(store.max_qty_per_item ?? 0);
    if (maxQty > 0) {
      for (const [, q] of qtyByVariant) {
        if (q > maxQty) throw new Error(`You can order at most ${maxQty} of each item.`);
      }
    }
    const minOrder = Number(store.min_order_bdt ?? 0);
    if (minOrder > 0 && subtotal < minOrder) {
      throw new Error(`Minimum order value is ৳${minOrder.toLocaleString("en-BD")}.`);
    }

    const baseFee =
      data.area === "dhaka"
        ? Number(cfg.dhaka_fee ?? cfg.dhaka ?? 70)
        : Number(cfg.outside_fee ?? cfg.outside ?? 130);
    const freeThreshold = Number(cfg.free_shipping_threshold ?? 0);
    const deliveryFee = freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseFee;

    // Promo validation
    let discount = 0;
    let promoId: string | null = null;
    let promoSnapshot: any = null;
    if (data.promo_code) {
      const result = await validatePromoInternal({
        code: data.promo_code,
        subtotal,
        email: data.email,
      });
      if (!result.ok) throw new Error(result.message);
      discount = result.discount;
      promoId = result.promo?.id ?? null;
      promoSnapshot = result.promo
        ? {
            code: result.promo.code,
            discount_type: result.promo.discount_type,
            discount_value: result.promo.discount_value,
            amount_applied: discount,
          }
        : null;
    }

    const total = Math.max(0, subtotal - discount + deliveryFee);

    // Payment method validation
    const { data: pm } = await supabaseAdmin
      .from("payment_methods")
      .select("code, enabled, requires_txn")
      .eq("code", data.payment_method)
      .maybeSingle();
    if (!pm || !pm.enabled) throw new Error("Selected payment method is unavailable.");
    // Flag kill-switch must be re-checked server-side: the checkout page may
    // have been loaded before staff turned the payment family off.
    const { isPaymentMethodAllowed } = await import("./payment-flags.server");
    if (!(await isPaymentMethodAllowed(pm.code))) {
      throw new Error("Selected payment method is unavailable.");
    }
    if (pm.requires_txn && !data.transaction_number) {
      throw new Error("Transaction number is required for this payment method.");
    }


    const { orderContextColumns } = await import("./audit/logger.server");
    const auditCols = await orderContextColumns();

    const { data: order, error: oErr } = await supabaseAdmin
      .from("orders")
      .insert({
        customer_name: data.customer_name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        area: data.area,
        district: data.district ?? null,
        postal_code: data.postal_code ?? null,
        subtotal_bdt: subtotal,
        delivery_fee_bdt: deliveryFee,
        discount_bdt: discount,
        total_bdt: total,
        notes: data.notes ?? null,
        customer_notes: data.notes ?? null,
        payment_method: data.payment_method,
        payment_status: data.payment_method === "cod" ? "pending" : "pending",
        transaction_number: data.transaction_number ?? null,
        promo_code_id: promoId,
        promo_snapshot: promoSnapshot,
        pathao_city_id: data.pathao_city_id ?? null,
        pathao_city_name: data.pathao_city_name ?? null,
        pathao_zone_id: data.pathao_zone_id ?? null,
        pathao_zone_name: data.pathao_zone_name ?? null,
        pathao_area_id: data.pathao_area_id ?? null,
        pathao_area_name: data.pathao_area_name ?? null,
        user_id: userId,
        idempotency_key: submissionKey,
        device_fingerprint: data.device_fingerprint ?? null,
        ...auditCols,

      } as any)
      .select("id, order_number")
      .single();
    if (oErr) {
      // Two requests raced with the same submission key: the loser returns the
      // winner's order rather than an error, so the customer sees one order.
      if (submissionKey && /duplicate key|23505/i.test(oErr.message)) {
        const { data: won } = await supabaseAdmin
          .from("orders")
          .select("id, order_number")
          .eq("idempotency_key", submissionKey)
          .maybeSingle();
        if (won) return { id: won.id, order_number: won.order_number };
      }
      throw new Error(oErr.message);
    }

    // Fire-and-forget security event so orders show up in the unified audit stream.
    try {
      const { logSecurityEvent } = await import("./audit/logger.server");
      void logSecurityEvent({
        event_type: "order.created",
        event_category: "order",
        severity: "info",
        user_id: userId,
        message: `Order ${order.order_number} placed (${total} BDT)`,
        meta: {
          order_id: order.id,
          order_number: order.order_number,
          total_bdt: total,
          payment_method: data.payment_method,
          is_guest: !userId,
        },
      });
    } catch {
      /* never break checkout */
    }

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
          custom_design_url: li.custom_design_url ?? null,
          custom_design_file_path: li.custom_design_file_path ?? null,
        };
      }),
    );

    if (iErr) {
      // The order row is already committed, so a failed line-item insert would
      // leave a total-bearing order with nothing in it. Roll it back.
      await supabaseAdmin.from("order_items").delete().eq("order_id", order.id);
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      throw new Error(iErr.message);
    }

    // Atomic stock decrement via SECURITY DEFINER function executed concurrently
    // across line item variants.
    const stockResults = await Promise.all(
      Array.from(qtyByVariant.entries()).map(async ([variantId, qty]) => {
        const { error: sErr } = await supabaseAdmin.rpc("adjust_variant_stock", {
          _variant_id: variantId,
          _delta: -qty,
          _reason: "order",
          _order_id: order.id,
          _note: order.order_number,
          _allow_backorder: false,
        });
        return { variantId, error: sErr };
      }),
    );
    const failedStock = stockResults.find((r) => r.error);
    if (failedStock) {
      const { releaseOrderStock } = await import("./order-stock.server");
      await releaseOrderStock(order.id, `rollback ${order.order_number}`);
      await supabaseAdmin.from("promo_redemptions").delete().eq("order_id", order.id);
      await supabaseAdmin.from("order_items").delete().eq("order_id", order.id);
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      const insufficient = /insufficient_stock/i.test(failedStock.error!.message);
      const failedVariant = variants.find((v) => v.id === failedStock.variantId);
      const name = failedVariant?.products?.name ?? "An item";
      const size = failedVariant?.size ? ` (${failedVariant.size})` : "";
      throw new Error(
        insufficient
          ? `Sorry — ${name}${size} just sold out. Please adjust your cart and try again.`
          : "We couldn't reserve your items. Please try again.",
      );
    }

    if (promoId) {
      // A missing redemption row silently breaks max_uses / per-customer
      // limits, so surface the failure in logs instead of swallowing it.
      const { error: rErr } = await supabaseAdmin.from("promo_redemptions").insert({
        promo_code_id: promoId,
        order_id: order.id,
        customer_email: data.email.toLowerCase(),
        amount_bdt: discount,
      });
      if (rErr) {
        console.error("[order] promo redemption not recorded:", rErr.message, {
          order_id: order.id,
          promo_code_id: promoId,
        });
      }
    }

    // NON-BLOCKING ASYNCHRONOUS BACKGROUND JOBS:
    // Decouple all third-party network APIs, emails, push alerts, and CAPI tracking
    // so the server returns the order ID in sub-second latency (<500ms).
    const backgroundJobs = Promise.allSettled([
      // 1. Authenticity / fraud assessment (writes risk score to order, never blocks)
      (async () => {
        try {
          const { assessOrderAuthenticity } = await import("./security/authenticity.server");
          await assessOrderAuthenticity(order.id);
        } catch (e) {
          console.warn("[order bg] authenticity assessment skipped:", (e as Error).message);
        }
      })(),

      // 2. Low-stock trigger & notification
      (async () => {
        try {
          const threshold = Math.max(
            0,
            Number(store?.low_stock_threshold ?? legacyThresholdVal ?? 5) || 5,
          );
          const vIds = lineItems.map((li) => li.variant.id);
          const { data: afterRows } = await supabaseAdmin
            .from("product_variants")
            .select("id, product_id, size, color, stock, products(name)")
            .in("id", vIds);
          const lowVariants = (afterRows ?? []).filter(
            (v: any) => typeof v.stock === "number" && v.stock <= threshold,
          );
          if (lowVariants.length > 0) {
            const { sendNotification } = await import("./notifications.server");
            for (const v of lowVariants as any[]) {
              const label = [v.size, v.color].filter(Boolean).join(" / ");
              const pname = v.products?.name ?? "Product";
              await sendNotification({
                category: "business",
                event_type: "inventory.low_stock",
                title: v.stock <= 0 ? `Out of stock · ${pname}` : `Low stock · ${pname}`,
                body: `${label ? label + " · " : ""}${v.stock} left (threshold ${threshold})`,
                url: `/admin/products/${v.product_id}`,
                tag: `low_stock:${v.id}`,
                debounce_key: `low_stock:${v.id}`,
                debounce_window_seconds: 3600,
                debounce_summary: `${pname} restocking alert fired {count} times in the last hour.`,
                meta: { variant_id: v.id, product_id: v.product_id, stock: v.stock, threshold },
              });
            }
          }
        } catch (e) {
          console.warn("[order bg] low-stock check skipped:", (e as Error).message);
        }
      })(),

      // 3. Mark abandoned-cart record recovered
      (async () => {
        try {
          const { markCartRecovered } = await import("./abandoned-cart.server");
          await markCartRecovered(data.email, order.id);
        } catch (e) {
          console.warn("[order bg] abandoned-cart close skipped:", (e as Error).message);
        }
      })(),

      // 4. Customer order confirmation email
      (async () => {
        try {
          const { sendEmail, tplOrderConfirmation } = await import("./email.server");
          const t = await tplOrderConfirmation({
            order_number: order.order_number,
            customer_name: data.customer_name,
            subtotal_bdt: subtotal,
            delivery_fee_bdt: deliveryFee,
            discount_bdt: discount,
            total_bdt: total,
            payment_method: data.payment_method,
            items: lineItems.map((li) => ({
              name_snapshot: li.variant.products!.name,
              size_snapshot: li.variant.size,
              qty: li.qty,
              price_snapshot: li.price,
            })),
          });
          await sendEmail({
            to: data.email,
            subject: t.subject,
            html: t.html,
            event: "order_confirmed",
            order_id: order.id,
            triggered_by: "checkout",
          });
        } catch (e) {
          console.warn("[order bg] confirmation email skipped:", (e as Error).message);
        }
      })(),

      // 5. Admin push notification (business category)
      (async () => {
        try {
          const { sendNotification } = await import("./notifications.server");
          await sendNotification({
            category: "business",
            event_type: "order.created",
            title: `New order · ${order.order_number}`,
            body: `${data.customer_name} · ৳${total} · ${lineItems.reduce((n, li) => n + li.qty, 0)} item(s) · ${data.area === "dhaka" ? "Dhaka" : "Outside Dhaka"}`,
            url: `/admin/orders/${order.id}`,
            tag: order.order_number,
            meta: { order_id: order.id, order_number: order.order_number, total_bdt: total },
          });
        } catch (e) {
          console.warn("[order bg] admin push skipped:", (e as Error).message);
        }
      })(),

      // 6. Admin email notification
      (async () => {
        try {
          const { notifyAdminsOrderPlaced } = await import("./email.server");
          await notifyAdminsOrderPlaced({
            order_number: order.order_number,
            order_id: order.id,
            customer_name: data.customer_name,
            email: data.email,
            phone: data.phone,
            address: data.address,
            district: (data as any).district ?? null,
            area: data.area,
            payment_method: data.payment_method,
            payment_status: null,
            transaction_number: (data as any).transaction_number ?? null,
            subtotal_bdt: subtotal,
            discount_bdt: discount,
            delivery_fee_bdt: deliveryFee,
            total_bdt: total,
            customer_notes: (data as any).customer_notes ?? null,
            items: lineItems.map((li) => ({
              name_snapshot: li.variant.products!.name,
              size_snapshot: li.variant.size,
              qty: li.qty,
              price_snapshot: li.price,
            })),
            admin_url: `https://www.elenormbd.shop/admin/orders/${order.id}`,
          });
        } catch (e) {
          console.warn("[order bg] admin email skipped:", (e as Error).message);
        }
      })(),

      // 7. Server-side Meta Conversions API (Conversions API / CAPI)
      (async () => {
        try {
          const { mirrorPurchaseToMeta } = await import("./analytics/purchase-capi.server");
          const pixelId = (analyticsCfg?.meta_pixel_id as string | undefined) ?? null;
          await mirrorPurchaseToMeta({
            order_id: order.id,
            order_number: order.order_number,
            total_bdt: total,
            pixel_id: pixelId,
            cookie_header: req.headers.get("cookie"),
            event_source_url: "https://www.elenormbd.shop/checkout",
            customer: {
              email: data.email,
              phone: data.phone,
              name: data.customer_name,
              city: (data as any).pathao_city_name ?? (data as any).district ?? null,
              user_id: userId,
            },
            items: lineItems.map((li) => ({
              product_id: li.variant.product_id,
              qty: li.qty,
              price: li.price,
            })),
          });
        } catch (e) {
          console.warn("[order bg] meta purchase mirror skipped:", (e as Error).message);
        }
      })(),
    ]);

    // Hand off to environment waitUntil if present (Vercel Serverless / Edge)
    try {
      if (typeof (globalThis as any).waitUntil === "function") {
        (globalThis as any).waitUntil(backgroundJobs);
      }
    } catch {}
    void backgroundJobs;

    return { id: order.id, order_number: order.order_number };
  });

// Public order confirmation lookup by UUID.
// IDOR-protected:
// - If placed by a registered customer (user_id IS NOT NULL), caller MUST be the owner or staff.
// - If guest order (user_id IS NULL), strictly masks address and exposes first name only with rate limiting.
export const getOrder = createServerFn({ method: "GET" })
  .validator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("order-lookup", 30, 600);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();

    // Authenticate caller if token or cookie is present
    let callerId: string | null = null;
    let isStaff = false;
    try {
      const authHeader = req.headers.get("authorization") || "";
      const cookieHeader = req.headers.get("cookie") || "";
      let token = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
      if (!token && cookieHeader) {
        const match = cookieHeader.match(/sb-[a-z0-9]+-auth-token=([^;]+)/);
        if (match) {
          try {
            const parsed = JSON.parse(decodeURIComponent(match[1]));
            token = parsed?.[0] || parsed?.access_token || "";
          } catch {}
        }
      }
      if (token) {
        const { data: u } = await supabaseAdmin.auth.getUser(token);
        if (u?.user) {
          callerId = u.user.id;
          const { data: staffOk } = await supabaseAdmin.rpc("is_staff", { _user_id: u.user.id });
          isStaff = !!staffOk;
        }
      }
    } catch {
      /* ignore */
    }

    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, user_id, customer_name, address, area, district, subtotal_bdt, delivery_fee_bdt, discount_bdt, total_bdt, status, payment_method, payment_status, created_at, courier, courier_data, pathao_consignment_id, pathao_city_name, pathao_zone_name, pathao_area_name, pathao_status, pathao_tracking_url, order_items(name_snapshot, size_snapshot, color_snapshot, sku_snapshot, image_snapshot, price_snapshot, qty, product_id, custom_design_url, products(slug))",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) return null;

    // Strict IDOR ownership check: registered user's order requires matching session or staff
    if (order.user_id && !isStaff && callerId !== order.user_id) {
      return null;
    }

    // Mask the street address so a leaked link doesn't reveal it.
    const street = (order.address ?? "").trim();
    const maskedAddress = street ? street.slice(0, 4) + "•••" : "";
    // Only expose the customer's first name.
    const firstName = (order.customer_name ?? "").trim().split(/\s+/)[0] ?? "";

    return {
      id: order.id,
      order_number: order.order_number,
      customer_first_name: firstName,
      masked_address: maskedAddress,
      area: order.area,
      district: order.district,
      subtotal_bdt: order.subtotal_bdt,
      delivery_fee_bdt: order.delivery_fee_bdt,
      discount_bdt: order.discount_bdt,
      total_bdt: order.total_bdt,
      status: order.status,
      payment_method: order.payment_method,
      payment_status: order.payment_status,
      created_at: order.created_at,
      courier: (order as any).courier ?? null,
      courier_data: (order as any).courier_data ?? null,
      pathao_consignment_id: order.pathao_consignment_id,
      pathao_city_name: order.pathao_city_name,
      pathao_zone_name: order.pathao_zone_name,
      pathao_area_name: order.pathao_area_name,
      pathao_status: order.pathao_status,
      pathao_tracking_url: order.pathao_tracking_url,

      order_items: order.order_items,
    };
  });

// Public guest order lookup. Requires exact order_number + email OR phone match.
// Returns a projected DTO only — never the raw row (no internal notes, payment IDs, full address).
const lookupSchema = z.object({
  order_number: z.string().trim().min(3).max(40),
  contact: z.string().trim().min(5).max(160),
});

export const lookupOrder = createServerFn({ method: "POST" })
  .validator((data: unknown) => lookupSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertTrackOrderRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const ip = clientIpFromRequest(getRequest());

    // 15 requests per 5 minutes per IP (returns HTTP 429 when exceeded)
    await assertTrackOrderRateLimit(ip);

    const { data: order } = await supabaseAdmin
      .from("orders")
      .select(
        "order_number, email, phone, status, created_at, updated_at, subtotal_bdt, delivery_fee_bdt, discount_bdt, total_bdt, payment_method, area, district, address, pathao_status, pathao_tracking_url, pathao_last_synced_at, pathao_consignment_id, order_items(name_snapshot, size_snapshot, color_snapshot, image_snapshot, qty, price_snapshot)",
      )
      .eq("order_number", data.order_number.trim())
      .maybeSingle();

    if (!order) return { found: false as const };
    const { orderContactMatches } = await import("./order-contact.server");
    if (!orderContactMatches(data.contact, order.email, order.phone)) {
      return { found: false as const };
    }

    const { data: pm } = await supabaseAdmin
      .from("payment_methods")
      .select("name")
      .eq("code", order.payment_method)
      .maybeSingle();

    const street = (order.address ?? "").trim();
    const maskedAddress = street ? street.slice(0, 4) + "•••" : "";

    // Build a lightweight status timeline from what we know.
    const s = (order.status ?? "pending").toLowerCase();
    const STEPS = ["pending", "processing", "shipped", "delivered"] as const;
    type Step = (typeof STEPS)[number];
    const CANCELLED = s === "cancelled" || s === "refunded";
    const currentIdx = STEPS.indexOf(s as Step);
    const timeline = STEPS.map((step, i) => ({
      key: step,
      label: step.charAt(0).toUpperCase() + step.slice(1),
      state: CANCELLED
        ? i === 0
          ? "done"
          : "skipped"
        : currentIdx < 0
          ? i === 0
            ? "active"
            : "todo"
          : i < currentIdx
            ? "done"
            : i === currentIdx
              ? "active"
              : "todo",
      at:
        step === "pending"
          ? order.created_at
          : step === (order.status ?? "").toLowerCase()
            ? order.updated_at
            : null,
    })) as {
      key: string;
      label: string;
      state: "done" | "active" | "todo" | "skipped";
      at: string | null;
    }[];

    return {
      found: true as const,
      order: {
        order_number: order.order_number,
        status: order.status,
        cancelled: CANCELLED,
        placed_at: order.created_at,
        updated_at: order.updated_at,
        subtotal_bdt: order.subtotal_bdt,
        shipping_bdt: order.delivery_fee_bdt,
        discount_bdt: order.discount_bdt,
        total_bdt: order.total_bdt,
        payment_method_label: pm?.name ?? order.payment_method,
        area: order.area,
        district: order.district,
        masked_address: maskedAddress,
        pathao_status: order.pathao_status,
        pathao_tracking_url: order.pathao_tracking_url,
        pathao_consignment_id: order.pathao_consignment_id,
        pathao_last_synced_at: order.pathao_last_synced_at,
        timeline,
        items: (order.order_items ?? []).map((i: any) => ({
          name: i.name_snapshot,
          image: i.image_snapshot ?? null,
          variant_label: [i.size_snapshot, i.color_snapshot].filter(Boolean).join(" · "),
          qty: i.qty,
          unit_price_bdt: i.price_snapshot,
        })),
      },
    };
  });
