/**
 * Attribution capture and persistence.
 *
 * Ad platforms drop their click identifiers in the landing URL and expect them
 * back on the conversion — which, for this storefront, can happen days later on
 * a different page after several client-side navigations. GA4/Meta cookies
 * mostly handle this on their own, but only if their scripts were allowed to
 * load on the *landing* page. Because tags here are consent-gated, the landing
 * URL is frequently gone by the time a tag exists, so we snapshot the campaign
 * context ourselves and replay it into every downstream payload (and into the
 * Conversions API, which has no cookies at all).
 *
 * Two touches are kept:
 *   first — never overwritten, for lifetime / assisted-conversion reporting.
 *   last  — overwritten by any new campaign-bearing URL, matches GA4's
 *           last-non-direct model closely enough to reconcile reports.
 *
 * Browser-only module: every export is a safe no-op during SSR.
 */

const FIRST_KEY = "elenorm_attr_first";
const LAST_KEY = "elenorm_attr_last";
const SESSION_KEY = "elenorm_attr_session";

/** Campaign params we persist. Order matters only for readability. */
const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
] as const;

/** Click identifiers, per destination. */
const CLICK_KEYS = [
  "gclid", // Google Ads
  "gbraid", // Google Ads, iOS app→web
  "wbraid", // Google Ads, web→app
  "dclid", // Display & Video 360
  "fbclid", // Meta
  "ttclid", // TikTok
  "msclkid", // Microsoft Ads
  "twclid", // X/Twitter
  "li_fat_id", // LinkedIn
  "irclickid", // Impact
] as const;

export type Touch = {
  at: number;
  landing_page: string;
  referrer: string;
} & Partial<Record<(typeof UTM_KEYS)[number] | (typeof CLICK_KEYS)[number], string>>;

export type Attribution = {
  first?: Touch;
  last?: Touch;
  /** Stable id for this browsing session (30 min inactivity window). */
  session_id: string;
  /** Meta browser id cookie (`_fbp`), needed for Conversions API matching. */
  fbp?: string;
  /** Meta click id cookie (`_fbc`), synthesised from `fbclid` when absent. */
  fbc?: string;
  /** GA4 client id parsed out of the `_ga` cookie, for cross-checking/debug. */
  ga_client_id?: string;
  /** GA4 session id parsed out of the `_ga_<container>` cookie. */
  ga_session_id?: string;
};

const isBrowser = () => typeof window !== "undefined" && typeof document !== "undefined";

