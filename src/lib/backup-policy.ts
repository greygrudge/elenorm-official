/**
 * Pure allowlist and sanitization policies for admin database exports & restores.
 * Isomorphic (zero runtime/server imports) so unit tests can import it directly.
 */

export const NON_RESTORABLE_TABLES = new Set<string>([
  "user_roles",
  "admin_activity_log",
  "payment_methods",
]);

/** Keys in `site_settings` containing courier or webhook secrets (owner-only export). */
export const SENSITIVE_SITE_SETTING_KEYS = new Set<string>([
  "pathao",
  "pathao_token",
  "alerting",
]);

export function sanitizeSiteSettingsRowsForExport(
  rows: Record<string, unknown>[],
  isOwner: boolean,
): Record<string, unknown>[] {
  return rows
    .filter((r) => isOwner || !SENSITIVE_SITE_SETTING_KEYS.has(String(r.key ?? "")))
    .map((r) => {
      if (String(r.key ?? "") === "analytics" && r.value && typeof r.value === "object") {
        const cleaned = { ...(r.value as Record<string, unknown>) };
        delete cleaned.meta_capi_token;
        return { ...r, value: cleaned };
      }
      return r;
    });
}
