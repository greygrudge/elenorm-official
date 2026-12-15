/**
 * Server functions to read/write third-party API keys from the encrypted secrets store.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { KNOWN_API_KEYS, API_KEY_NAME_RE, maskKey, isSealedApiKey } from "./api-keys.server";

/**
 * API-key access gate. Admins and the hard-granted `owner` role both hold full
 * read/write on this area; every other staff role is refused. Authoritative
 * check lives in the database (`has_area_access`), not the client.
 */
async function assertApiKeyAccess(supabase: any, userId: string): Promise<{ isOwner: boolean }> {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "api_keys",
    _mode: "write",
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
  // The owner is the platform principal: they may reveal and export every
  // credential, including the sealed infrastructure secrets.
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "owner");
  return { isOwner: (roleRows ?? []).length > 0 };
}

export type ApiKeyRow = {
  name: string;
  source: "env" | "db" | "unset";
  masked: string;
  sealed: boolean;
  updated_at: string | null;
  updated_by_email: string | null;
  known: boolean;
};

export const adminListApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isOwner } = await assertApiKeyAccess(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("api_keys")
      .select("name, value, updated_at, updated_by");
    const byName = new Map<string, any>();
    for (const r of rows ?? []) byName.set(r.name, r);

    // Union of KNOWN + any custom names present in DB.
    const names = new Set<string>(KNOWN_API_KEYS as unknown as string[]);
    for (const n of byName.keys()) names.add(n);

    // Resolve emails once per distinct updater to avoid N+1 chatter.
    const updaterIds = new Set<string>();
    for (const r of rows ?? []) if (r.updated_by) updaterIds.add(r.updated_by);
    const emailByUid = new Map<string, string | null>();
    await Promise.all(
      Array.from(updaterIds).map(async (uid) => {
        try {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(uid);
          emailByUid.set(uid, u?.user?.email ?? null);
        } catch {
          emailByUid.set(uid, null);
        }
      }),
    );

    const out: ApiKeyRow[] = [];
    for (const name of names) {
      const env = process.env[name];
      const dbRow = byName.get(name);
      let source: "env" | "db" | "unset" = "unset";
      let masked = "";
      // Admin-managed DB value wins over env (matches getApiKey precedence).
      if (dbRow?.value) {
        source = "db";
        masked = maskKey(dbRow.value);
      } else if (env && env.trim()) {
        source = "env";
        masked = maskKey(env);
      }
      out.push({
        name,
        source,
        masked,
        updated_at: dbRow?.updated_at ?? null,
        updated_by_email: dbRow?.updated_by ? (emailByUid.get(dbRow.updated_by) ?? null) : null,
        known: (KNOWN_API_KEYS as unknown as string[]).includes(name),
        sealed: isOwner ? false : isSealedApiKey(name),
      });
    }
    // Known first, then custom alphabetically.
    out.sort((a, b) => {
      if (a.known !== b.known) return a.known ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return out;
  });

const setSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(API_KEY_NAME_RE, "Uppercase letters, digits, underscore; start with letter; max 64"),
  value: z.string().trim().min(1).max(4000),
});

export const adminSetApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => setSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { isOwner } = await assertApiKeyAccess(context.supabase, context.userId);
    if (!isOwner && isSealedApiKey(data.name)) {
      try {
        const { logAdminActivity } = await import("./admin-log.server");
        await logAdminActivity({
          user_id: context.userId,
          action: "api_key.write_denied",
          entity: "api_key",
          entity_id: data.name,
          meta: { reason: "sealed" },
        });
      } catch {
        /* best-effort */
      }
      throw new Error(
        "Forbidden — only the owner can modify sealed infrastructure credentials.",
      );
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("api_keys").upsert(
      {
        name: data.name,
        value: data.value,
        updated_by: context.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "name" },
    );
    if (error) throw new Error(error.message);
    const { invalidateApiKeyCache } = await import("./api-keys.server");
    invalidateApiKeyCache(data.name);
    return { ok: true };
  });

