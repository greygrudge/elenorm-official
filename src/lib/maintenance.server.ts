/**
 * Maintenance mode — single source of truth (server-only).
 *
 * Two independent switches can put the storefront into maintenance:
 *   1. Admin → Reliability → Maintenance  (site_settings.maintenance)
 *   2. The `maintenance_mode` feature flag (fail-closed kill switch)
 *
 * When maintenance is active the public status endpoint reports it immediately
 * (no need to wait for the reliability runner), and when `read_only` is set all
 * customer write paths (orders, reviews, newsletter) are rejected.
 */

export type MaintenanceState = {
  enabled: boolean;
  read_only: boolean;
  message: string;
  scheduled_until: string | null;
};

const EMPTY: MaintenanceState = {
  enabled: false,
  read_only: false,
  message: "",
  scheduled_until: null,
};

let cache: { value: MaintenanceState; expiresAt: number } | null = null;
const TTL_MS = 15_000;

function publicClient() {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
  return import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(process.env.SUPABASE_URL!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input: any, init: any) => {
          const h = new Headers(init?.headers);
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
            h.delete("Authorization");
          h.set("apikey", key);
          return fetch(input, { ...init, headers: h });
        },
      },
    }),
  );
}

/** Reads the effective maintenance state (settings row OR feature flag). */
export async function getMaintenanceState(): Promise<MaintenanceState> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.value;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "maintenance")
      .maybeSingle();
    const v = ((data as any)?.value ?? {}) as any;
    let state: MaintenanceState = {
      enabled: !!v.enabled,
      read_only: !!v.read_only,
      message: typeof v.message === "string" ? v.message : "",
      scheduled_until: v.scheduled_until ?? null,
    };

    // The `maintenance_mode` flag is an independent kill switch: ON means the
    // site is in maintenance even if the settings row says otherwise.
    const { data: flag } = await supabaseAdmin
      .from("feature_flags_public")
      .select("enabled, archived, kill_switch")
      .eq("key", "maintenance_mode")
      .maybeSingle();
    const f = flag as any;
    if (f && f.enabled && !f.archived && !f.kill_switch) {
      state = { ...state, enabled: true, read_only: true };
    }

    cache = { value: state, expiresAt: now + TTL_MS };
    return state;
  } catch {
    return cache?.value ?? EMPTY;
  }
}

/** Bust the cache — call after an admin writes the maintenance settings. */
export function invalidateMaintenanceCache() {
  cache = null;
}

export class MaintenanceError extends Error {
  code = "maintenance" as const;
}

/** Throws when the storefront is read-only because of maintenance. */
export async function assertWritesAllowed(): Promise<void> {
  const state = await getMaintenanceState();
  if (state.enabled && state.read_only) {
    throw new MaintenanceError(
      state.message ||
        "We're performing scheduled maintenance. Placing new orders is temporarily paused — please try again shortly.",
    );
  }
}
