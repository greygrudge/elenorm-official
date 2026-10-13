/**
 * Server functions to create, list, download, and restore database backups.
 *
 * Server function module.
 */
// Backup & migration server functions.
// Provides full data export (JSON/SQL), schema export, and storage manifest.
// Use from /admin/backups.
//
// Payloads cross the RPC boundary as JSON strings (payload_json) so we bypass
// TanStack Start's strict serialization validator on Record<string, unknown[]>.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { logAdminActivity } from "./admin-log.server";

// Every table we back up. Order matters for restore (parents before children).
//
// Deliberately excluded, and why:
// - api_keys, trusted_devices, admin/customer push subscription secrets beyond
//   the admin set already listed: credential material must never leave the
//   server inside a downloadable export.
// - tables without both `created_at` and `id` (reserved_usernames,
//   customer_notification_prefs): the restore path clears a table through one
//   of those two columns, so including them would leave a half-applied restore.
// - telemetry/log tables that regenerate on their own (web vitals, api request
//   events, geo cache): large, worthless in a restore.
const BACKUP_TABLES = [
  // --- configuration ---
  "site_settings",
  "feature_flags",
  "notification_settings",
  "audit_settings",
  "automation_rules",
  "pwa_settings",
  "pwa_shortcuts",
  "shipping_zones",
  "payment_methods",
  "trust_badges",
  "homepage_blocks",
  "email_template_overrides",
  "search_synonyms",
  "search_blocked_keywords",

  // --- CMS ---
  "cms_experience_settings",
  "cms_block_templates",
  "cms_pages",
  "cms_page_blocks",

  // --- catalog ---
  "products",
  "product_variants",
  "product_images",

  // --- merchandising that references the catalog ---
  "search_boosts",
  "search_pinned",

  // --- commerce ---
  "promo_codes",
  "user_roles",
  "profiles",
  "customer_profiles",
  "orders",
  "order_items",
  "promo_redemptions",
  "reviews",
  "return_requests",
  "stock_movements",
  "newsletter_signups",

  // --- operations ---
  "storage_uploads",
  "support_conversations",
  "support_messages",
  "admin_notification_prefs",
  "admin_push_subscriptions",
  "ai_config",
  "ai_history",
  "admin_activity_log",
  "email_send_log",
] as const;

const STORAGE_BUCKETS = ["product-images", "review-images", "custom-designs"] as const;

// Loose-typed alias so `.from(dynamicString)` works without the strict
// Database union narrowing rejecting our runtime table names.
type LooseAdmin = {
  from: (t: string) => {
    select: (
      c: string,
      opts?: { count?: "exact"; head?: boolean },
    ) => Promise<{
      data: Record<string, unknown>[] | null;
      error: { message: string } | null;
      count?: number | null;
    }>;
    delete: () => {
      gte: (col: string, v: string) => Promise<{ error: { message: string } | null }>;
      neq: (col: string, v: string) => Promise<{ error: { message: string } | null }>;
    };
    insert: (rows: unknown) => Promise<{ error: { message: string } | null }>;
  };
};


async function loadAdmin(): Promise<LooseAdmin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as LooseAdmin;
}

async function rolesOf(userId: string): Promise<string[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => String(r.role));
}

/**
 * Read-side gate: admins and the owner may export/preview.
 * The owner role is globally read-only, so it stops here.
 */
async function requireBackupRead(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin") && !roles.includes("owner")) {
    throw new Error("Forbidden — admin or owner only");
  }
}

/** Write-side gate: only admins may apply a destructive restore. */
async function requireAdmin(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin")) throw new Error("Forbidden — admin only");
}

// ---------- 1. Data export as JSON (payload returned as string) ----------

