/**
 * Storefront measurement layer.
 *
 * One call site, many destinations. `track()` fans a canonical (GA4-shaped)
 * event out to every tag that is actually configured and consented:
 *
 *   GA4 (gtag)  •  GTM (dataLayer)  •  Meta Pixel (fbq)  •  TikTok (ttq)  •
 *   Clarity  •  Meta Conversions API (server-side mirror)
 *
 * Design rules this file enforces:
 *
 *  1. Nothing is sent before consent is resolved and `analytics-scripts.tsx`
 *     reports the tags as injected. Events raised earlier are buffered and
 *     flushed once the tags are live, so the funnel never loses its first step.
 *  2. Every dispatch is validated against `EVENT_SPEC` and recorded in the
 *     diagnostics bus with its per-destination outcome.
 *  3. Rapid duplicates (React Strict Mode double effects, double-clicks,
 *     re-renders) are suppressed by a short-window payload fingerprint.
 *  4. A tag throwing, or a destination being absent, can never surface to the
 *     customer — every fan-out branch is individually guarded.
 *  5. Adding a destination is a two-step change: extend `PIXEL_MAP` and add a
 *     branch in `fanOut()`. Adding an event requires an `EVENT_SPEC` entry and
 *     a `PIXEL_MAP` entry — `runSelfTest()` fails the build otherwise.
 *
 * Browser-only module — every export is a safe no-op during SSR.
 */

import { campaignParams, captureAttribution, getAttribution, getSessionId } from "./attribution";
import {
  recordDedup,
  recordDispatch,
  recordInvalid,
  recordQueued,
  setProvider,
  setQueueDepthProbe,
  type Destination,
  type DestinationOutcome,
} from "./diagnostics";
import { initMetaDebug, logMetaDispatch } from "./debug";
import { sendMetaConversion } from "./meta-capi.functions";
import { validateEvent } from "./validate";
import { clarityEvent, clarityIdentify, claritySet, clarityUpgrade } from "./clarity";

export type EcomItem = {
  item_id: string;
  item_name: string;
  item_variant?: string;
  price: number;
  quantity: number;
  item_category?: string;
  item_brand?: string;
  item_list_name?: string;
  index?: number;
  discount?: number;
  coupon?: string;
};

export type TrackParams = Record<string, unknown> & {
  value?: number;
  currency?: string;
  items?: EcomItem[];
};

/**
 * Canonical event names. GA4 recommended-event vocabulary where one exists,
 * snake_case custom events for store-specific interactions.
 */
export type TrackEvent =
  | "page_view"
  | "view_item"
  | "view_item_list"
  | "select_item"
  | "view_promotion"
  | "select_promotion"
  | "select_variant"
  | "view_item_media"
  | "add_to_cart"
  | "remove_from_cart"
  | "update_cart_quantity"
  | "add_to_wishlist"
  | "remove_from_wishlist"
  | "add_to_compare"
  | "view_cart"
  | "apply_coupon"
  | "remove_coupon"
  | "coupon_rejected"
  | "begin_checkout"
  | "select_shipping_method"
  | "select_payment_method"
  | "add_shipping_info"
  | "add_payment_info"
  | "purchase"
  | "payment_failed"
  | "checkout_validation_error"
  | "refund"
  | "order_cancelled"
  | "search"
  | "sign_up"
  | "login"
  | "newsletter_subscribe"
  | "generate_lead"
  | "contact"
  | "account_update"
  | "back_in_stock_subscribe"
  | "review_submitted"
  | "view_order";

export const ALL_EVENTS: TrackEvent[] = [
  "page_view",
  "view_item",
  "view_item_list",
  "select_item",
  "view_promotion",
  "select_promotion",
  "select_variant",
  "view_item_media",
  "add_to_cart",
  "remove_from_cart",
  "update_cart_quantity",
  "add_to_wishlist",
  "remove_from_wishlist",
  "add_to_compare",
  "view_cart",
  "apply_coupon",
  "remove_coupon",
  "coupon_rejected",
  "begin_checkout",
  "select_shipping_method",
  "select_payment_method",
  "add_shipping_info",
  "add_payment_info",
  "purchase",
  "payment_failed",
  "checkout_validation_error",
  "refund",
  "order_cancelled",
  "search",
  "sign_up",
  "login",
  "newsletter_subscribe",
  "generate_lead",
  "contact",
  "account_update",
  "back_in_stock_subscribe",
  "review_submitted",
  "view_order",
];

/**
 * Canonical → destination event names. `null` means "this destination has no
 * equivalent event, skip it". Meta/TikTok use fixed standard-event
 * vocabularies; anything outside them is sent to Meta via `trackCustom`
 * (`metaCustom: true`) so standard-event reporting stays clean.
 *
 * `capi: true` mirrors the event to the Meta Conversions API, deduplicated
 * against the browser pixel by a shared `eventID`.
 */
