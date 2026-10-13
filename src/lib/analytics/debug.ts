/**
 * Meta Pixel debug mode.
 *
 * When enabled, every Meta-bound dispatch (browser pixel + Conversions API
 * mirror) is printed to the console with its full payload — eventID, currency,
 * value, content_type, content_ids, contents — and pushed into an in-memory
 * ring buffer so a support engineer can copy the whole trace out of a real
 * session. Disabled by default: the check is a single boolean read, so it is
 * free on the hot path for customers.
 *
 * Enable it in three ways:
 *   1. `?analytics_debug=1` on any URL (sticky for the browser profile)
 *   2. `localStorage.setItem("elenorm.analytics.debug", "1")`
 *   3. `window.__elenormAnalyticsDebug(true)` from the console
 * Disable with `?analytics_debug=0` or `window.__elenormAnalyticsDebug(false)`.
 */

const STORAGE_KEY = "elenorm.analytics.debug";
const MAX_LOG = 100;

export type MetaDebugChannel = "pixel" | "capi";

export type MetaDebugEntry = {
  at: number;
  channel: MetaDebugChannel;
  /** Meta event name actually sent (`PageView`, `AddToCart`, …). */
  metaEvent: string;
  /** Canonical internal event name (`page_view`, `add_to_cart`, …). */
  event: string;
  eventId: string;
  custom: boolean;
  currency?: unknown;
  value?: unknown;
  content_type?: unknown;
  content_ids?: unknown;
  contents?: unknown;
  /** Everything Meta received, verbatim. */
  payload: Record<string, unknown>;
  /** Missing/suspicious fields Events Manager would complain about. */
  warnings: string[];
};

let enabled = false;
const log: MetaDebugEntry[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      /* a broken listener must not break measurement */
    }
  }
}

export function subscribeMetaDebug(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function isMetaDebug(): boolean {
  return enabled;
}

export function setMetaDebug(on: boolean) {
  enabled = on;
  try {
    if (typeof localStorage !== "undefined") {
      if (on) localStorage.setItem(STORAGE_KEY, "1");
      else localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    /* private mode — keep the in-memory flag */
  }
  if (on) {
    // eslint-disable-next-line no-console
    console.info(
      "%c[meta-debug] enabled",
      "color:#000;background:#fff;border:1px solid #000;padding:1px 4px",
      "— every Meta Pixel/CAPI payload will be logged. window.__elenormMetaDebugLog() dumps the trace.",
    );
  }
  notify();
}

export function getMetaDebugLog(): MetaDebugEntry[] {
  return [...log].reverse();
}

export function clearMetaDebugLog() {
  log.length = 0;
  notify();
}

/** Called once by the tracking layer during boot. Safe to call repeatedly. */
export function initMetaDebug() {
  if (typeof window === "undefined") return;
  try {
    const q = new URLSearchParams(window.location.search).get("analytics_debug");
    if (q === "1" || q === "true") setMetaDebug(true);
    else if (q === "0" || q === "false") setMetaDebug(false);
    else if (localStorage.getItem(STORAGE_KEY) === "1") enabled = true;
  } catch {
    /* ignore */
  }
  const w = window as unknown as Record<string, unknown>;
  w["__elenormAnalyticsDebug"] = (on = true) => setMetaDebug(Boolean(on));
  w["__elenormMetaDebugLog"] = () => getMetaDebugLog();
}

/** Events Manager rejects or degrades these, so surface them loudly. */
function auditPayload(metaEvent: string, payload: Record<string, unknown>, eventId: string): string[] {
  const warnings: string[] = [];
  if (!eventId) warnings.push("missing eventID — browser/CAPI dedup impossible");
  const commerce = metaEvent !== "PageView";
  if (commerce) {
    if (payload["currency"] === undefined) warnings.push("missing currency");
    if (payload["value"] === undefined) warnings.push("missing value");
    else if (typeof payload["value"] !== "number" || Number.isNaN(payload["value"] as number))
      warnings.push("value is not a finite number");
    const ids = payload["content_ids"];
    if (metaEvent !== "Search" && metaEvent !== "Lead" && metaEvent !== "CompleteRegistration") {
      if (!Array.isArray(ids) || ids.length === 0) warnings.push("missing content_ids");
      if (payload["content_type"] === undefined) warnings.push("missing content_type");
    }
    const contents = payload["contents"];
    if (Array.isArray(contents)) {
      for (const c of contents as Array<Record<string, unknown>>) {
        if (!c || c["id"] === undefined) warnings.push("contents entry without id");
        else if (c["quantity"] === undefined || c["item_price"] === undefined)
          warnings.push(`contents[${String(c["id"])}] missing quantity/item_price`);
      }
    }
  }
  return warnings;
}

/**
 * Record one Meta-bound dispatch. No-op unless debug mode is on, so callers can
 * invoke it unconditionally.
 */
export function logMetaDispatch(input: {
  channel: MetaDebugChannel;
  event: string;
  metaEvent: string;
  eventId: string;
  custom?: boolean;
  payload: Record<string, unknown> | undefined;
}) {
  if (!enabled) return;
  const payload = input.payload ?? {};
  const entry: MetaDebugEntry = {
    at: Date.now(),
    channel: input.channel,
    event: input.event,
    metaEvent: input.metaEvent,
    eventId: input.eventId,
    custom: Boolean(input.custom),
    currency: payload["currency"],
    value: payload["value"],
    content_type: payload["content_type"],
    content_ids: payload["content_ids"],
    contents: payload["contents"],
    payload,
    warnings: auditPayload(input.metaEvent, payload, input.eventId),
  };
  log.push(entry);
  if (log.length > MAX_LOG) log.shift();

  const tag = input.channel === "pixel" ? "fbq" : "CAPI";
  const bad = entry.warnings.length > 0;
  try {
    // eslint-disable-next-line no-console
    console.groupCollapsed(
      `%c[meta-debug]%c ${tag} ${entry.metaEvent}${input.custom ? " (custom)" : ""} ${
        bad ? "⚠︎" : "✓"
      }`,
      `color:#fff;background:${bad ? "#7f1d1d" : "#000"};padding:1px 4px`,
      "color:inherit",
    );
    // eslint-disable-next-line no-console
    console.log("eventID:", entry.eventId, "| internal event:", entry.event);
    // eslint-disable-next-line no-console
    console.log("currency:", entry.currency, "| value:", entry.value, "| content_type:", entry.content_type);
    // eslint-disable-next-line no-console
    console.log("content_ids:", entry.content_ids);
    // eslint-disable-next-line no-console
    console.log("contents:", entry.contents);
    // eslint-disable-next-line no-console
    console.log("full payload:", payload);
    if (bad) {
      // eslint-disable-next-line no-console
      console.warn("payload problems:", entry.warnings);
    }
    // eslint-disable-next-line no-console
    console.groupEnd();
  } catch {
    /* console shapes differ across browsers — the buffer still has it */
  }
  notify();
}
