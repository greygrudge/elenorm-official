/**
 * Public customer invoice data.
 *
 * A customer can open `/order/$id/invoice` with nothing but the order's
 * unguessable UUID. This module is the single read path for that page and it
 * projects a deliberately narrow DTO:
 *
 *  - street address is masked (same rule as `getOrder`) so a leaked link never
 *    reveals where someone lives
 *  - internal notes, risk metadata, courier IDs and admin fields are excluded
 *  - only the invoice-relevant document settings are returned (company block,
 *    theme, codes and printed text) — never the private settings keys
 *
 * The DTO is re-read on an interval by the route, so the invoice reflects order
 * and payment status changes as soon as staff update the order.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { resolveDocumentSettings } from "./documents/defaults";
import type { DocumentSettings } from "./documents/types";
import type { OrderRow } from "./documents/model";
import { DEFAULT_SETTINGS, type SiteSettings } from "./settings";

const schema = z.object({ id: z.string().uuid() });

export type PublicInvoicePayload = {
  order: OrderRow;
  documents: DocumentSettings;
  settings: SiteSettings;
  fetched_at: string;
} | null;

/** Invoice-safe subset of the settings keys the document engine reads. */
const PRINTABLE_SETTING_KEYS = ["brand", "store", "contact", "shipping", "documents"] as const;

export const getPublicOrderInvoice = createServerFn({ method: "GET" })
  .validator((data: unknown) => schema.parse(data))
  .handler(async ({ data }): Promise<PublicInvoicePayload> => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("public-invoice", 30, 600);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();

    // Authenticate caller if token or cookie is present
    let callerId: string | null = null;
    let isStaff = false;
    try {
      const authHeader = req.headers.get("authorization") || "";
      const cookieHeader = req.headers.get("cookie") || "";
      let token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
      if (!token && cookieHeader) {
        const match = cookieHeader.match(/sb-[a-z0-9]+-auth-token=([^;]+)/);
        if (match) {
          try {
            const parsed = JSON.parse(decodeURIComponent(match[1]));
            token = parsed?.[0] || parsed?.access_token || "";
          } catch {
            /* best-effort */
          }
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

    const [{ data: order, error }, { data: settingRows }] = await Promise.all([
      supabaseAdmin
        .from("orders")
        .select(
          "id, user_id, order_number, created_at, status, customer_name, email, phone, address, area, district, city, postal_code, pathao_city_name, pathao_zone_name, pathao_area_name, courier, subtotal_bdt, discount_bdt, delivery_fee_bdt, total_bdt, payment_method, payment_status, transaction_number, customer_notes, promo_snapshot, order_items(id, product_id, name_snapshot, size_snapshot, color_snapshot, sku_snapshot, image_snapshot, price_snapshot, qty)",
        )
        .eq("id", data.id)
        .maybeSingle(),
      supabaseAdmin
        .from("site_settings")
        .select("key, value")
        .in("key", PRINTABLE_SETTING_KEYS as unknown as string[]),
    ]);

    if (error) throw new Error(error.message);
    if (!order) return null;

    // Strict IDOR ownership check: registered customer's invoice requires matching session or staff
    if (order.user_id && !isStaff && callerId !== order.user_id) {
      return null;
    }

    const street = (order.address ?? "").trim();
    // Mask contact PII the same way the street address is masked — a leaked
    // invoice link must not reveal how to reach the customer.
    const maskEmail = (e: string | null) => {
      if (!e) return e;
      const [local, domain] = e.split("@");
      if (!domain) return `${e.slice(0, 2)}•••`;
      return `${local.slice(0, 2)}•••@${domain}`;
    };
    const maskPhone = (p: string | null) =>
      p && p.length > 4 ? `${p.slice(0, 3)}•••${p.slice(-2)}` : p ? "•••" : p;

    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of settingRows ?? []) {
      merged[row.key] = {
        ...((merged[row.key] as Record<string, unknown>) ?? {}),
        ...((row.value as Record<string, unknown>) ?? {}),
      };
    }
    const settings = merged as unknown as SiteSettings;

    const safeOrder: OrderRow = {
      id: order.id,
      order_number: order.order_number,
      created_at: order.created_at,
      status: order.status,
      customer_name: order.customer_name,
      email: maskEmail(order.email),
      phone: maskPhone(order.phone),
      // Masked, exactly like the public order page.
      address: street ? `${street.slice(0, 4)}•••` : "",
      area: order.area,
      district: order.district,
      city: order.city,
      postal_code: order.postal_code,
      pathao_city_name: order.pathao_city_name,
      pathao_zone_name: order.pathao_zone_name,
      pathao_area_name: order.pathao_area_name,
      courier: order.courier,
      subtotal_bdt: order.subtotal_bdt,
      discount_bdt: order.discount_bdt,
      delivery_fee_bdt: order.delivery_fee_bdt,
      total_bdt: order.total_bdt,
      payment_method: order.payment_method,
      payment_status: order.payment_status,
      transaction_number: order.transaction_number,
      customer_notes: order.customer_notes,
      promo_snapshot: (order.promo_snapshot ?? null) as OrderRow["promo_snapshot"],
      order_items: (order.order_items ?? []) as OrderRow["order_items"],
    };

    return {
      order: safeOrder,
      documents: resolveDocumentSettings(
        (settings as unknown as { documents?: Partial<DocumentSettings> }).documents,
      ),
      settings,
      fetched_at: new Date().toISOString(),
    };
  });