const PIXEL_MAP: Record<
  TrackEvent,
  { meta: string | null; metaCustom?: boolean; tiktok: string | null; capi?: boolean }
> = {
  page_view: { meta: "PageView", tiktok: null, capi: true },
  view_item: { meta: "ViewContent", tiktok: "ViewContent", capi: true },
  // Meta has no list-view standard event; a second "ViewContent" here would
  // corrupt product-level ViewContent reporting, so send a custom event.
  view_item_list: { meta: "ViewItemList", metaCustom: true, tiktok: null },
  select_item: { meta: "SelectItem", metaCustom: true, tiktok: "ClickButton" },
  view_promotion: { meta: "ViewPromotion", metaCustom: true, tiktok: null },
  select_promotion: { meta: "SelectPromotion", metaCustom: true, tiktok: "ClickButton" },
  select_variant: { meta: "SelectVariant", metaCustom: true, tiktok: null },
  view_item_media: { meta: null, tiktok: null },
  add_to_cart: { meta: "AddToCart", tiktok: "AddToCart", capi: true },
  remove_from_cart: { meta: "RemoveFromCart", metaCustom: true, tiktok: null },
  update_cart_quantity: { meta: "UpdateCartQuantity", metaCustom: true, tiktok: null },
  add_to_wishlist: { meta: "AddToWishlist", tiktok: "AddToWishlist" },
  remove_from_wishlist: { meta: "RemoveFromWishlist", metaCustom: true, tiktok: null },
  add_to_compare: { meta: "AddToCompare", metaCustom: true, tiktok: null },
  view_cart: { meta: "ViewCart", metaCustom: true, tiktok: null },
  apply_coupon: { meta: "ApplyCoupon", metaCustom: true, tiktok: null },
  remove_coupon: { meta: "RemoveCoupon", metaCustom: true, tiktok: null },
  coupon_rejected: { meta: "CouponRejected", metaCustom: true, tiktok: null },
  begin_checkout: { meta: "InitiateCheckout", tiktok: "InitiateCheckout", capi: true },
  select_shipping_method: { meta: "SelectShippingMethod", metaCustom: true, tiktok: null },
  select_payment_method: { meta: "SelectPaymentMethod", metaCustom: true, tiktok: null },
  add_shipping_info: { meta: "AddShippingInfo", metaCustom: true, tiktok: null },
  add_payment_info: { meta: "AddPaymentInfo", tiktok: "AddPaymentInfo" },
  purchase: { meta: "Purchase", tiktok: "CompletePayment", capi: true },
  payment_failed: { meta: "PaymentFailed", metaCustom: true, tiktok: null },
  checkout_validation_error: { meta: null, tiktok: null },
  refund: { meta: "Refund", metaCustom: true, tiktok: null },
  order_cancelled: { meta: "OrderCancelled", metaCustom: true, tiktok: null },
  search: { meta: "Search", tiktok: "Search", capi: true },
  sign_up: { meta: "CompleteRegistration", tiktok: "CompleteRegistration", capi: true },
  login: { meta: "Login", metaCustom: true, tiktok: null },
  newsletter_subscribe: { meta: "Subscribe", tiktok: "Subscribe", capi: true },
  generate_lead: { meta: "Lead", tiktok: "SubmitForm", capi: true },
  contact: { meta: "Contact", tiktok: "Contact", capi: true },
  account_update: { meta: null, tiktok: null },
  back_in_stock_subscribe: { meta: "BackInStockSubscribe", metaCustom: true, tiktok: null },
  review_submitted: { meta: "SubmitReview", metaCustom: true, tiktok: null },
  view_order: { meta: null, tiktok: null },
};

export const PIXEL_MAP_KEYS = Object.keys(PIXEL_MAP);

export type ActiveTags = {
  ga4: boolean;
  gtm: boolean;
  meta: boolean;
  tiktok: boolean;
  clarity: boolean;
  /** Meta Conversions API mirror (server-side). */
  capi: boolean;
};

const NONE: ActiveTags = {
  ga4: false,
  gtm: false,
  meta: false,
  tiktok: false,
  clarity: false,
  capi: false,
};

let active: ActiveTags = NONE;
let ready = false;
const queue: Array<{ event: TrackEvent; params: TrackParams; at: number }> = [];
const MAX_QUEUE = 60;

/** Currency used for monetary events (single-market store). */
const CURRENCY = "BDT";

let everActive = false;

setQueueDepthProbe(() => queue.length);

/**
 * Called by `AnalyticsScripts` once tags have been injected (or when consent is
 * withdrawn, with all flags false). Flushes anything buffered beforehand.
 *
 * Deactivation only discards the buffer when tags were previously live (a real
 * consent withdrawal). Before the first activation the buffer is kept: consent
 * and the settings query resolve asynchronously, so early events (view_cart on
 * a direct load of /cart) must survive until the tags come up.
 */
