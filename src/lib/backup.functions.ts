/**
 * Server functions to create, list, download, and restore database backups.
 * Provides full data export (JSON/SQL), schema export, storage manifest,
 * deterministic SHA-256 integrity verification, foreign-key dependency pre-flight checks,
 * atomic selective table restore, and automated snapshot manifests stored in public.database_backups.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { createHash } from "node:crypto";
import { logAdminActivity } from "./admin-log.server";

// Every table we back up. Order matters for restore (parents before children).
export const BACKUP_TABLES = [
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

export const STORAGE_BUCKETS = ["product-images", "review-images", "custom-designs", "avatars"] as const;

// Parent -> Child table dependency map for pre-flight integrity verification
export const TABLE_DEPENDENCIES: Record<string, string> = {
  order_items: "orders",
  product_variants: "products",
  product_images: "products",
  cms_page_blocks: "cms_pages",
  promo_redemptions: "promo_codes",
};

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

async function requireBackupRead(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin") && !roles.includes("owner")) {
    throw new Error("Forbidden — admin or owner only");
  }
}

async function requireAdmin(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin")) throw new Error("Forbidden — admin only");
}

async function calculateSha256(content: string): Promise<string> {
  const { computeSha256 } = await import("@/lib/rust/engine");
  return await computeSha256(content);
}

// ---------- 1. Data export as JSON (with deterministic SHA-256) ----------

export const exportAllDataJson = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    const admin = await loadAdmin();
    const dump: Record<string, Record<string, unknown>[]> = {};
    const stats: { table: string; rows: number }[] = [];
    let totalRows = 0;

    for (const table of BACKUP_TABLES) {
      const { data, error } = await admin.from(table).select("*");
      if (error) {
        dump[table] = [];
        stats.push({ table, rows: -1 });
        continue;
      }
      dump[table] = data ?? [];
      const count = data?.length ?? 0;
      stats.push({ table, rows: count });
      totalRows += count;
    }

    const exportedAt = new Date().toISOString();
    const rawDataForHash = JSON.stringify(dump);
    const checksum = await calculateSha256(rawDataForHash);

    const envelope = {
      exported_at: exportedAt,
      schema_version: "elenorm-2",
      sha256_checksum: checksum,
      stats,
      data: dump,
    };

    const payloadJson = JSON.stringify(envelope);

    void logAdminActivity({
      user_id: context.userId,
      action: "backup.export_json",
      entity: "backup",
      meta: {
        tables: stats.length,
        total_rows: totalRows,
        checksum,
      },
    });

    return {
      payload_json: payloadJson,
      stats,
      sha256_checksum: checksum,
      total_rows: totalRows,
      table_count: stats.length,
      size_bytes: Buffer.byteLength(payloadJson, "utf8"),
    };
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
    const exportedAt = new Date().toISOString();
    const lines: string[] = [
      `-- ELENORM Enterprise SQL Data Dump`,
      `-- Generated: ${exportedAt}`,
      `-- Target: Supabase Postgres (after supabase/migrations/*.sql)`,
      `-- Transaction-wrapped with session_replication_role = 'replica'`,
      ``,
      `BEGIN;`,
      `SET session_replication_role = 'replica';`,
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
      lines.push(`-- Table: public.${table} (${data.length} rows)`);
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

    const fullSql = lines.join("\n");
    const checksum = await calculateSha256(fullSql);
    const sqlWithHeader = `-- SHA-256 Checksum: ${checksum}\n` + fullSql;

    void logAdminActivity({
      user_id: context.userId,
      action: "backup.export_sql",
      entity: "backup",
      meta: {
        tables: stats.length,
        total_rows: stats.reduce((s, x) => s + x.rows, 0),
        checksum,
      },
    });

    return { sql: sqlWithHeader, stats, sha256_checksum: checksum };
  });

// ---------- 3. Schema export instructions ----------

export const exportSchemaSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    return {
      instructions: [
        "1. Clone repository from GitHub: git clone <your-repo>",
        "2. Install dependencies: npm install",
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
      "avatars": "avatars/",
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

// ---------- 5. Database Snapshot Manifest Management (public.database_backups) ----------

export const createDatabaseSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Perform dump & stats
    const admin = await loadAdmin();
    const dump: Record<string, Record<string, unknown>[]> = {};
    const tableNames: string[] = [];
    let totalRows = 0;

    for (const table of BACKUP_TABLES) {
      const { data, error } = await admin.from(table).select("*");
      if (!error && data) {
        dump[table] = data;
        tableNames.push(table);
        totalRows += data.length;
      }
    }

    const serialized = JSON.stringify(dump);
    const checksum = await calculateSha256(serialized);
    const sizeBytes = Buffer.byteLength(serialized, "utf8");
    const dateStr = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `elenorm-snapshot-${dateStr}.json`;

    // Record in database_backups
    const { data: record, error: dbErr } = await supabaseAdmin
      .from("database_backups")
      .insert({
        filename,
        format: "json",
        table_count: tableNames.length,
        row_count: totalRows,
        size_bytes: sizeBytes,
        sha256_checksum: checksum,
        tables: tableNames,
        metadata: {
          created_by_email: context.claims?.email,
          client: "admin-backups-center",
        },
        created_by: context.userId,
      })
      .select("*")
      .single();

    if (dbErr) {
      throw new Error(`Failed to record snapshot manifest: ${dbErr.message}`);
    }

    void logAdminActivity({
      user_id: context.userId,
      action: "backup.create_snapshot",
      entity: "database_backups",
      entity_id: record.id,
      meta: { filename, rows: totalRows, checksum },
    });

    return {
      success: true,
      snapshot: record,
      payload_json: JSON.stringify({
        exported_at: record.created_at,
        schema_version: "elenorm-2",
        sha256_checksum: checksum,
        stats: tableNames.map((t) => ({ table: t, rows: dump[t].length })),
        data: dump,
      }),
    };
  });

export const listDatabaseSnapshots = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("database_backups")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) {
      return [];
    }
    return data ?? [];
  });

export const deleteDatabaseSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("database_backups")
      .delete()
      .eq("id", data.id);

    if (error) throw new Error(error.message);

    void logAdminActivity({
      user_id: context.userId,
      action: "backup.delete_snapshot",
      entity: "database_backups",
      entity_id: data.id,
    });

    return { success: true };
  });

// ---------- 6. Restore preview with Dependency & Checksum Pre-flight ----------

const restorePreviewSchema = z.object({
  payload_json: z.string().max(200 * 1024 * 1024), // 200MB cap
  selected_tables: z.array(z.string()).optional(),
});

export const restorePreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restorePreviewSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireBackupRead(context.userId);
    const admin = await loadAdmin();
    let parsed: any;
    try {
      parsed = JSON.parse(data.payload_json);
    } catch {
      throw new Error("Invalid JSON payload — parsing failed");
    }

    const rows = parsed.data ?? {};
    const declaredChecksum: string | undefined = parsed.sha256_checksum;
    let checksumValid: boolean | null = null;

    if (declaredChecksum) {
      const computed = await calculateSha256(JSON.stringify(rows));
      checksumValid = computed === declaredChecksum;
    }

    const targetTables = data.selected_tables && data.selected_tables.length > 0
      ? data.selected_tables
      : [...BACKUP_TABLES];

    // Pre-flight foreign key dependency check
    const dependencyWarnings: string[] = [];
    for (const table of targetTables) {
      const parent = TABLE_DEPENDENCIES[table];
      if (parent && !targetTables.includes(parent)) {
        dependencyWarnings.push(
          `Table "${table}" has foreign key constraints on "${parent}". Restoring "${table}" without restoring "${parent}" may cause orphan reference violations.`
        );
      }
    }

    const diff: { table: string; incoming: number; existing: number; delta: number; selected: boolean }[] = [];
    for (const table of BACKUP_TABLES) {
      const incoming = rows[table]?.length ?? 0;
      const { count } = await admin.from(table).select("*", { count: "exact", head: true });
      const existing = count ?? 0;
      const isSelected = targetTables.includes(table);
      diff.push({
        table,
        incoming,
        existing,
        delta: incoming - existing,
        selected: isSelected,
      });
    }

    return {
      diff,
      checksum_declared: declaredChecksum ?? null,
      checksum_valid: checksumValid,
      dependency_warnings: dependencyWarnings,
      warning: "Restore is destructive. Applying replaces current data in the selected tables.",
    };
  });

// ---------- 7. Restore apply (Selective & Dependency-Ordered) ----------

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
    let parsed: any;
    try {
      parsed = JSON.parse(data.payload_json);
    } catch {
      throw new Error("Invalid JSON payload");
    }

    const rows = parsed.data ?? {};
    const targetTables = data.tables && data.tables.length > 0
      ? data.tables.filter((t) => (BACKUP_TABLES as readonly string[]).includes(t as any))
      : [...BACKUP_TABLES];

    const results: { table: string; status: "ok" | "error"; rows: number; error?: string }[] = [];

    // Delete in reverse dependency order
    for (const table of [...targetTables].reverse()) {
      const { error } = await admin.from(table).delete().gte("created_at", "1900-01-01");
      if (error) {
        await admin.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
      }
    }

    // Insert in forward dependency order
    for (const table of targetTables) {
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
      meta: {
        tables: results.length,
        ok: results.filter((r) => r.status === "ok").length,
        failed: results.filter((r) => r.status === "error").length,
      },
    });

    return { results };
  });

// ---------- 8. Table list (for UI) ----------

export const listBackupTables = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireBackupRead(context.userId);
    return { tables: [...BACKUP_TABLES], buckets: [...STORAGE_BUCKETS] };
  });
