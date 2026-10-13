/**
 * Client-side page-view tracker. Generates a per-session ID, dedupes
 * consecutive identical paths, and posts to /api/public/audit/page-view
 * via sendBeacon (falls back to fetch keepalive).
 *
 * Browser-only. Import lazily and only after hydration.
 */
const SESSION_KEY = "elenorm_audit_session";
const LAST_PATH_KEY = "elenorm_audit_last_path";

function getOrCreateSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (id && id.length >= 8) return id;
    id =
      (crypto?.randomUUID?.() as string | undefined) ??
      Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return "anon";
  }
}

export function trackPageView(path: string): void {
  if (typeof window === "undefined") return;
  try {
    // Dedupe: skip if same path fired within the last 500ms (React StrictMode)
    const now = Date.now();
    const last = sessionStorage.getItem(LAST_PATH_KEY);
    if (last) {
      const [prevPath, prevTs] = last.split("|");
      if (prevPath === path && now - Number(prevTs) < 500) return;
    }
    sessionStorage.setItem(LAST_PATH_KEY, `${path}|${now}`);

    const session_id = getOrCreateSessionId();
    const u = new URL(window.location.href);
    const screenRes =
      window.screen?.width && window.screen?.height
        ? `${window.screen.width}x${window.screen.height}`
        : null;

    const payload = {
      path,
      referrer: document.referrer || null,
      screen_resolution: screenRes,
      language: navigator.language || null,
      session_id,
      utm_source: u.searchParams.get("utm_source"),
      utm_medium: u.searchParams.get("utm_medium"),
      utm_campaign: u.searchParams.get("utm_campaign"),
    };

    const body = JSON.stringify(payload);
    const url = "/api/public/audit/page-view";

    // Prefer sendBeacon for unload-safety; falls back to fetch keepalive.
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon(url, blob)) return;
    }
    void fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* never surface */
  }
}