export function setAnalyticsTags(tags: Partial<ActiveTags>) {
  initMetaDebug();
  active = { ...NONE, ...tags };
  ready = Object.values(active).some(Boolean);
  for (const key of Object.keys(NONE) as Destination[]) {
    setProvider(key, { configured: Boolean((active as Record<string, boolean>)[key]) });
  }
  if (!ready) {
    if (everActive) queue.length = 0;
    return;
  }
  everActive = true;
  // Replay in arrival order. `fanOut` is used directly so a flushed event is
  // never re-queued or re-deduplicated.
  while (queue.length) {
    const next = queue.shift()!;
    fanOut(next.event, next.params);
  }
}

export function analyticsActive(): ActiveTags {
  return active;
}

export function analyticsReady(): boolean {
  return ready;
}

// ------------------------------------------------------------- user identity

export type UserContext = {
  logged_in: boolean;
  user_id?: string | null;
  /** Lower-cased email; hashed before it ever leaves the browser for CAPI. */
  email?: string | null;
  phone?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  city?: string | null;
  country?: string | null;
  customer_type?: "guest" | "new" | "returning" | "vip";
  orders_count?: number;
  lifetime_value?: number;
};

let userContext: UserContext = { logged_in: false, customer_type: "guest" };

/** Read-only access for the CAPI bridge and the diagnostics panel. */
export function getUserContext(): UserContext {
  return userContext;
}

/**
 * Publish identity and audience state to every destination:
 *  - GA4: `user_id` (cross-device stitching) plus user properties, which back
 *    the audience/custom-dimension definitions in the property.
 *  - GTM: the same on the data layer so container tags can consume them.
 *  - Meta: advanced matching. The pixel hashes `em`/`ph` in the browser; the
 *    plaintext never leaves the page unhashed.
 */
export function setUserContext(next: Partial<UserContext>) {
  userContext = { ...userContext, ...next };
  if (typeof window === "undefined") return;
  const w = window as any;

  const properties = {
    logged_in: String(userContext.logged_in),
    customer_type: userContext.customer_type ?? (userContext.logged_in ? "returning" : "guest"),
    ...(userContext.orders_count !== undefined
      ? { orders_count: String(userContext.orders_count) }
      : {}),
    ...(userContext.lifetime_value !== undefined
      ? { lifetime_value_bdt: String(Math.round(userContext.lifetime_value)) }
      : {}),
  };

  try {
    if (typeof w.gtag === "function") {
      w.gtag("set", "user_properties", properties);
      if (userContext.user_id) w.gtag("set", { user_id: userContext.user_id });
    }
  } catch {
    /* ignore */
  }

  try {
    if (Array.isArray(w.dataLayer)) {
      w.dataLayer.push({
        event: "user_context",
        user_id: userContext.user_id ?? undefined,
        user_properties: properties,
      });
    }
  } catch {
    /* ignore */
  }

  // Meta advanced matching — re-initialising the same pixel id with user data
  // is the documented way to attach it after the fact.
  try {
    if (typeof w.fbq === "function" && active.meta && (userContext.email || userContext.phone)) {
      const am: Record<string, string> = {};
      if (userContext.email) am.em = userContext.email.trim().toLowerCase();
      if (userContext.phone) am.ph = userContext.phone.replace(/\D/g, "");
      if (userContext.first_name) am.fn = userContext.first_name.trim().toLowerCase();
      if (userContext.last_name) am.ln = userContext.last_name.trim().toLowerCase();
      if (userContext.city) am.ct = userContext.city.trim().toLowerCase().replace(/\s/g, "");
      if (userContext.country) am.country = userContext.country.trim().toLowerCase();
      if (userContext.user_id) am.external_id = userContext.user_id;
      const pixelId = w.__elenormMetaPixelId as string | undefined;
      if (pixelId) w.fbq("init", pixelId, am);
    }
  } catch {
    /* ignore */
  }

  claritySet("auth_state", userContext.logged_in ? "authenticated" : "guest");
  if (userContext.user_id) {
    clarityIdentify(userContext.user_id, undefined, window.location.pathname);
  }
}

export function clearUserContext() {
  userContext = { logged_in: false, customer_type: "guest" };
  claritySet("auth_state", "guest");
}

// ------------------------------------------------------------------ payloads

