/**
 * Analytics diagnostics bus.
 *
 * Everything the measurement layer does is recorded here: script load results,
 * consent transitions, each dispatched event with its per-destination outcome,
 * queued/deduplicated/failed counts, and validation problems. The admin
 * Analytics Diagnostics panel renders this snapshot live, and it can be
 * exported as JSON for a support ticket.
 *
 * Constraints this module respects:
 *  - Memory-bounded: a fixed-size ring buffer, so a long session can't grow
 *    unbounded (a real risk on a storefront tab left open all day).
 *  - Never throws: a diagnostics failure must never break a checkout.
 *  - PII-safe: payload previews are masked before they are stored, so an
 *    exported log can be shared without leaking a customer's email or address.
 *
 * Browser-only module; safe no-ops during SSR.
 */

export type Destination = "ga4" | "gtm" | "meta" | "tiktok" | "clarity" | "capi";

export type DestinationOutcome = "sent" | "skipped" | "error" | "retried";

export type DiagKind =
  | "event" // an event was fanned out
  | "queued" // buffered before consent/tags were ready
  | "dedup" // suppressed as a duplicate
  | "invalid" // failed payload validation
  | "script" // a tag script loaded or failed
  | "consent" // consent state changed
  | "error"; // an unexpected failure inside the layer

export type DiagEntry = {
  id: string;
  ts: number;
  kind: DiagKind;
  label: string;
  detail?: string;
  destinations?: Partial<Record<Destination, DestinationOutcome>>;
  /** Masked payload preview. */
  payload?: Record<string, unknown>;
};

export type ProviderStatus = {
  id: Destination;
  configured: boolean;
  /** Script tag injected (or SDK global present). */
  loaded: boolean;
  failed?: boolean;
  version?: string;
  detail?: string;
};

export type DiagCounters = {
  dispatched: number;
  queued: number;
  deduped: number;
  invalid: number;
  failed: number;
  retried: number;
  byEvent: Record<string, number>;
  byDestination: Record<string, number>;
};

const MAX_ENTRIES = 250;

const entries: DiagEntry[] = [];
const counters: DiagCounters = {
  dispatched: 0,
  queued: 0,
  deduped: 0,
  invalid: 0,
  failed: 0,
  retried: 0,
  byEvent: {},
  byDestination: {},
};
let providers: Record<string, ProviderStatus> = {};
let consentState: { analytics: boolean; marketing: boolean; required: boolean; raw?: unknown } = {
  analytics: false,
  marketing: false,
  required: true,
};

const listeners = new Set<() => void>();
let notifyScheduled = false;

function notify() {
  if (notifyScheduled) return;
  notifyScheduled = true;
  const run = () => {
    notifyScheduled = false;
    for (const l of Array.from(listeners)) {
      try {
        l();
      } catch {
        /* a broken subscriber must not stop the others */
      }
    }
  };
  // Coalesce bursts (a product page can emit several events in one tick).
  if (typeof queueMicrotask === "function") queueMicrotask(run);
  else setTimeout(run, 0);
}

/** Keys whose values must never be stored in a diagnostics log. */
const PII_KEYS =
  /^(em|ph|fn|ln|email|e_mail|phone|mobile|name|full_name|first_name|last_name|address|address1|address2|street|city_line|postcode|zip|note|customer_note|password|token|access_token|ip|user_agent|external_id|client_ip_address|client_user_agent)$/i;

function maskValue(v: unknown): unknown {
  if (typeof v === "string") {
    if (v.length <= 2) return "••";
    return `${v.slice(0, 2)}••${v.length > 6 ? v.slice(-2) : ""}`;
  }
  if (typeof v === "number") return "•number•";
  return "••";
}

/** Deep-mask a payload for display. Arrays are truncated to keep logs small. */
export function maskPayload(input: unknown, depth = 0): any {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    const head = input.slice(0, 5).map((v) => maskPayload(v, depth + 1));
    return input.length > 5 ? [...head, `…+${input.length - 5} more`] : head;
  }
  if (typeof input === "object") {
    if (depth > 3) return "…";
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = PII_KEYS.test(k) ? maskValue(v) : maskPayload(v, depth + 1);
    }
    return out;
  }
  return input;
}

function push(entry: Omit<DiagEntry, "id" | "ts">) {
  try {
    entries.push({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      ts: Date.now(),
      ...entry,
    });
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    notify();
  } catch {
    /* never throw from diagnostics */
  }
}

// ------------------------------------------------------------------ recorders

