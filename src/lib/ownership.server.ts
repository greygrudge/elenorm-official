/**
 * Ownership bootstrap helpers: grant the first-ever account the `owner` role and
 * auto-provision the internal admin keys the platform needs to run standalone.
 *
 * Server-only module (never imported by the browser).
 */

/** Internal secrets that are generated automatically — never user-supplied. */
export const AUTO_GENERATED_ADMIN_KEYS = [
  "ADMIN_SUBDOMAIN_ACCESS_KEY",
  "ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT",
  "CRON_SECRET",
  "UNSUBSCRIBE_HMAC_SECRET",
] as const;

function randomSecret(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Human-typable passphrase for the admin-host gate (grouped, uppercase). */
function randomPassphrase(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = crypto.getRandomValues(new Uint8Array(20));
  const chars = Array.from(raw, (b) => alphabet[b % alphabet.length]);
  return [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join("")).join("-");
}

/**
 * Creates any missing internal admin secret. Existing values (DB or platform
 * env) are never overwritten. Returns the names that were generated.
 */
export async function ensureAdminKeys(actorUserId: string | null): Promise<string[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { invalidateApiKeyCache } = await import("./api-keys.server");

  const { data: rows } = await supabaseAdmin
    .from("api_keys")
    .select("name, value")
    .in("name", AUTO_GENERATED_ADMIN_KEYS as unknown as string[]);
  const present = new Set(
    (rows ?? []).filter((r: any) => (r.value ?? "").trim().length > 0).map((r: any) => r.name),
  );

  const created: string[] = [];
  for (const name of AUTO_GENERATED_ADMIN_KEYS) {
    if (present.has(name)) continue;
    const envValue = process.env[name];
    if (envValue && envValue.trim()) continue;
    const value = name === "ADMIN_SUBDOMAIN_ACCESS_KEY" ? randomPassphrase() : randomSecret();
    const { error } = await supabaseAdmin.from("api_keys").upsert(
      {
        name,
        value,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "name" },
    );
    if (error) {
      console.error("[ownership] failed to provision", name, error.message);
      continue;
    }
    invalidateApiKeyCache(name);
    created.push(name);
  }

  if (created.length) {
    try {
      await supabaseAdmin.from("admin_activity_log").insert({
        user_id: actorUserId,
        action: "api_key.autogenerate",
        entity: "api_key",
        entity_id: null,
        meta: { keys: created, source: "ownership_bootstrap" },
      });
    } catch {
      /* audit is best-effort */
    }
  }
  return created;
}