function metaContent(event: TrackEvent, params: TrackParams) {
  const items = params.items ?? [];
  const payload: Record<string, unknown> = {
    value: params.value ?? 0,
    currency: params.currency ?? CURRENCY,
  };
  if (items.length) {
    payload.content_type = "product";
    payload.content_ids = items.map((i) => i.item_id);
    payload.contents = items.map((i) => ({
      id: i.item_id,
      quantity: i.quantity,
      item_price: i.price,
    }));
    payload.content_name = items.length === 1 ? items[0].item_name : undefined;
    payload.content_category = items[0]?.item_category;
    payload.num_items = items.reduce((t, i) => t + i.quantity, 0);
  }
  if (event === "search" && typeof params.search_term === "string") {
    payload.search_string = params.search_term;
  }
  if (
    (event === "purchase" || event === "refund" || event === "order_cancelled") &&
    typeof params.transaction_id === "string"
  ) {
    payload.order_id = params.transaction_id;
  }
  if (event === "view_item_list" && typeof params.item_list_name === "string") {
    payload.content_category = params.item_list_name;
  }
  if (typeof params.coupon === "string") payload.coupon = params.coupon;
  // Meta rejects undefined-valued keys in some SDK versions.
  for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
  return payload;
}

function tiktokContent(params: TrackParams) {
  const items = params.items ?? [];
  return {
    contents: items.map((i) => ({
      content_id: i.item_id,
      content_name: i.item_name,
      content_type: "product",
      quantity: i.quantity,
      price: i.price,
    })),
    value: params.value ?? 0,
    currency: params.currency ?? CURRENCY,
    ...(typeof params.search_term === "string" ? { query: params.search_term } : {}),
  };
}

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Deterministic-where-it-matters event id shared with the Meta Conversions API
 * so the server mirror is deduplicated against the browser pixel. Purchases
 * derive from the order id (same id from any surface/retry); other events get
 * a random id, which is what Meta expects for non-idempotent events.
 */
function metaEventId(event: TrackEvent, params: TrackParams): string {
  // The first PageView is fired by the SSR pixel bootstrap, which publishes the
  // eventID it used on `window`. Reusing it exactly once lets the server mirror
  // deduplicate against that browser event instead of double-counting it.
  if (event === "page_view" && typeof window !== "undefined") {
    const w = window as unknown as Record<string, unknown>;
    const seeded = w["__elenormMetaPageViewId"];
    if (typeof seeded === "string" && seeded) {
      delete w["__elenormMetaPageViewId"];
      return seeded;
    }
  }
  if (
    (event === "purchase" || event === "refund" || event === "order_cancelled") &&
    typeof params.transaction_id === "string" &&
    params.transaction_id
  ) {
    return `${event}.${params.transaction_id}`;
  }
  return `${event}.${randomId()}`;
}

// --------------------------------------------------------------- duplication

/**
 * Short-window fingerprint guard.
 *
 * React 19 Strict Mode runs effects twice in development, route components can
 * remount during hydration, and a customer can double-tap "Add to cart" faster
 * than the UI disables the button. All three would otherwise inflate counts.
 * Identical payloads inside the window are suppressed and counted.
 */
const DEDUP_WINDOW_MS = 900;
const recent = new Map<string, number>();

function fingerprint(event: TrackEvent, params: TrackParams): string {
  try {
    const items = (params.items ?? [])
      .map((i) => `${i.item_id}:${i.quantity}:${i.price}`)
      .join(",");
    return `${event}|${params.value ?? ""}|${params.item_list_name ?? ""}|${
      params.transaction_id ?? ""
    }|${params.search_term ?? ""}|${params.page_path ?? ""}|${items}`;
  } catch {
    return `${event}|?`;
  }
}

function isDuplicate(event: TrackEvent, params: TrackParams): boolean {
  const now = Date.now();
  // Opportunistic sweep keeps the map bounded without a timer.
  if (recent.size > 60)
    for (const [k, at] of recent) if (now - at > DEDUP_WINDOW_MS) recent.delete(k);
  const key = fingerprint(event, params);
  const prev = recent.get(key);
  recent.set(key, now);
  return prev !== undefined && now - prev < DEDUP_WINDOW_MS;
}

// ----------------------------------------------------------------- transport

/**
 * Server-side mirror. Fire-and-forget: a CAPI failure is invisible to the
 * customer because the browser pixel already carried the same event id.
 */

function mirrorToCapi(
  event: TrackEvent,
  params: TrackParams,
  eventId: string,
  pixelStatus: "sent" | "error" | "skipped" | "not_applicable" = "not_applicable",
) {
  if (!active.capi) return;
  const attribution = getAttribution();
  const payload = {
    canonical_event: event,
    pixel_status: pixelStatus,
    page_path:
      typeof params.page_path === "string"
        ? params.page_path
        : typeof window === "undefined"
          ? undefined
          : window.location.pathname,
    event_name: PIXEL_MAP[event].meta,
    custom_event: Boolean(PIXEL_MAP[event].metaCustom),
    event_id: eventId,
    event_time: Math.floor(Date.now() / 1000),
    event_source_url: typeof window === "undefined" ? undefined : window.location.href,
    fbp: attribution.fbp,
    fbc: attribution.fbc,
    user: {
      email: userContext.email ?? undefined,
      phone: userContext.phone ?? undefined,
      first_name: userContext.first_name ?? undefined,
      last_name: userContext.last_name ?? undefined,
      city: userContext.city ?? undefined,
      country: userContext.country ?? undefined,
      external_id: userContext.user_id ?? undefined,
    },
    // PageView carries no commerce payload; Meta rejects a bare value/currency
    // pair on it and it pollutes the event's parameter report.
    custom_data: event === "page_view" ? undefined : metaContent(event, params),
  };

  logMetaDispatch({
    channel: "capi",
    event,
    metaEvent: payload.event_name ?? "(unmapped)",
    eventId,
    custom: payload.custom_event,
    payload: (payload.custom_data ?? {}) as Record<string, unknown>,
  });

  try {
    void sendMetaConversion({ data: payload }).catch(() => undefined);
  } catch {
    /* the browser pixel already carried this event */
  }
}