export const adminDeleteApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ name: z.string().trim().regex(API_KEY_NAME_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const { isOwner } = await assertApiKeyAccess(context.supabase, context.userId);
    if (!isOwner && isSealedApiKey(data.name)) {
      try {
        const { logAdminActivity } = await import("./admin-log.server");
        await logAdminActivity({
          user_id: context.userId,
          action: "api_key.delete_denied",
          entity: "api_key",
          entity_id: data.name,
          meta: { reason: "sealed" },
        });
      } catch {
        /* best-effort */
      }
      throw new Error(
        "Forbidden — only the owner can delete sealed infrastructure credentials.",
      );
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("api_keys").delete().eq("name", data.name);
    if (error) throw new Error(error.message);
    const { invalidateApiKeyCache } = await import("./api-keys.server");
    invalidateApiKeyCache(data.name);
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "api_key.delete",
        entity: "api_key",
        entity_id: data.name,
      });
    } catch {
      /* best-effort */
    }
    return { ok: true };
  });

// Reveal a single key's raw value. Admin-only. Audited.
// Sealed infrastructure credentials are never returned, and the name must be a
// key this panel actually manages — otherwise the endpoint would be a generic
// "read any environment variable" primitive.
export const adminRevealApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ name: z.string().trim().regex(API_KEY_NAME_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const { isOwner } = await assertApiKeyAccess(context.supabase, context.userId);

    if (!isOwner && isSealedApiKey(data.name)) {
      try {
        const { logAdminActivity } = await import("./admin-log.server");
        await logAdminActivity({
          user_id: context.userId,
          action: "api_key.reveal_denied",
          entity: "api_key",
          entity_id: data.name,
          meta: { reason: "sealed" },
        });
      } catch {
        /* best-effort */
      }
      throw new Error("This credential is write-only. It can be rotated here but never displayed.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("api_keys")
      .select("value")
      .eq("name", data.name)
      .maybeSingle();

    const isKnown = (KNOWN_API_KEYS as unknown as string[]).includes(data.name);
    // Custom names only ever resolve from the DB. Reading process.env is
    // restricted to the curated KNOWN list so unrelated platform env vars
    // can't be pulled out through this endpoint.
    if (!isKnown && !row) throw new Error("Unknown key.");

    let value: string | undefined;
    let source: "env" | "db" | "unset" = "unset";
    if (row?.value?.trim()) {
      value = row.value;
      source = "db";
    } else if (isKnown) {
      const env = process.env[data.name];
      if (env && env.trim()) {
        value = env;
        source = "env";
      }
    }
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "api_key.reveal",
        entity: "api_key",
        entity_id: data.name,
        meta: { source },
      });
    } catch {
      /* best-effort */
    }
    return { name: data.name, value: value ?? "", source };
  });

// Export every set key as a name/value map. Admin-only. Audited.
// Sealed credentials are omitted — the operator re-supplies those directly in
// the target environment rather than copying them out of a browser.
export const adminExportApiKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isOwner } = await assertApiKeyAccess(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin.from("api_keys").select("name, value");
    const dbByName = new Map<string, string>();
    for (const r of rows ?? []) if (r.value) dbByName.set(r.name, r.value);

    const names = new Set<string>(KNOWN_API_KEYS as unknown as string[]);
    for (const n of dbByName.keys()) names.add(n);

    const out: { name: string; value: string; source: "env" | "db" }[] = [];
    const omitted: string[] = [];
    for (const name of names) {
      if (!isOwner && isSealedApiKey(name)) {
        omitted.push(name);
        continue;
      }
      // DB (admin panel) wins over env.
      if (dbByName.has(name)) out.push({ name, value: dbByName.get(name)!, source: "db" });
      else if ((KNOWN_API_KEYS as unknown as string[]).includes(name)) {
        const env = process.env[name];
        if (env && env.trim()) out.push({ name, value: env, source: "env" });
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "api_key.export_all",
        entity: "api_key",
        meta: { count: out.length, omitted_sealed: omitted.length },
      });
    } catch {
      /* best-effort */
    }
    return out;
  });
