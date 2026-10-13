/**
 * Admin portal session policy: "Remember me", trusted-device recognition and
 * idle/absolute session limits for the dedicated admin portal.
 *
 * Supabase itself owns the refresh-token rotation and secure storage; this
 * module only layers an admin-specific *policy* on top of it:
 *
 *  - remember = true  → persistent session, device marked as trusted,
 *                       re-auth only after the absolute max age is reached.
 *  - remember = false → session is scoped to the browser tab/session. When the
 *                       tab session marker is gone (browser closed) the admin
 *                       session is terminated on next load.
 *
 * All values live in localStorage/sessionStorage on the client only — no
 * credentials are stored, just policy metadata. RBAC, MFA and audit logging
 * are unaffected: the server still validates every request.
 */

const POLICY_KEY = "elenorm.admin.session.policy";
const DEVICE_KEY = "elenorm.admin.device";
const TAB_KEY = "elenorm.admin.tab";

/** Absolute lifetime of a remembered admin session (30 days). */
export const REMEMBER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Idle timeout for a *non*-remembered admin session (8 hours). */
export const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;

export type AdminSessionPolicy = {
  remember: boolean;
  deviceId: string;
  /** Epoch ms of the last successful credential authentication. */
  authedAt: number;
  /** Epoch ms of the last observed admin activity. */
  seenAt: number;
};

function safeGet(store: Storage | undefined, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(store: Storage | undefined, key: string, value: string) {
  try {
    store?.setItem(key, value);
  } catch {
    /* storage blocked — policy degrades to "always re-auth" */
  }
}

function safeRemove(store: Storage | undefined, key: string) {
  try {
    store?.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Stable per-browser identifier used to recognise a trusted device. */
export function getDeviceId(): string {
  if (typeof window === "undefined") return "";
  let id = safeGet(window.localStorage, DEVICE_KEY);
  if (!id) {
    id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `dev_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    safeSet(window.localStorage, DEVICE_KEY, id);
  }
  return id;
}

export function readAdminPolicy(): AdminSessionPolicy | null {
  if (typeof window === "undefined") return null;
  const raw = safeGet(window.localStorage, POLICY_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<AdminSessionPolicy>;
    if (typeof p.authedAt !== "number") return null;
    return {
      remember: Boolean(p.remember),
      deviceId: typeof p.deviceId === "string" ? p.deviceId : getDeviceId(),
      authedAt: p.authedAt,
      seenAt: typeof p.seenAt === "number" ? p.seenAt : p.authedAt,
    };
  } catch {
    return null;
  }
}

/** Called right after a successful admin sign-in. */
export function startAdminSession(remember: boolean): AdminSessionPolicy {
  const now = Date.now();
  const policy: AdminSessionPolicy = {
    remember,
    deviceId: getDeviceId(),
    authedAt: now,
    seenAt: now,
  };
  if (typeof window !== "undefined") {
    safeSet(window.localStorage, POLICY_KEY, JSON.stringify(policy));
    safeSet(window.sessionStorage, TAB_KEY, String(now));
  }
  return policy;
}

/** Clears local policy metadata (sign-out). Does not touch Supabase. */
export function clearAdminSession() {
  if (typeof window === "undefined") return;
  safeRemove(window.localStorage, POLICY_KEY);
  safeRemove(window.sessionStorage, TAB_KEY);
}

/** True when this browser previously completed a remembered admin sign-in. */
export function isTrustedDevice(): boolean {
  const p = readAdminPolicy();
  return Boolean(p?.remember && p.deviceId && p.deviceId === getDeviceId());
}

export type SessionVerdict = { ok: true } | { ok: false; reason: "expired" | "tab-closed" };

/**
 * Decides whether the locally stored admin session may continue.
 * Returns ok when there is no policy at all (e.g. the admin signed in through
 * the storefront entry) so the existing storefront flow is never disturbed.
 */
export function evaluateAdminSession(now = Date.now()): SessionVerdict {
  if (typeof window === "undefined") return { ok: true };
  const p = readAdminPolicy();
  if (!p) return { ok: true };

  if (!p.remember) {
    // Non-remembered sessions live only as long as the browser session.
    if (!safeGet(window.sessionStorage, TAB_KEY)) return { ok: false, reason: "tab-closed" };
    if (now - p.seenAt > SESSION_IDLE_MS) return { ok: false, reason: "expired" };
    return { ok: true };
  }

  if (now - p.authedAt > REMEMBER_MAX_AGE_MS) return { ok: false, reason: "expired" };
  return { ok: true };
}

/** Refreshes the activity timestamp for idle tracking. */
export function touchAdminSession() {
  const p = readAdminPolicy();
  if (!p || typeof window === "undefined") return;
  p.seenAt = Date.now();
  safeSet(window.localStorage, POLICY_KEY, JSON.stringify(p));
  safeSet(window.sessionStorage, TAB_KEY, String(p.seenAt));
}