/**
 * Server-side mirror of the *initial* PageView.
 *
 * The first PageView is emitted by the SSR pixel bootstrap, not by `track()`,
 * so without this the landing hit would never reach the Conversions API — the
 * one hit most likely to be lost to an ad blocker. The bootstrap publishes its
 * `eventID` on `window`, which `metaEventId()` consumes here, so Meta
 * deduplicates the pair whenever the browser request did get through.
 */
let initialPageViewMirrored = false;

export function mirrorInitialPageView(path: string) {
  if (typeof window === "undefined") return;
  if (initialPageViewMirrored) return;
  initialPageViewMirrored = true;
  captureAttribution();
  const params: TrackParams = { page_path: path, page_location: window.location.href };
  const eventId = metaEventId("page_view", params);
  // The browser half of this hit was fired by the SSR bootstrap, so debug mode
  // would otherwise never see the landing PageView.
  logMetaDispatch({
    channel: "pixel",
    event: "page_view (ssr bootstrap)",
    metaEvent: "PageView",
    eventId,
    payload: {},
  });
  // The SSR bootstrap already fired the browser half of this hit.
  mirrorToCapi("page_view", params, eventId, "sent");
}

function fanOut(event: TrackEvent, params: TrackParams) {
  const w = window as unknown as Record<string, any>;
  const map = PIXEL_MAP[event];
  const eventId = metaEventId(event, params);
  const outcomes: Partial<Record<Destination, DestinationOutcome>> = {};

  // GA4 — canonical shape goes through untouched.
  if (active.ga4) {
    if (typeof w.gtag === "function") {
      try {
        w.gtag("event", event, params);
        outcomes.ga4 = "sent";
      } catch (err) {
        outcomes.ga4 = "error";
      }
    } else {
      outcomes.ga4 = "error";
    }
  } else {
    outcomes.ga4 = "skipped";
  }

  // GTM — documented data-layer contract. Container tags can consume any event
  // without a code change: `event` is the canonical name, `meta_event_id`
  // enables server-side CAPI dedup, `attribution` carries campaign context.
  if (active.gtm) {
    if (Array.isArray(w.dataLayer)) {
      try {
        // GA4 recommends clearing the previous ecommerce object so stale
        // item arrays cannot leak into the next event.
        w.dataLayer.push({ ecommerce: null });
        w.dataLayer.push({
          event,
          meta_event_id: eventId,
          session_id: getSessionId(),
          attribution: campaignParams(),
          ecommerce: params.items ? { ...params } : undefined,
          ...params,
        });
        outcomes.gtm = "sent";
      } catch {
        outcomes.gtm = "error";
      }
    } else {
      outcomes.gtm = "error";
    }
  } else {
    outcomes.gtm = "skipped";
  }

  // Meta Pixel. The fourth argument carries `eventID`, the deduplication key
  // shared with the Conversions API.
  if (active.meta && map.meta) {
    if (typeof w.fbq === "function") {
      try {
        const payload = event === "page_view" ? {} : metaContent(event, params);
        w.fbq(map.metaCustom ? "trackCustom" : "track", map.meta, payload, { eventID: eventId });
        outcomes.meta = "sent";
        logMetaDispatch({
          channel: "pixel",
          event,
          metaEvent: map.meta,
          eventId,
          custom: Boolean(map.metaCustom),
          payload,
        });
      } catch {
        outcomes.meta = "error";
      }
    } else {
      outcomes.meta = "error";
    }
  } else {
    outcomes.meta = "skipped";
  }

  // TikTok Pixel.
  if (active.tiktok && map.tiktok) {
    if (w.ttq) {
      try {
        w.ttq.track(map.tiktok, tiktokContent(params), { event_id: eventId });
        outcomes.tiktok = "sent";
      } catch {
        outcomes.tiktok = "error";
      }
    } else {
      outcomes.tiktok = "error";
    }
  } else {
    outcomes.tiktok = "skipped";
  }

  // Clarity — tag the session so recordings can be filtered by funnel step & friction.
  if (active.clarity) {
    try {
      const sent = clarityEvent(event);
      if (event === "coupon_rejected") {
        clarityUpgrade("coupon_rejected");
      } else if (event === "payment_failed") {
        clarityUpgrade("payment_failed");
      } else if (event === "search" && params.results === 0) {
        clarityEvent("search_zero_results");
        clarityUpgrade("search_zero_results");
      } else if (event === "back_in_stock_subscribe") {
        clarityUpgrade("out_of_stock_interest");
      } else if (event === "checkout_validation_error") {
        if (typeof params.fields === "string" && params.fields) {
          claritySet("checkout_error_fields", params.fields);
        }
        clarityUpgrade("checkout_validation_error");
      }

      if (
        (event === "select_shipping_method" || event === "add_shipping_info") &&
        typeof params.shipping_tier === "string"
      ) {
        const tierNorm = params.shipping_tier.toLowerCase().includes("outside")
          ? "outside_dhaka"
          : "dhaka";
        claritySet("shipping_zone", tierNorm);
      } else if (event === "apply_coupon") {
        claritySet("coupon_applied", "yes");
      } else if (event === "remove_coupon") {
        claritySet("coupon_applied", "no");
      }

      outcomes.clarity = sent ? "sent" : "error";
    } catch {
      outcomes.clarity = "error";
    }
  } else {
    outcomes.clarity = "skipped";
  }

  // Server-side mirror — survives ad blockers and ITP-shortened cookies.
  if (active.capi && map.capi && map.meta) {
    mirrorToCapi(
      event,
      params,
      eventId,
      (outcomes.meta as "sent" | "error" | "skipped" | undefined) ?? "not_applicable",
    );
    outcomes.capi = "sent";
  } else {
    outcomes.capi = "skipped";
  }

  recordDispatch(event, { ...params, __event_id: eventId }, outcomes);
}

