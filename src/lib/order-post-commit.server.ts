/**
 * Non-blocking post-commit checkout jobs and public order tracking formatter
 * extracted from `src/lib/orders.functions.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface OrderPostCommitLineItem {
  variant: {
    id: string;
    product_id: string;
    size: string;
    color?: string | null;
    products: { name: string } | null;
  };
  qty: number;
  price: number;
}

export async function runOrderPostCommitJobs(params: {
  supabaseAdmin: SupabaseClient<Database>;
  order: { id: string; order_number: string };
  lineItems: OrderPostCommitLineItem[];
  lowStockThreshold: number;
  analyticsPixelId: string | null;
  cookieHeader: string | null;
  userId: string | null;
  customer: {
    email: string;
    phone: string;
    customer_name: string;
    address: string;
    district: string | null;
    cityName: string | null;
    area: string;
    payment_method: string;
    transaction_number: string | null;
    customer_notes: string | null;
  };
  totals: {
    subtotal: number;
    discount: number;
    deliveryFee: number;
    total: number;
  };
}) {
  const { supabaseAdmin, order, lineItems, customer, totals } = params;
  const backgroundJobs = Promise.allSettled([
    (async () => {
      try {
        const { assessOrderAuthenticity } = await import("./security/authenticity.server");
        await assessOrderAuthenticity(order.id);
      } catch (e) {
        console.warn("[order bg] authenticity assessment skipped:", (e as Error).message);
      }
    })(),

    (async () => {
      try {
        const threshold = Math.max(0, Number(params.lowStockThreshold) || 5);
        const vIds = lineItems.map((li) => li.variant.id);
        const { data: afterRows } = await supabaseAdmin
          .from("product_variants")
          .select("id, product_id, size, color, stock, products(name)")
          .in("id", vIds);
        const lowVariants = (afterRows ?? []).filter(
          (v) => typeof v.stock === "number" && v.stock <= threshold,
        );
        if (lowVariants.length > 0) {
          const { sendNotification } = await import("./notifications.server");
          for (const v of lowVariants) {
            const label = [v.size, v.color].filter(Boolean).join(" / ");
            const pname = (v.products as { name?: string } | null)?.name ?? "Product";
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

    (async () => {
      try {
        const { markCartRecovered } = await import("./abandoned-cart.server");
        await markCartRecovered(customer.email, order.id);
      } catch (e) {
        console.warn("[order bg] abandoned-cart close skipped:", (e as Error).message);
      }
    })(),

    (async () => {
      try {
        const { sendEmail, tplOrderConfirmation } = await import("./email.server");
        const t = await tplOrderConfirmation({
          order_number: order.order_number,
          customer_name: customer.customer_name,
          subtotal_bdt: totals.subtotal,
          delivery_fee_bdt: totals.deliveryFee,
          discount_bdt: totals.discount,
          total_bdt: totals.total,
          payment_method: customer.payment_method,
          items: lineItems.map((li) => ({
            name_snapshot: li.variant.products!.name,
            size_snapshot: li.variant.size,
            qty: li.qty,
            price_snapshot: li.price,
          })),
        });
        await sendEmail({
          to: customer.email,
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

    (async () => {
      try {
        const { sendNotification } = await import("./notifications.server");
        await sendNotification({
          category: "business",
          event_type: "order.created",
          title: `New order · ${order.order_number}`,
          body: `${customer.customer_name} · ৳${totals.total} · ${lineItems.reduce((n, li) => n + li.qty, 0)} item(s) · ${customer.area === "dhaka" ? "Dhaka" : "Outside Dhaka"}`,
          url: `/admin/orders/${order.id}`,
          tag: order.order_number,
          meta: { order_id: order.id, order_number: order.order_number, total_bdt: totals.total },
        });
      } catch (e) {
        console.warn("[order bg] admin push skipped:", (e as Error).message);
      }
    })(),

    (async () => {
      try {
        const { notifyAdminsOrderPlaced } = await import("./email.server");
        await notifyAdminsOrderPlaced({
          order_number: order.order_number,
          order_id: order.id,
          customer_name: customer.customer_name,
          email: customer.email,
          phone: customer.phone,
          address: customer.address,
          district: customer.district,
          area: customer.area,
          payment_method: customer.payment_method,
          payment_status: null,
          transaction_number: customer.transaction_number,
          subtotal_bdt: totals.subtotal,
          discount_bdt: totals.discount,
          delivery_fee_bdt: totals.deliveryFee,
          total_bdt: totals.total,
          customer_notes: customer.customer_notes,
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

    (async () => {
      try {
        const { mirrorPurchaseToMeta } = await import("./analytics/purchase-capi.server");
        await mirrorPurchaseToMeta({
          order_id: order.id,
          order_number: order.order_number,
          total_bdt: totals.total,
          pixel_id: params.analyticsPixelId,
          cookie_header: params.cookieHeader,
          event_source_url: "https://www.elenormbd.shop/checkout",
          customer: {
            email: customer.email,
            phone: customer.phone,
            name: customer.customer_name,
            city: customer.cityName ?? customer.district ?? null,
            user_id: params.userId,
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

  try {
    const g = globalThis as { waitUntil?: (p: Promise<unknown>) => void };
    if (typeof g.waitUntil === "function") {
      g.waitUntil(backgroundJobs);
    }
  } catch {
    // waitUntil optional outside Edge runtime
  }
  void backgroundJobs;
}

export function buildOrderTrackingResult(params: {
  order: {
    order_number: string;
    status: string;
    created_at: string;
    updated_at: string;
    subtotal_bdt: number;
    delivery_fee_bdt: number;
    discount_bdt: number;
    total_bdt: number;
    area: string | null;
    district: string | null;
    pathao_status: string | null;
    pathao_tracking_url: string | null;
    pathao_consignment_id: string | null;
    pathao_last_synced_at: string | null;
    order_items?: Array<{
      name_snapshot: string;
      image_snapshot?: string | null;
      size_snapshot?: string | null;
      color_snapshot?: string | null;
      qty: number;
      price_snapshot: number;
    }> | null;
  };
  statusLower: string;
  steps: readonly string[];
  paymentMethodLabel: string;
  maskedAddress: string;
}) {
  const { order, statusLower, steps, paymentMethodLabel, maskedAddress } = params;
  const CANCELLED = statusLower === "cancelled" || statusLower === "refunded";
  const currentIdx = steps.indexOf(statusLower);
  const timeline = steps.map((step, i) => ({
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
      payment_method_label: paymentMethodLabel,
      area: order.area,
      district: order.district,
      masked_address: maskedAddress,
      pathao_status: order.pathao_status,
      pathao_tracking_url: order.pathao_tracking_url,
      pathao_consignment_id: order.pathao_consignment_id,
      pathao_last_synced_at: order.pathao_last_synced_at,
      timeline,
      items: (order.order_items ?? []).map((i) => ({
        name: i.name_snapshot,
        image: i.image_snapshot ?? null,
        variant_label: [i.size_snapshot, i.color_snapshot].filter(Boolean).join(" · "),
        qty: i.qty,
        unit_price_bdt: i.price_snapshot,
      })),
    },
  };
}
