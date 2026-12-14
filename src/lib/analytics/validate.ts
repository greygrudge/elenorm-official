/**
 * Payload validation for the measurement layer.
 *
 * Malformed analytics payloads fail silently by design — GA4 drops unknown or
 * mistyped parameters and reports a hole in the funnel weeks later. This module
 * asserts the contract at dispatch time: in development a problem is a loud
 * console warning, in production it is recorded in diagnostics (never thrown,
 * because a reporting bug must not break a checkout).
 *
 * `runSelfTest()` additionally proves the *static* contract — that every
 * canonical event has a spec and a destination mapping — so a new event can't
 * be added without wiring it up everywhere.
 */

import type { EcomItem, TrackEvent, TrackParams } from "./track";

type Spec = {
  /** Params that must be present and non-empty. */
  required?: string[];
  /** Event must carry a non-empty `items` array. */
  items?: boolean;
  /** Event must carry a numeric `value` (monetary events). */
  value?: boolean;
  /** Free-text note surfaced in the diagnostics panel. */
  note?: string;
};

/**
 * Per-event contract. Mirrors GA4's recommended-event reference, plus the
 * store-specific custom events.
 */
export const EVENT_SPEC: Record<TrackEvent, Spec> = {
  page_view: { required: ["page_path"] },
  view_item: { items: true, value: true },
  view_item_list: { required: ["item_list_name"], items: true },
  select_item: { required: ["item_list_name"], items: true },
  view_promotion: { required: ["promotion_name"] },
  select_promotion: { required: ["promotion_name"] },
  select_variant: { required: ["variant_dimension"], items: true },
  view_item_media: { required: ["media_index"], items: true },
  add_to_cart: { items: true, value: true },
  remove_from_cart: { items: true, value: true },
  update_cart_quantity: { required: ["quantity_delta"], items: true },
  add_to_wishlist: { items: true },
  remove_from_wishlist: { items: true },
  add_to_compare: { items: true },
  view_cart: { items: true },
  apply_coupon: { required: ["coupon"] },
  remove_coupon: { required: ["coupon"] },
  coupon_rejected: { required: ["coupon", "reason"] },
  begin_checkout: { items: true, value: true },
  select_shipping_method: { required: ["shipping_tier"] },
  select_payment_method: { required: ["payment_type"] },
  add_shipping_info: { required: ["shipping_tier"], items: true, value: true },
  add_payment_info: { required: ["payment_type"], items: true, value: true },
  purchase: { required: ["transaction_id"], items: true, value: true },
  payment_failed: { required: ["reason"] },
  checkout_validation_error: { required: ["fields"] },
  refund: { required: ["transaction_id"], value: true },
  order_cancelled: { required: ["transaction_id"] },
  search: { required: ["search_term"] },
  sign_up: { required: ["method"] },
  login: { required: ["method"] },
  newsletter_subscribe: { required: ["method"] },
  generate_lead: {},
  contact: { required: ["method"] },
  account_update: { required: ["field_group"] },
  back_in_stock_subscribe: { items: true },
  review_submitted: { items: true },
  view_order: { required: ["transaction_id"] },
};

export type Problem = string;

const REQUIRED_ITEM_KEYS: Array<keyof EcomItem> = ["item_id", "item_name", "price", "quantity"];

function itemProblems(items: EcomItem[]): Problem[] {
  const out: Problem[] = [];
  items.forEach((item, i) => {
    for (const key of REQUIRED_ITEM_KEYS) {
      const v = item[key];
      if (v === undefined || v === null || v === "") out.push(`items[${i}].${key} missing`);
    }
    if (typeof item.price === "number" && (!Number.isFinite(item.price) || item.price < 0))
      out.push(`items[${i}].price invalid (${item.price})`);
    if (
      typeof item.quantity === "number" &&
      (!Number.isInteger(item.quantity) || item.quantity < 1)
    )
      out.push(`items[${i}].quantity invalid (${item.quantity})`);
  });
  return out;
}

/** Validate one canonical event payload. Pure — no side effects. */
export function validateEvent(event: TrackEvent, params: TrackParams): Problem[] {
  const spec = EVENT_SPEC[event];
  const out: Problem[] = [];
  if (!spec) return [`unknown event "${event}" has no spec`];

  for (const key of spec.required ?? []) {
    const v = (params as Record<string, unknown>)[key];
    if (v === undefined || v === null || v === "") out.push(`${key} missing`);
  }

  const items = params.items;
  if (spec.items) {
    if (!Array.isArray(items) || items.length === 0) out.push("items[] missing or empty");
    else out.push(...itemProblems(items));
  } else if (Array.isArray(items) && items.length > 0) {
    out.push(...itemProblems(items));
  }

  if (spec.value) {
    if (typeof params.value !== "number" || !Number.isFinite(params.value))
      out.push("value missing or not a finite number");
    else if (params.value < 0) out.push(`value negative (${params.value})`);
  }

  // GA4 silently drops the monetary side of any event that carries `value` or
  // `items` without a currency.
  if ((params.value !== undefined || (items?.length ?? 0) > 0) && !params.currency)
    out.push("currency missing (required by GA4 alongside value/items)");

  // GA4 hard limits: 25 params per event, 40-char names, 100-char values.
  const keys = Object.keys(params);
  if (keys.length > 25) out.push(`too many params (${keys.length} > 25 GA4 limit)`);
  for (const k of keys) {
    if (k.length > 40) out.push(`param name too long: ${k}`);
    const v = (params as Record<string, unknown>)[k];
    if (typeof v === "string" && v.length > 100) out.push(`param ${k} exceeds 100 chars`);
  }

  return out;
}

export type SelfTestResult = {
  ok: boolean;
  checks: Array<{ name: string; ok: boolean; detail?: string }>;
};

/**
 * Static integrity test of the measurement layer. Runs in the diagnostics
 * panel and in the unit test, so a mapping gap fails before deployment.
 */
export function runSelfTest(pixelMapKeys: string[], allEvents: string[]): SelfTestResult {
  const checks: SelfTestResult["checks"] = [];

  const missingSpec = allEvents.filter((e) => !(e in EVENT_SPEC));
  checks.push({
    name: "every canonical event has a validation spec",
    ok: missingSpec.length === 0,
    ...(missingSpec.length ? { detail: `missing: ${missingSpec.join(", ")}` } : {}),
  });

  const missingMap = allEvents.filter((e) => !pixelMapKeys.includes(e));
  checks.push({
    name: "every canonical event has a destination mapping",
    ok: missingMap.length === 0,
    ...(missingMap.length ? { detail: `missing: ${missingMap.join(", ")}` } : {}),
  });

  const orphanMap = pixelMapKeys.filter((e) => !allEvents.includes(e));
  checks.push({
    name: "no orphaned destination mappings",
    ok: orphanMap.length === 0,
    ...(orphanMap.length ? { detail: `orphans: ${orphanMap.join(", ")}` } : {}),
  });

  const orphanSpec = Object.keys(EVENT_SPEC).filter((e) => !allEvents.includes(e));
  checks.push({
    name: "no orphaned validation specs",
    ok: orphanSpec.length === 0,
    ...(orphanSpec.length ? { detail: `orphans: ${orphanSpec.join(", ")}` } : {}),
  });

  return { ok: checks.every((c) => c.ok), checks };
}
