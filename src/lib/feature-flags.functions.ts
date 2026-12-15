/**
 * Enterprise feature-flag server functions.
 *
 * v2 capabilities: variants, allow/blocklists (user id + email), prerequisites,
 * tags, kill switch with reason, impression counters, simulator, clone,
 * export/import.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type FeatureAudience = "all" | "anon" | "authenticated" | "staff" | "admin";

export type FeatureVariant = { name: string; weight: number; payload?: any };

export type FeatureFlag = {
  key: string;
  label: string;
  description: string | null;
  category: string;
  enabled: boolean;
  config: Record<string, any>;
  rollout_percentage: number;
  audience: FeatureAudience;
  enable_at: string | null;
  disable_at: string | null;
  owner: string | null;
  archived: boolean;
  updated_at: string;
  updated_by: string | null;
  // v2
  variants: FeatureVariant[];
  default_variant: string | null;
  allowlist_user_ids: string[];
  blocklist_user_ids: string[];
  allowlist_emails: string[];
  blocklist_emails: string[];
  prerequisites: string[];
  tags: string[];
  kill_switch: boolean;
  kill_reason: string | null;
  impressions: number;
  last_evaluated_at: string | null;
  coming_soon: boolean;
};

export type FeatureFlagHistoryRow = {
  id: string;
  flag_key: string;
  changed_at: string;
  changed_by: string | null;
  diff: Record<string, { from: any; to: any }> | null;
};

export type EvalReason =
  | "match"
  | "not_found"
  | "archived"
  | "kill_switch"
  | "disabled"
  | "blocklist_user"
  | "blocklist_email"
  | "allowlist_user"
  | "allowlist_email"
  | "schedule_not_started"
  | "schedule_ended"
  | "audience_anon_only"
  | "audience_auth_required"
  | "audience_staff_only"
  | "audience_admin_only"
  | "rollout_excluded"
  | string; // prerequisite_<key>

export type EvalResult = { enabled: boolean; variant: string | null; reason: EvalReason };

// Public projection — deliberately excludes the targeting allow/blocklists
// (customer emails + user ids). Those live on the raw table, which only staff
// can read; the public `feature_flags_public` view hides them entirely.
const SELECT_COLS =
  "key,label,description,category,enabled,config,rollout_percentage,audience,enable_at,disable_at,owner,archived,updated_at,updated_by,variants,default_variant,prerequisites,tags,kill_switch,kill_reason,impressions,last_evaluated_at,coming_soon";

const ADMIN_SELECT_COLS = `${SELECT_COLS},allowlist_user_ids,blocklist_user_ids,allowlist_emails,blocklist_emails`;

let cachedFeatureFlags: { data: FeatureFlag[]; expiresAt: number } | null = null;

export function invalidateFeatureFlagsCache(): void {
  cachedFeatureFlags = null;
}

// Public: list all flags. Anon-safe (no targeting lists).
export const listFeatureFlags = createServerFn({ method: "GET" }).handler(
  async (): Promise<FeatureFlag[]> => {
    const now = Date.now();
    if (cachedFeatureFlags && cachedFeatureFlags.expiresAt > now) {
      return cachedFeatureFlags.data;
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("feature_flags_public")
      .select(SELECT_COLS)
      .order("category")
      .order("key");
    if (error) throw new Error(error.message);
    const flags = (data ?? []) as unknown as FeatureFlag[];
    cachedFeatureFlags = { data: flags, expiresAt: now + 60_000 };
    return flags;
  },
);

// Admin-only: full rows including targeting allow/blocklists.
export const adminListFeatureFlags = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FeatureFlag[]> => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .select(ADMIN_SELECT_COLS)
      .order("category")
      .order("key");
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as FeatureFlag[];
  });

// Public evaluator (boolean, back-compat).
export const evaluateFeatureFlag = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z.object({ key: z.string().min(1).max(80), userId: z.string().uuid().nullish() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveCallerIdentityFromRequest } = await import("./authz.server");
    const { callerId } = await resolveCallerIdentityFromRequest();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: on, error } = await supabaseAdmin.rpc("evaluate_feature_flag", {
      _key: data.key,
      _user_id: callerId ?? undefined,
    });
    if (error) throw new Error(error.message);
    return { enabled: !!on };
  });

// Rich evaluator: returns { enabled, variant, reason }
export const evaluateFeatureFlagV2 = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        key: z.string().min(1).max(80),
        userId: z.string().uuid().nullish(),
        email: z.string().email().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<EvalResult> => {
    const { resolveCallerIdentityFromRequest } = await import("./authz.server");
    const { callerId } = await resolveCallerIdentityFromRequest();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let callerEmail: string | undefined;
    if (callerId) {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(callerId);
      callerEmail = userRes?.user?.email ?? undefined;
    }
    const { data: res, error } = await supabaseAdmin.rpc("evaluate_feature_flag_v2", {
      _key: data.key,
      _user_id: callerId ?? undefined,
      _email: callerEmail,
    });
    if (error) throw new Error(error.message);
    return (res as EvalResult) ?? { enabled: false, variant: null, reason: "not_found" };
  });

const audienceSchema = z.enum(["all", "anon", "authenticated", "staff", "admin"]);

const variantSchema = z.object({
  name: z.string().min(1).max(40),
  weight: z.number().int().min(0).max(100),
  payload: z.any().optional(),
});

const setSchema = z.object({
  key: z.string().min(1).max(80),
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.any()).optional(),
  rollout_percentage: z.number().int().min(0).max(100).optional(),
  audience: audienceSchema.optional(),
  enable_at: z.string().datetime().nullable().optional(),
  disable_at: z.string().datetime().nullable().optional(),
  owner: z.string().max(120).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  label: z.string().min(1).max(120).optional(),
  archived: z.boolean().optional(),
  // v2
  variants: z.array(variantSchema).max(20).optional(),
  default_variant: z.string().max(40).nullable().optional(),
  allowlist_user_ids: z.array(z.string().uuid()).max(500).optional(),
  blocklist_user_ids: z.array(z.string().uuid()).max(500).optional(),
  allowlist_emails: z.array(z.string().email()).max(500).optional(),
  blocklist_emails: z.array(z.string().email()).max(500).optional(),
  prerequisites: z.array(z.string().min(1).max(80)).max(20).optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
  kill_switch: z.boolean().optional(),
  kill_reason: z.string().max(500).nullable().optional(),
});

async function assertAdmin(supabase: any, userId: string) {
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!isAdmin) throw new Error("Forbidden");
}

const V2_FIELDS = [
  "enabled",
  "config",
  "rollout_percentage",
  "audience",
  "enable_at",
  "disable_at",
  "owner",
  "description",
  "label",
  "archived",
  "variants",
  "default_variant",
  "allowlist_user_ids",
  "blocklist_user_ids",
  "allowlist_emails",
  "blocklist_emails",
  "prerequisites",
  "tags",
  "kill_switch",
  "kill_reason",
] as const;

export const setFeatureFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => setSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);

    // Normalize emails
    if (data.allowlist_emails)
      data.allowlist_emails = data.allowlist_emails.map((e) => e.toLowerCase());
    if (data.blocklist_emails)
      data.blocklist_emails = data.blocklist_emails.map((e) => e.toLowerCase());

    // Validate variant weights (must sum to <= 100)
    if (data.variants && data.variants.length > 0) {
      const total = data.variants.reduce((s, v) => s + v.weight, 0);
      if (total !== 100) throw new Error(`Variant weights must sum to 100 (got ${total})`);
      const names = new Set<string>();
      for (const v of data.variants) {
        if (names.has(v.name)) throw new Error(`Duplicate variant name: ${v.name}`);
        names.add(v.name);
      }
    }

    const patch: Record<string, any> = { updated_by: userId };
    for (const f of V2_FIELDS) {
      if ((data as any)[f] !== undefined) patch[f] = (data as any)[f];
    }
    if (Object.keys(patch).length <= 1) return { ok: true };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .update(patch)
      .eq("key", data.key);
    if (error) throw new Error(error.message);

    // Invalidate the server-side flag cache so master kill-switch flips
    // (ai_master_switch, maintenance_mode, etc.) take effect immediately
    // instead of waiting for the 30s TTL to expire.
    const { invalidateFlagCache } = await import("./feature-flags.server");
    invalidateFlagCache(data.key);
    invalidateFeatureFlagsCache();

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_update",
      entity: "feature_flag",
      entity_id: data.key,
      meta: patch,
    });
    return { ok: true };
  });

export const bulkSetFeatureFlags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        keys: z.array(z.string().min(1).max(80)).min(1).max(200),
        enabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .update({ enabled: data.enabled, updated_by: userId })
      .in("key", data.keys);
    if (error) throw new Error(error.message);
    invalidateFeatureFlagsCache();
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_bulk_update",
      entity: "feature_flag",
      entity_id: null,
      meta: { enabled: data.enabled, count: data.keys.length, keys: data.keys },
    });
    return { ok: true, updated: data.keys.length };
  });

export const createFeatureFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        key: z
          .string()
          .min(2)
          .max(80)
          .regex(/^[a-z0-9_]+$/, "lowercase letters, numbers, underscore only"),
        label: z.string().min(1).max(120),
        description: z.string().max(500).optional(),
        category: z.string().min(1).max(40).default("general"),
        enabled: z.boolean().default(false),
        rollout_percentage: z.number().int().min(0).max(100).default(0),
        audience: audienceSchema.default("all"),
        owner: z.string().max(120).optional(),
        tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("feature_flags").insert({
      ...data,
      updated_by: userId,
    });
    if (error) throw new Error(error.message);
    invalidateFeatureFlagsCache();
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_create",
      entity: "feature_flag",
      entity_id: data.key,
      meta: data,
    });
    return { ok: true };
  });

export const cloneFeatureFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        source_key: z.string().min(1).max(80),
        new_key: z
          .string()
          .min(2)
          .max(80)
          .regex(/^[a-z0-9_]+$/),
        new_label: z.string().min(1).max(120),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).rpc("clone_feature_flag", {
      _src: data.source_key,
      _new_key: data.new_key,
      _new_label: data.new_label,
    });
    if (error) throw new Error(error.message);
    // Stamp updated_by
    await (supabaseAdmin as any)
      .from("feature_flags")
      .update({ updated_by: userId })
      .eq("key", data.new_key);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_clone",
      entity: "feature_flag",
      entity_id: data.new_key,
      meta: { source: data.source_key },
    });
    return { ok: true };
  });

export const deleteFeatureFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ key: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .delete()
      .eq("key", data.key);
    if (error) throw new Error(error.message);
    invalidateFeatureFlagsCache();
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_delete",
      entity: "feature_flag",
      entity_id: data.key,
      meta: {},
    });
    return { ok: true };
  });

export const getFeatureFlagHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ key: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data, context }): Promise<FeatureFlagHistoryRow[]> => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await (supabaseAdmin as any)
      .from("feature_flag_history")
      .select("id,flag_key,changed_at,changed_by,diff")
      .eq("flag_key", data.key)
      .order("changed_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return (rows ?? []) as FeatureFlagHistoryRow[];
  });

// Simulator: evaluate a flag as an arbitrary user/email — admin only.
export const simulateFeatureFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        key: z.string().min(1).max(80),
        user_id: z.string().uuid().nullish(),
        email: z.string().email().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<EvalResult> => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await supabaseAdmin.rpc("evaluate_feature_flag_v2", {
      _key: data.key,
      _user_id: data.user_id ?? undefined,
      _email: data.email ?? undefined,
    });
    if (error) throw new Error(error.message);
    return (res as EvalResult) ?? { enabled: false, variant: null, reason: "not_found" };
  });

// Full export (admin) — JSON snapshot for import into another env.
export const exportFeatureFlags = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .select(SELECT_COLS)
      .order("category")
      .order("key");
    if (error) throw new Error(error.message);
    return {
      exported_at: new Date().toISOString(),
      version: 2,
      flags: (data ?? []) as FeatureFlag[],
    };
  });

const importSchema = z.object({
  mode: z.enum(["upsert", "replace"]).default("upsert"),
  flags: z.array(
    z.object({
      key: z
        .string()
        .min(2)
        .max(80)
        .regex(/^[a-z0-9_]+$/),
      label: z.string().min(1).max(120),
      description: z.string().max(500).nullable().optional(),
      category: z.string().min(1).max(40).default("general"),
      enabled: z.boolean().default(false),
      config: z.record(z.string(), z.any()).default({}),
      rollout_percentage: z.number().int().min(0).max(100).default(0),
      audience: audienceSchema.default("all"),
      enable_at: z.string().datetime().nullable().optional(),
      disable_at: z.string().datetime().nullable().optional(),
      owner: z.string().max(120).nullable().optional(),
      archived: z.boolean().default(false),
      variants: z.array(variantSchema).default([]),
      default_variant: z.string().max(40).nullable().optional(),
      allowlist_user_ids: z.array(z.string().uuid()).default([]),
      blocklist_user_ids: z.array(z.string().uuid()).default([]),
      allowlist_emails: z.array(z.string().email()).default([]),
      blocklist_emails: z.array(z.string().email()).default([]),
      prerequisites: z.array(z.string().min(1).max(80)).default([]),
      tags: z.array(z.string().min(1).max(40)).default([]),
      kill_switch: z.boolean().default(false),
      kill_reason: z.string().nullable().optional(),
    }),
  ),
});

export const importFeatureFlags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => importSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdmin(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = data.flags.map((f) => ({ ...f, updated_by: userId }));

    if (data.mode === "replace") {
      // Archive flags not in the import instead of deleting (preserves history)
      const importedKeys = rows.map((r) => r.key);
      await (supabaseAdmin as any)
        .from("feature_flags")
        .update({ archived: true, updated_by: userId })
        .not("key", "in", `(${importedKeys.map((k) => `"${k}"`).join(",")})`);
    }

    const { error } = await (supabaseAdmin as any)
      .from("feature_flags")
      .upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "feature_flag_import",
      entity: "feature_flag",
      entity_id: null,
      meta: { mode: data.mode, count: rows.length },
    });
    return { ok: true, imported: rows.length };
  });

// Fire-and-forget: bump impression counter for a key. Anon-safe.
export const trackFeatureFlagImpression = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ key: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data }) => {
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
      const ip = clientIpFromRequest(getRequest());
      const ok = await checkRateLimit(`flag-imp:ip:${ip}`, 120, 60);
      if (!ok) return { ok: true };
    } catch {
      /* fail open */
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("increment_flag_impression", { _key: data.key });
    return { ok: true };
  });