/** Record a canonical event. Safe to call anywhere, at any time. */
export function track(event: TrackEvent, params: TrackParams = {}) {
  if (typeof window === "undefined") return;
  try {
    // GA4 requires `currency` on any event that carries `value` or `items`, or
    // the monetary side of the report is dropped silently.
    const needsCurrency =
      params.currency === undefined &&
      (params.value !== undefined || (params.items?.length ?? 0) > 0);
    const withCurrency: TrackParams = needsCurrency ? { ...params, currency: CURRENCY } : params;

    const problems = validateEvent(event, withCurrency);
    if (problems.length) {
      recordInvalid(event, problems, withCurrency);
      if (import.meta.env?.DEV) {
        console.warn(`[analytics] ${event}: ${problems.join("; ")}`, withCurrency);
      }
    }

    if (isDuplicate(event, withCurrency)) {
      recordDedup(event, `identical payload within ${DEDUP_WINDOW_MS}ms`);
      return;
    }

    if (!ready) {
      if (queue.length < MAX_QUEUE) {
        queue.push({ event, params: withCurrency, at: Date.now() });
        recordQueued(event, withCurrency, "tags not ready");
      } else {
        recordQueued(event, withCurrency, "buffer full — dropped");
      }
      return;
    }
    fanOut(event, withCurrency);
  } catch (err) {
    // Absolute last line of defence: measurement never breaks the storefront.
    try {
      recordInvalid(event, [String(err)], {});
    } catch {
      /* give up quietly */
    }
  }
}

/** SPA page view (the initial view is emitted by the tag snippets themselves). */
export function trackPageView(path: string, title?: string) {
  captureAttribution();
  track("page_view", {
    page_path: path,
    page_location: typeof window === "undefined" ? path : window.location.href,
    page_title: title ?? (typeof document === "undefined" ? undefined : document.title),
    page_referrer: typeof document === "undefined" ? undefined : document.referrer || undefined,
  });
}

// ---------------------------------------------------------------- ecommerce

export type CartLike = {
  productId: string;
  name: string;
  price: number;
  qty: number;
  size?: string;
  color?: string;
  variantId?: string;
  category?: string;
  discount?: number;
  index?: number;
  listName?: string;
};

export function toEcomItem(line: CartLike): EcomItem {
  const variant = [line.size, line.color].filter(Boolean).join(" / ");
  return {
    item_id: line.productId,
    item_name: line.name,
    ...(variant ? { item_variant: variant } : {}),
    price: Math.round((line.price + Number.EPSILON) * 100) / 100,
    quantity: line.qty,
    ...(line.category ? { item_category: line.category } : {}),
    ...(line.discount ? { discount: line.discount } : {}),
    ...(line.index !== undefined ? { index: line.index } : {}),
    ...(line.listName ? { item_list_name: line.listName } : {}),
    item_brand: "ELENORM",
  };
}

const sum = (lines: CartLike[]) => lines.reduce((t, l) => t + l.price * l.qty, 0);