function readJson<T>(store: Storage | null, key: string): T | undefined {
  try {
    const raw = store?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(store: Storage | null, key: string, value: unknown) {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — attribution degrades to in-memory only */
  }
}

const local = () => {
  try {
    return isBrowser() ? window.localStorage : null;
  } catch {
    return null;
  }
};
const session = () => {
  try {
    return isBrowser() ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

// In-memory mirrors so attribution still works when storage throws (Safari
// private mode, cookie-blocking extensions).
let memFirst: Touch | undefined;
let memLast: Touch | undefined;
let memSession: { id: string; at: number } | undefined;

export function readCookie(name: string): string | undefined {
  if (!isBrowser()) return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const SESSION_TTL_MS = 30 * 60 * 1000;

/** Session id shared by GA4-parallel reporting, CAPI events and diagnostics. */
export function getSessionId(): string {
  const now = Date.now();
  const stored = memSession ?? readJson<{ id: string; at: number }>(session(), SESSION_KEY);
  if (stored && now - stored.at < SESSION_TTL_MS) {
    const next = { id: stored.id, at: now };
    memSession = next;
    writeJson(session(), SESSION_KEY, next);
    return stored.id;
  }
  const next = { id: randomId(), at: now };
  memSession = next;
  writeJson(session(), SESSION_KEY, next);
  return next.id;
}

function touchFromUrl(url: URL): Touch | null {
  const out: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = url.searchParams.get(k);
    if (v) out[k] = v.slice(0, 200);
  }
  for (const k of CLICK_KEYS) {
    const v = url.searchParams.get(k);
    if (v) out[k] = v.slice(0, 400);
  }
  if (Object.keys(out).length === 0) return null;
  return {
    at: Date.now(),
    landing_page: `${url.pathname}${url.search}`.slice(0, 500),
    referrer: (isBrowser() ? document.referrer : "").slice(0, 500),
    ...out,
  } as Touch;
}

/**
 * Meta's `_fbc` cookie format: `fb.<subdomainIndex>.<timestamp>.<fbclid>`.
 * The pixel writes it itself, but only once it has loaded — which, under
 * consent gating, may be after the click id has left the URL. Synthesising it
 * keeps click attribution intact for the Conversions API.
 */
function deriveFbc(fbclid?: string): string | undefined {
  const cookie = readCookie("_fbc");
  if (cookie) return cookie;
  if (!fbclid) return undefined;
  return `fb.1.${Date.now()}.${fbclid}`;
}

/**
 * Snapshot campaign context from the current URL. Idempotent and cheap — safe
 * to call on every route change (and it must be, since a campaign link can
 * land on any route).
 */
export function captureAttribution(): void {
  if (!isBrowser()) return;
  getSessionId();
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  const touch = touchFromUrl(url);
  if (!touch) return;

  const existingFirst = memFirst ?? readJson<Touch>(local(), FIRST_KEY);
  if (!existingFirst) {
    memFirst = touch;
    writeJson(local(), FIRST_KEY, touch);
  } else {
    memFirst = existingFirst;
  }
  memLast = touch;
  writeJson(local(), LAST_KEY, touch);

  // Persist a synthesised _fbc so a later purchase can still be attributed to
  // this click even if the pixel loads after consent on a subsequent page.
  const fbc = deriveFbc(touch.fbclid);
  if (fbc && !readCookie("_fbc")) {
    try {
      const days = 90;
      const secureAttr = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `_fbc=${encodeURIComponent(fbc)}; path=/; max-age=${days * 86400}; SameSite=Lax${secureAttr}`;
    } catch {
      /* cookie write blocked — value still travels via getAttribution() */
    }
  }
}

/** GA4 client id, e.g. `_ga=GA1.1.1234567890.1699999999` → `1234567890.1699999999`. */
function gaClientId(): string | undefined {
  const raw = readCookie("_ga");
  if (!raw) return undefined;
  const parts = raw.split(".");
  return parts.length >= 4 ? parts.slice(-2).join(".") : undefined;
}

/** GA4 session id from the per-container cookie (`_ga_XXXXXXX=GS1.1.<sid>.…`). */
function gaSessionId(): string | undefined {
  if (!isBrowser()) return undefined;
  const m = document.cookie.match(/_ga_[A-Z0-9]+=GS\d\.\d\.([^.;]+)/);
  return m ? m[1] : undefined;
}

export function getAttribution(): Attribution {
  const first = memFirst ?? readJson<Touch>(local(), FIRST_KEY);
  const last = memLast ?? readJson<Touch>(local(), LAST_KEY);
  return {
    ...(first ? { first } : {}),
    ...(last ? { last } : {}),
    session_id: getSessionId(),
    ...(readCookie("_fbp") ? { fbp: readCookie("_fbp") } : {}),
    ...(deriveFbc(last?.fbclid) ? { fbc: deriveFbc(last?.fbclid) } : {}),
    ...(gaClientId() ? { ga_client_id: gaClientId() } : {}),
    ...(gaSessionId() ? { ga_session_id: gaSessionId() } : {}),
  };
}

/**
 * Flat, report-friendly campaign fields for the data layer and CAPI custom
 * data. Kept off GA4 event payloads on purpose — GA4 derives its own campaign
 * dimensions and duplicating them there only burns custom-dimension slots.
 */
export function campaignParams(): Record<string, string> {
  const { first, last, session_id } = getAttribution();
  const out: Record<string, string> = { session_id };
  const put = (prefix: string, t?: Touch) => {
    if (!t) return;
    for (const k of [...UTM_KEYS, ...CLICK_KEYS]) {
      const v = (t as Record<string, unknown>)[k];
      if (typeof v === "string" && v) out[`${prefix}${k}`] = v;
    }
  };
  put("", last);
  put("first_", first);
  return out;
}

/** True when the visitor arrived from a paid click (used for funnel reporting). */
export function isPaidVisit(): boolean {
  const { last } = getAttribution();
  if (!last) return false;
  return CLICK_KEYS.some((k) => Boolean((last as Record<string, unknown>)[k]));
}