export const exportAllDataJson = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    const admin = await loadAdmin();
    const dump: Record<string, Record<string, unknown>[]> = {};
    const stats: { table: string; rows: number }[] = [];
    for (const table of BACKUP_TABLES) {
      const { data, error } = await admin.from(table).select("*");
      if (error) {
        dump[table] = [];
        stats.push({ table, rows: -1 });
        continue;
      }
      dump[table] = data ?? [];
      stats.push({ table, rows: data?.length ?? 0 });
    }
    void logAdminActivity({
      user_id: context.userId,
      action: "backup.export_json",
      entity: "backup",
      meta: {
        tables: stats.length,
        total_rows: stats.reduce((s, x) => s + Math.max(0, x.rows), 0),
      },
    });
    const envelope = {
      exported_at: new Date().toISOString(),
      schema_version: "elenorm-1",
      stats,
      data: dump,
    };
    return { payload_json: JSON.stringify(envelope), stats };
  });

// ---------- 2. Data export as SQL INSERTs ----------

function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (Array.isArray(v) || (typeof v === "object" && v !== null)) {
    return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

export const exportAllDataSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    const admin = await loadAdmin();
    const lines: string[] = [
      `-- ELENORM data dump`,
      `-- Generated: ${new Date().toISOString()}`,
      `-- Run against a target Supabase project AFTER applying supabase/migrations/*.sql`,
      `-- Wrap in transaction; RLS is bypassed by the postgres role only.`,
      ``,
      `BEGIN;`,
      `SET session_replication_role = 'replica';  -- suspend triggers/FKs during load`,
      ``,
    ];
    const stats: { table: string; rows: number }[] = [];
    for (const table of BACKUP_TABLES) {
      const { data, error } = await admin.from(table).select("*");
      if (error || !data || data.length === 0) {
        stats.push({ table, rows: 0 });
        lines.push(`-- ${table}: 0 rows${error ? ` (error: ${error.message})` : ""}`);
        continue;
      }
      stats.push({ table, rows: data.length });
      const cols = Object.keys(data[0]);
      lines.push(`-- ${table}: ${data.length} rows`);
      lines.push(`TRUNCATE public.${table} CASCADE;`);
      for (const row of data) {
        const vals = cols.map((c) => sqlLiteral(row[c])).join(", ");
        lines.push(
          `INSERT INTO public.${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${vals});`,
        );
      }
      lines.push(``);
    }
    lines.push(`SET session_replication_role = 'origin';`);
    lines.push(`COMMIT;`);
    void logAdminActivity({
      user_id: context.userId,
      action: "backup.export_sql",
      entity: "backup",
      meta: { tables: stats.length, total_rows: stats.reduce((s, x) => s + x.rows, 0) },
    });
    return { sql: lines.join("\n"), stats };
  });

// ---------- 3. Schema export instructions ----------

export const exportSchemaSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    return {
      instructions: [
        "1. Export the repo via Lovable GitHub sync (Project Settings → GitHub).",
        "2. Clone locally: git clone <your repo>",
        "3. Install the Supabase CLI: https://supabase.com/docs/guides/cli",
        "4. Link to your project: supabase link --project-ref YOUR-REF",
        "5. Push all migrations: supabase db push",
        "6. Load the data dump (from the 'SQL data' tab): psql <your-db-url> < elenorm-data.sql",
        "7. Restore storage buckets (see 'Storage' tab).",
      ],
      migrations_path: "supabase/migrations/",
    };
  });

// ---------- 4. Storage manifest ----------

type ManifestFile = { path: string; size: number | null; signed_url: string };