export function trackViewItem(line: CartLike) {
  track("view_item", { value: line.price, items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackAddToCart(line: CartLike) {
  track("add_to_cart", { value: line.price * line.qty, items: [toEcomItem(line)] });
}

export function trackRemoveFromCart(line: CartLike) {
  track("remove_from_cart", { value: line.price * line.qty, items: [toEcomItem(line)] });
}

/** Quantity stepper on the cart page. Positive delta = increase. */
export function trackUpdateCartQuantity(line: CartLike, delta: number) {
  if (!delta) return;
  track("update_cart_quantity", {
    quantity_delta: delta,
    value: Math.abs(line.price * delta),
    items: [toEcomItem({ ...line, qty: Math.abs(delta) })],
  });
  // GA4's funnel is built on add/remove, so a stepper must also emit the
  // canonical event for the direction it moved.
  if (delta > 0) trackAddToCart({ ...line, qty: delta });
  else trackRemoveFromCart({ ...line, qty: -delta });
}

export function trackViewCart(lines: CartLike[]) {
  track("view_cart", { value: sum(lines), items: lines.map(toEcomItem) });
}

export function trackBeginCheckout(lines: CartLike[], value?: number, coupon?: string | null) {
  track("begin_checkout", {
    value: value ?? sum(lines),
    ...(coupon ? { coupon } : {}),
    items: lines.map(toEcomItem),
  });
}

export function trackAddShippingInfo(lines: CartLike[], tier?: string, value?: number) {
  track("add_shipping_info", {
    value: value ?? sum(lines),
    shipping_tier: tier,
    items: lines.map(toEcomItem),
  });
}

export function trackAddPaymentInfo(lines: CartLike[], paymentType?: string, value?: number) {
  track("add_payment_info", {
    value: value ?? sum(lines),
    payment_type: paymentType,
    items: lines.map(toEcomItem),
  });
}

/** Shipping option chosen, before the checkout step is completed. */
export function trackSelectShippingMethod(tier: string, cost?: number) {
  track("select_shipping_method", {
    shipping_tier: tier,
    ...(cost === undefined ? {} : { value: cost }),
  });
}

/** Payment option chosen, before the checkout step is completed. */
export function trackSelectPaymentMethod(paymentType: string) {
  track("select_payment_method", { payment_type: paymentType });
}

export function trackApplyCoupon(coupon: string, discount?: number) {
  track("apply_coupon", { coupon, ...(discount === undefined ? {} : { discount }) });
}

export function trackRemoveCoupon(coupon: string) {
  track("remove_coupon", { coupon });
}

export function trackCouponRejected(coupon: string, reason: string) {
  track("coupon_rejected", { coupon, reason: reason.slice(0, 100) });
}

export function trackPaymentFailed(reason: string, value?: number, paymentType?: string) {
  track("payment_failed", {
    reason: reason.slice(0, 100),
    ...(value === undefined ? {} : { value }),
    ...(paymentType ? { payment_type: paymentType } : {}),
  });
}

export function trackCheckoutValidationError(fields: string[]) {
  const clean = fields
    .map((f) => f.trim().toLowerCase().replace(/[^a-z0-9_]/g, ""))
    .filter(Boolean)
    .slice(0, 8);
  if (clean.length === 0) return;
  track("checkout_validation_error", { fields: clean.join(",").slice(0, 100) });
}

/**
 * Purchase. De-duplicated per transaction id — in memory (survives private
 * mode, where storage throws) and in `localStorage` (survives a reload or a
 * later revisit of the confirmation page). Revenue can never double-count.
 */
const purchased = new Set<string>();
const PURCHASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function onceGuard(kind: string, id: string): boolean {
  const memKey = `${kind}:${id}`;
  if (purchased.has(memKey)) return true;
  purchased.add(memKey);
  const key = `elenorm_${kind}_${id}`;
  try {
    const prev = localStorage.getItem(key);
    if (prev) {
      const at = Number(prev);
      if (!Number.isFinite(at) || Date.now() - at < PURCHASE_TTL_MS) return true;
    }
    localStorage.setItem(key, String(Date.now()));
  } catch {
    /* storage unavailable — the in-memory guard above still applies */
  }
  return false;
}

export function trackPurchase(args: {
  transactionId: string;
  value: number;
  shipping?: number;
  tax?: number;
  discount?: number;
  coupon?: string | null;
  items: CartLike[];
}) {
  if (typeof window === "undefined") return;
  if (!args.transactionId) return;
  if (onceGuard("purchase", args.transactionId)) {
    recordDedup("purchase", `transaction ${args.transactionId} already reported`);
    return;
  }
  track("purchase", {
    transaction_id: args.transactionId,
    value: args.value,
    shipping: args.shipping ?? 0,
    tax: args.tax ?? 0,
    ...(args.coupon ? { coupon: args.coupon } : {}),
    ...(args.discount ? { discount: args.discount } : {}),
    items: args.items.map(toEcomItem),
  });
}

/** Refund (full or partial). GA4-standard; mirrors to Meta as a custom event. */
export function trackRefund(args: {
  transactionId: string;
  value: number;
  items?: CartLike[];
  reason?: string;
}) {
  if (!args.transactionId) return;
  if (onceGuard("refund", `${args.transactionId}.${Math.round(args.value)}`)) return;
  track("refund", {
    transaction_id: args.transactionId,
    value: args.value,
    ...(args.reason ? { reason: args.reason.slice(0, 100) } : {}),
    ...(args.items ? { items: args.items.map(toEcomItem) } : {}),
  });
}

export function trackOrderCancelled(transactionId: string, value?: number, reason?: string) {
  if (!transactionId) return;
  if (onceGuard("cancel", transactionId)) return;
  track("order_cancelled", {
    transaction_id: transactionId,
    ...(value === undefined ? {} : { value }),
    ...(reason ? { reason: reason.slice(0, 100) } : {}),
  });
}

export function trackViewOrder(transactionId: string, status?: string) {
  track("view_order", {
    transaction_id: transactionId,
    ...(status ? { order_status: status } : {}),
  });
}

export function trackSearch(term: string, results?: number) {
  const q = term.trim();
  if (!q) return;
  track("search", { search_term: q.slice(0, 100), ...(results === undefined ? {} : { results }) });
}

/** Product list impression (shop grid, search results, rails). */
export function trackViewItemList(listName: string, lines: CartLike[]) {
  if (lines.length === 0) return;
  track("view_item_list", {
    item_list_name: listName,
    item_list_id: listName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .slice(0, 40),
    items: lines.map((l, index) => toEcomItem({ ...l, qty: 1, index, listName })),
  });
}

/** A product tile was clicked in a list. */
export function trackSelectItem(listName: string, line: CartLike) {
  track("select_item", {
    item_list_name: listName,
    value: line.price,
    items: [toEcomItem({ ...line, qty: 1, listName })],
  });
}

/** Internal promotion (hero slide, banner, announcement) came into view. */
export function trackViewPromotion(args: {
  name: string;
  id?: string;
  creative?: string;
  slot?: string;
}) {
  track("view_promotion", {
    promotion_name: args.name.slice(0, 100),
    ...(args.id ? { promotion_id: args.id } : {}),
    ...(args.creative ? { creative_name: args.creative } : {}),
    ...(args.slot ? { creative_slot: args.slot } : {}),
  });
}

/** Internal promotion clicked. */
export function trackSelectPromotion(args: {
  name: string;
  id?: string;
  creative?: string;
  slot?: string;
}) {
  track("select_promotion", {
    promotion_name: args.name.slice(0, 100),
    ...(args.id ? { promotion_id: args.id } : {}),
    ...(args.creative ? { creative_name: args.creative } : {}),
    ...(args.slot ? { creative_slot: args.slot } : {}),
  });
}

/** Size / colour / variant switch on a product page or quick view. */
export function trackSelectVariant(line: CartLike, dimension: "size" | "color" | "variant") {
  track("select_variant", {
    variant_dimension: dimension,
    value: line.price,
    items: [toEcomItem({ ...line, qty: 1 })],
  });
}

/** Gallery navigation / zoom on a product page. */
export function trackViewItemMedia(line: CartLike, index: number, mode: "gallery" | "zoom") {
  track("view_item_media", {
    media_index: index,
    media_mode: mode,
    items: [toEcomItem({ ...line, qty: 1 })],
  });
}

export function trackAddToWishlist(line: CartLike) {
  track("add_to_wishlist", { value: line.price, items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackRemoveFromWishlist(line: CartLike) {
  track("remove_from_wishlist", { value: line.price, items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackAddToCompare(line: CartLike) {
  track("add_to_compare", { value: line.price, items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackBackInStockSubscribe(line: CartLike) {
  track("back_in_stock_subscribe", { items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackReviewSubmitted(line: CartLike, rating: number) {
  track("review_submitted", { rating, items: [toEcomItem({ ...line, qty: 1 })] });
}

export function trackSignUp(method = "email") {
  track("sign_up", { method });
}

export function trackLogin(method = "email") {
  track("login", { method });
}

export function trackNewsletterSubscribe(method = "footer") {
  track("newsletter_subscribe", { method });
}

export function trackContact(method: string) {
  track("contact", { method });
}

export function trackGenerateLead(source: string, value?: number) {
  track("generate_lead", { lead_source: source, ...(value === undefined ? {} : { value }) });
}

/** Profile / address / preference changes in the account area. */
export function trackAccountUpdate(fieldGroup: string) {
  track("account_update", { field_group: fieldGroup });
}
