/**
 * Server-side Meta Purchase mirror (server-only).
 *
 * The browser also reports `purchase` through the pixel + client CAPI mirror,
 * but both of those die with a blocked request or a closed tab. This fires the
 * same event straight from the order-creation path, using the deterministic
 * `purchase.<order id>` event id the browser uses, so Meta deduplicates the
 * pair and counts the conversion exactly once regardless of which arrived.
 *
 * Fire-and-forget: a failure must never affect the order response.
 */

import { sendCapiEvent } from "./meta-capi.server";
import { recordMetaEventLog } from "./event-log.server";

export type PurchaseMirrorInput = {
  order_id: string;
  total_bdt: number;
  currency?: string;
  order_number?: string;
  customer: {
    email?: string | null;
    phone?: string | null;
    name?: string | null;
    city?: string | null;
    user_id?: string | null;
  };
  items: Array<{ product_id: string; qty: number; price: number }>;
  /** Raw Cookie header — carries Meta's `_fbp` / `_fbc` browser identifiers. */
  cookie_header?: string | null;
  event_source_url?: string | null;
  pixel_id?: string | null;
};

function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      const v = rest.join("=");
      return v ? decodeURIComponent(v) : undefined;
    }
  }
  return undefined;
}

function splitName(name?: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  return {
    first_name: parts[0],
    ...(parts.length > 1 ? { last_name: parts[parts.length - 1] } : {}),
  };
}

export async function mirrorPurchaseToMeta(input: PurchaseMirrorInput) {
  const items = input.items.filter((i) => i.product_id);
  const contentIds = items.map((i) => i.product_id);
  const numItems = items.reduce((n, i) => n + i.qty, 0);
  const result = await sendCapiEvent({
    event_name: "Purchase",
    event_id: `purchase.${input.order_id}`,
    event_time: Math.floor(Date.now() / 1000),
    event_source_url: input.event_source_url ?? undefined,
    pixel_id: input.pixel_id ?? undefined,
    fbp: readCookie(input.cookie_header, "_fbp"),
    fbc: readCookie(input.cookie_header, "_fbc"),
    user: {
      email: input.customer.email ?? undefined,
      phone: input.customer.phone ?? undefined,
      city: input.customer.city ?? undefined,
      country: "bd",
      external_id: input.customer.user_id ?? undefined,
      ...splitName(input.customer.name),
    },
    custom_data: {
      value: input.total_bdt,
      currency: input.currency ?? "BDT",
      order_id: input.order_number ?? input.order_id,
      content_type: "product",
      content_ids: contentIds,
      contents: items.map((i) => ({ id: i.product_id, quantity: i.qty, item_price: i.price })),
      num_items: numItems,
    },
  });

  await recordMetaEventLog({
    canonical_event: "purchase",
    meta_event: "Purchase",
    event_id: `purchase.${input.order_id}`,
    // Fired from the order-creation path, independently of any browser.
    source: "server",
    pixel_status: "not_applicable",
    capi_status: result.ok ? "ok" : result.skipped ? "skipped" : "failed",
    capi_http_status: result.status ?? null,
    capi_skipped: result.skipped ?? null,
    error: result.error ?? null,
    value: input.total_bdt,
    currency: input.currency ?? "BDT",
    content_ids: contentIds,
    num_items: numItems,
    transaction_id: input.order_number ?? input.order_id,
    details: { order_id: input.order_id },
  });

  return result;
}
