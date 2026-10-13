/**
 * Tracks the last version-log release a staff member has seen so the admin
 * nav can show a "what's new" badge. Local-only, per device.
 *
 * Shared TypeScript module.
 */
const KEY = "elenorm.version-log.seen";

export function markVersionSeen(version: string) {
  if (typeof window === "undefined" || !version) return;
  try {
    window.localStorage.setItem(KEY, version);
  } catch {
    /* storage unavailable — badge simply keeps showing */
  }
}

export function getVersionSeen(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
