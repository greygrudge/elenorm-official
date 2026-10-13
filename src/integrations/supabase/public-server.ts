/**
 * Server-side Supabase client using the publishable/anon key.
 *
 * Single source of truth used by every `createServerFn` handler that reads
 * public, RLS-protected data on behalf of unauthenticated callers.
 *
 * Includes the `sb_` key `Authorization` strip: opaque `sb_publishable_*`
 * keys are not JWTs. PostgREST rejects them with "Expected 3 parts in JWT;
 * got 1" if sent as bearer. This shim keeps only the `apikey` header.
 *
 * Server-only module. Do NOT import from browser code — top-level
 * `process.env` access would be undefined at module scope on the client.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

let cached: SupabaseClient<Database> | null = null;

export function getSupabasePublicServer(): SupabaseClient<Database> {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY (or VITE_ mirrors) missing on server. See docs/ENV.md.",
    );
  }
  cached = createClient<Database>(url, key, {
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
  return cached;
}