export function recordDispatch(
  event: string,
  payload: Record<string, unknown>,
  destinations: Partial<Record<Destination, DestinationOutcome>>,
) {
  counters.dispatched += 1;
  counters.byEvent[event] = (counters.byEvent[event] ?? 0) + 1;
  for (const [dest, outcome] of Object.entries(destinations)) {
    if (outcome === "sent") counters.byDestination[dest] = (counters.byDestination[dest] ?? 0) + 1;
    if (outcome === "error") counters.failed += 1;
    if (outcome === "retried") counters.retried += 1;
  }
  push({ kind: "event", label: event, destinations, payload: maskPayload(payload) });
}

export function recordQueued(event: string, payload: Record<string, unknown>, reason: string) {
  counters.queued += 1;
  push({ kind: "queued", label: event, detail: reason, payload: maskPayload(payload) });
}

export function recordDedup(event: string, reason: string) {
  counters.deduped += 1;
  push({ kind: "dedup", label: event, detail: reason });
}

export function recordInvalid(event: string, problems: string[], payload: Record<string, unknown>) {
  counters.invalid += 1;
  push({
    kind: "invalid",
    label: event,
    detail: problems.join("; "),
    payload: maskPayload(payload),
  });
}

export function recordError(label: string, detail: string) {
  counters.failed += 1;
  push({ kind: "error", label, detail });
}

export function recordScript(id: Destination, ok: boolean, detail?: string) {
  setProvider(id, { loaded: ok, failed: !ok, ...(detail ? { detail } : {}) });
  push({
    kind: "script",
    label: `${id} ${ok ? "loaded" : "failed"}`,
    ...(detail ? { detail } : {}),
  });
}

export function recordConsent(state: {
  analytics: boolean;
  marketing: boolean;
  required: boolean;
  raw?: unknown;
}) {
  const changed =
    consentState.analytics !== state.analytics ||
    consentState.marketing !== state.marketing ||
    consentState.required !== state.required;
  consentState = state;
  if (changed) {
    push({
      kind: "consent",
      label: state.required ? "consent required" : "consent not required",
      detail: `analytics=${state.analytics} marketing=${state.marketing}`,
    });
  } else {
    notify();
  }
}

export function setProvider(id: Destination, patch: Partial<Omit<ProviderStatus, "id">>) {
  const base: ProviderStatus = providers[id] ?? { id, configured: false, loaded: false };
  providers = { ...providers, [id]: { ...base, ...patch, id } };
  notify();
}

// -------------------------------------------------------------------- reading

export type DiagSnapshot = {
  entries: DiagEntry[];
  counters: DiagCounters;
  providers: ProviderStatus[];
  consent: typeof consentState;
  queueDepth: number;
  takenAt: number;
};

let queueDepthGetter: () => number = () => 0;
/** Wired by the tracking layer so the panel can show the live buffer depth. */
export function setQueueDepthProbe(fn: () => number) {
  queueDepthGetter = fn;
}

export function getDiagnostics(): DiagSnapshot {
  return {
    entries: [...entries].reverse(),
    counters: {
      ...counters,
      byEvent: { ...counters.byEvent },
      byDestination: { ...counters.byDestination },
    },
    providers: Object.values(providers),
    consent: consentState,
    queueDepth: (() => {
      try {
        return queueDepthGetter();
      } catch {
        return 0;
      }
    })(),
    takenAt: Date.now(),
  };
}

export function subscribeDiagnostics(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function clearDiagnostics() {
  entries.length = 0;
  counters.dispatched = 0;
  counters.queued = 0;
  counters.deduped = 0;
  counters.invalid = 0;
  counters.failed = 0;
  counters.retried = 0;
  counters.byEvent = {};
  counters.byDestination = {};
  notify();
}

/** Environment facts worth having in a bug report. */
export function environmentInfo() {
  if (typeof window === "undefined") return {};
  const w = window as any;
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  return {
    url: window.location.href,
    online: nav?.onLine,
    do_not_track: nav?.doNotTrack ?? (w.doNotTrack as string | undefined),
    cookies_enabled: nav?.cookieEnabled,
    language: nav?.language,
    user_agent_masked: nav?.userAgent ? `${nav.userAgent.slice(0, 40)}…` : undefined,
    globals: {
      gtag: typeof w.gtag,
      dataLayer: Array.isArray(w.dataLayer) ? w.dataLayer.length : "absent",
      fbq: typeof w.fbq,
      ttq: typeof w.ttq,
      clarity: typeof w.clarity,
    },
    fbq_version: w.fbq?.version,
    pixels: (() => {
      try {
        return w.fbq?.getState?.().pixels?.map((p: any) => p.id) ?? [];
      } catch {
        return [];
      }
    })(),
  };
}

export function exportDiagnostics(): string {
  const snap = getDiagnostics();
  return JSON.stringify(
    { generated_at: new Date().toISOString(), environment: environmentInfo(), ...snap },
    null,
    2,
  );
}