export const exportStorageManifest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();
    const PREFIX: Record<string, string> = {
      "product-images": "products/",
      "review-images": "reviews/",
      "custom-designs": "custom-designs/",
    };
    const buckets: Record<string, ManifestFile[]> = {};
    for (const bucket of STORAGE_BUCKETS) {
      const prefix = PREFIX[bucket];
      const files: ManifestFile[] = [];
      let token: string | undefined = undefined;
      do {
        const res = await storage.list({ prefix, maxKeys: 1000, continuationToken: token });
        for (const o of res.objects) {
          if (!o.key || o.key.endsWith("/")) continue;
          const rel = o.key.slice(prefix.length);
          if (rel.startsWith("_quarantine/")) continue;
          const signed_url = await storage.presignRead({ key: o.key, expiresIn: 60 * 60 * 6 });
          files.push({
            path: rel,
            size: o.size ?? null,
            signed_url,
          });
        }
        token = res.nextToken;
      } while (token);
      buckets[bucket] = files;
    }
    const total_files = Object.values(buckets).reduce((s, arr) => s + arr.length, 0);
    void logAdminActivity({
      user_id: context.userId,
      action: "backup.export_storage_manifest",
      entity: "backup",
      meta: { buckets: STORAGE_BUCKETS.length, total_files },
    });
    return { generated_at: new Date().toISOString(), buckets, total_files };
  });


// ---------- 5. Restore preview ----------

const restorePreviewSchema = z.object({
  payload_json: z.string().max(200 * 1024 * 1024), // 200MB cap
});

export const restorePreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restorePreviewSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireBackupRead(context.userId);
    const admin = await loadAdmin();
    let parsed: { data?: Record<string, Record<string, unknown>[]> };
    try {
      parsed = JSON.parse(data.payload_json);
    } catch {
      throw new Error("Invalid JSON payload");
    }
    const rows = parsed.data ?? {};
    const diff: { table: string; incoming: number; existing: number; delta: number }[] = [];
    for (const table of BACKUP_TABLES) {
      const incoming = rows[table]?.length ?? 0;
      const { count } = await admin.from(table).select("*", { count: "exact", head: true });
      const existing = count ?? 0;
      diff.push({ table, incoming, existing, delta: incoming - existing });
    }
    return {
      diff,
      warning: "Restore is destructive. Applying replaces current data in the listed tables.",
    };
  });

// ---------- 6. Restore apply ----------

const restoreApplySchema = z.object({
  payload_json: z.string().max(200 * 1024 * 1024),
  tables: z.array(z.string()).optional(),
  confirm: z.literal("REPLACE-DATA"),
});

export const restoreApply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restoreApplySchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.userId);
    const admin = await loadAdmin();
    let parsed: { data?: Record<string, Record<string, unknown>[]> };
    try {
      parsed = JSON.parse(data.payload_json);
    } catch {
      throw new Error("Invalid JSON payload");
    }
    const rows = parsed.data ?? {};
    const targetTables = data.tables ?? [...BACKUP_TABLES];
    const results: { table: string; status: "ok" | "error"; rows: number; error?: string }[] = [];

    // Delete in reverse dependency order
    for (const table of [...targetTables].reverse()) {
      if (!(BACKUP_TABLES as readonly string[]).includes(table)) continue;
      const { error } = await admin.from(table).delete().gte("created_at", "1900-01-01");
      if (error) {
        await admin.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
      }
    }
    // Insert in forward dependency order
    for (const table of targetTables) {
      if (!(BACKUP_TABLES as readonly string[]).includes(table)) continue;
      const incoming = rows[table] ?? [];
      if (!incoming.length) {
        results.push({ table, status: "ok", rows: 0 });
        continue;
      }
      const CHUNK = 500;
      let inserted = 0;
      let errMsg: string | undefined;
      for (let i = 0; i < incoming.length; i += CHUNK) {
        const chunk = incoming.slice(i, i + CHUNK);
        const { error } = await admin.from(table).insert(chunk);
        if (error) {
          errMsg = error.message;
          break;
        }
        inserted += chunk.length;
      }
      results.push({
        table,
        status: errMsg ? "error" : "ok",
        rows: inserted,
        error: errMsg,
      });
    }
    void logAdminActivity({
      user_id: context.userId,
      action: "backup.restore_apply",
      entity: "backup",
      meta: { tables: results.length, ok: results.filter((r) => r.status === "ok").length },
    });
    return { results };
  });

// ---------- 7. Table list (for UI) ----------

export const listBackupTables = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    return { tables: [...BACKUP_TABLES], buckets: [...STORAGE_BUCKETS] };
  });
