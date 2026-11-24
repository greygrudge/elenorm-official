/**
 * Server functions for the admin System Version Log (changelog).
 *
 * Staff can read the log; only admin/owner roles may write to it.
 *
 * AUTOMATIC LOGGING RULE: whenever a developer or AI assistant makes a
 * significant codebase update, UI change, bug fix or backend schema edit, a
 * new entry MUST be appended here (via `adminCreateVersionLog` or a
 * migration INSERT) with an incremented semantic version, release date,
 * summary and a categorised changelog breakdown.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const VERSION_CATEGORIES = [
  "Security & Fraud",
  "UI/UX Optimization",
  "Admin Operations",
  "Storefront & Products",
  "Database & API",
] as const;

export const VERSION_IMPACTS = ["Major Release", "Feature Update", "Patch / Bugfix"] as const;

export const CHANGE_TYPES = ["added", "improved", "fixed"] as const;

export type VersionChange = { type: (typeof CHANGE_TYPES)[number]; text: string };

export type VersionLogRow = {
  id: string;
  version: string;
  title: string;
  release_date: string;
  category: (typeof VERSION_CATEGORIES)[number];
  author: string;
  impact_level: (typeof VERSION_IMPACTS)[number];
  summary: string;
  changes: VersionChange[];
  affected_routes: string[];
  created_at: string;
  updated_at: string;
};

const changeSchema = z.object({
  type: z.enum(CHANGE_TYPES),
  text: z.string().trim().min(2).max(600),
});

const entrySchema = z.object({
  version: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^v?\d+\.\d+\.\d+([-.\w]*)?$/, "Use semantic versioning, e.g. v1.4.0"),
  title: z.string().trim().min(3).max(160),
  release_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  category: z.enum(VERSION_CATEGORIES),
  author: z.string().trim().min(2).max(80).default("Mahathir Alif (Builder & Owner)"),
  impact_level: z.enum(VERSION_IMPACTS),
  summary: z.string().trim().max(2000).default(""),
  changes: z.array(changeSchema).max(60).default([]),
  affected_routes: z.array(z.string().trim().min(1).max(160)).max(40).default([]),
});

async function assertStaffRead(supabase: any, userId: string) {
  const { assertStaff } = await import("./authz.server");
  await assertStaff(supabase, userId);
}

async function assertAdminWrite(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (data) return;
  const { data: owner, error: ownerErr } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "owner",
  });
  if (ownerErr) throw new Error(ownerErr.message);
  if (!owner) throw new Error("Forbidden");
}

/** Full changelog, newest release first. */
export const adminListVersionLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<VersionLogRow[]> => {
    await assertStaffRead(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("version_logs")
      .select(
        "id, version, title, release_date, category, author, impact_level, summary, changes, affected_routes, created_at, updated_at",
      )
      .order("release_date", { ascending: false })
      .order("sort_index", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      ...r,
      changes: Array.isArray(r.changes) ? (r.changes as VersionChange[]) : [],
      affected_routes: r.affected_routes ?? [],
    })) as VersionLogRow[];
  });

/** Latest release — used for the sidebar/top-bar version pill. */
export const adminLatestVersion = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaffRead(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("version_logs")
      .select("version, title, release_date, impact_level")
      .order("release_date", { ascending: false })
      .order("sort_index", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
  });

export const adminCreateVersionLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => entrySchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { data: row, error } = await context.supabase
      .from("version_logs")
      .insert({ ...data, created_by: context.userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "create_version_log",
      entity: "version_log",
      entity_id: row.id,
      meta: { version: data.version, impact_level: data.impact_level },
    });
    return { ok: true, id: row.id as string };
  });

export const adminUpdateVersionLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => entrySchema.partial().extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { id, ...patch } = data;
    const { error } = await context.supabase.from("version_logs").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "update_version_log",
      entity: "version_log",
      entity_id: id,
      meta: { fields: Object.keys(patch) },
    });
    return { ok: true };
  });

/**
 * Deletes an entry, then shifts every later release up into the freed version
 * number so the ledger never shows a gap.
 */
export const adminDeleteVersionLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { resequenceVersionLogs, compareVersions } = await import("./version-log.server");

    const { data: allRows, error: readErr } = await context.supabase
      .from("version_logs")
      .select("version")
      .limit(1000);
    if (readErr) throw new Error(readErr.message);
    const pool = (allRows ?? []).map((r: { version: string }) => r.version);

    const { error } = await context.supabase.from("version_logs").delete().eq("id", data.id);
    if (error) throw new Error(error.message);

    const remaining = [...pool].sort(compareVersions).slice(0, Math.max(pool.length - 1, 0));
    const { updated } = await resequenceVersionLogs(context.supabase, remaining);

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "delete_version_log",
      entity: "version_log",
      entity_id: data.id,
      meta: { resequenced: updated },
    });
    return { ok: true, resequenced: updated };
  });

/** Combine two or more releases into one (earliest version number is kept). */
export const adminMergeVersionLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(2).max(50) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { mergeVersionLogEntries } = await import("./version-log.server");
    const result = await mergeVersionLogEntries(context.supabase, data.ids);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "merge_version_logs",
      entity: "version_log",
      entity_id: result.keptId,
      meta: { removed: result.removed, kept_version: result.keptVersion },
    });
    return { ok: true, ...result };
  });

/** Re-run numbering so versions are sequential and gap-free. */
export const adminResequenceVersionLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { resequenceVersionLogs } = await import("./version-log.server");
    const { updated } = await resequenceVersionLogs(context.supabase);
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "resequence_version_logs",
      entity: "version_log",
      entity_id: null,
      meta: { updated },
    });
    return { ok: true, updated };
  });
