/**
 * Server-only backup, integrity verification, storage manifest, and selective restore
 * business logic invoked by thin RPC wrappers in `src/lib/backup.functions.ts`.
 */
import { logAdminActivity } from "./admin-log.server";
import {
  NON_RESTORABLE_TABLES,
  SENSITIVE_SITE_SETTING_KEYS,
  sanitizeSiteSettingsRowsForExport,
} from "./backup-policy";

export {
  NON_RESTORABLE_TABLES,
  SENSITIVE_SITE_SETTING_KEYS,
  sanitizeSiteSettingsRowsForExport,
};

export const BACKUP_TABLES = [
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
  "cms_experience_settings",
  "cms_block_templates",
  "cms_pages",
  "cms_page_blocks",
  "products",
  "product_variants",
  "product_images",
  "search_boosts",
  "search_pinned",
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

export const STORAGE_BUCKETS = [
  "product-images",
  "review-images",
  "custom-designs",
  "avatars",
] as const;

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

export async function requireBackupRead(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin") && !roles.includes("owner")) {
    throw new Error("Forbidden — admin or owner only");
  }
  return { isOwner: roles.includes("owner") };
}

export async function requireBackupAdmin(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("admin") && !roles.includes("owner")) {
    throw new Error("Forbidden — admin or owner only");
  }
  return { isOwner: roles.includes("owner") };
}

export async function requireBackupOwner(userId: string) {
  const roles = await rolesOf(userId);
  if (!roles.includes("owner")) {
    throw new Error("Forbidden — owner only");
  }
}

async function calculateSha256(content: string): Promise<string> {
  const { computeSha256 } = await import("@/lib/rust/engine");
  return computeSha256(content);
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export async function exportAllDataJsonServer(userId: string) {
  const { isOwner } = await requireBackupRead(userId);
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
    const rowsOut =
      table === "site_settings"
        ? sanitizeSiteSettingsRowsForExport(data ?? [], isOwner)
        : (data ?? []);
    dump[table] = rowsOut;
    const count = rowsOut.length;
    stats.push({ table, rows: count });
    totalRows += count;
  }

  const exportedAt = new Date().toISOString();
  const checksum = await calculateSha256(JSON.stringify(dump));
  const payloadJson = JSON.stringify({
    exported_at: exportedAt,
    schema_version: "elenorm-2",
    sha256_checksum: checksum,
    stats,
    data: dump,
  });

  void logAdminActivity({
    user_id: userId,
    action: "backup.export_json",
    entity: "backup",
    meta: { tables: stats.length, total_rows: totalRows, checksum },
  });

  return {
    payload_json: payloadJson,
    stats,
    sha256_checksum: checksum,
    total_rows: totalRows,
    table_count: stats.length,
    size_bytes: utf8ByteLength(payloadJson),
  };
}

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

export async function exportAllDataSqlServer(userId: string) {
  const { isOwner } = await requireBackupRead(userId);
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
    const rowsOut =
      !error && data && table === "site_settings"
        ? sanitizeSiteSettingsRowsForExport(data, isOwner)
        : (data ?? []);
    if (error || rowsOut.length === 0) {
      stats.push({ table, rows: 0 });
      lines.push(`-- ${table}: 0 rows${error ? ` (error: ${error.message})` : ""}`);
      continue;
    }
    stats.push({ table, rows: rowsOut.length });
    const cols = Object.keys(rowsOut[0]);
    lines.push(`-- Table: public.${table} (${rowsOut.length} rows)`);
    lines.push(`TRUNCATE public.${table} CASCADE;`);
    for (const row of rowsOut) {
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
    user_id: userId,
    action: "backup.export_sql",
    entity: "backup",
    meta: {
      tables: stats.length,
      total_rows: stats.reduce((s, x) => s + x.rows, 0),
      checksum,
    },
  });

  return { sql: sqlWithHeader, stats, sha256_checksum: checksum };
}

type ManifestFile = { path: string; size: number | null; signed_url: string };

export async function exportStorageManifestServer(userId: string) {
  await requireBackupRead(userId);
  const { getStorage } = await import("./storage/r2.server");
  const storage = await getStorage();
  const PREFIX: Record<string, string> = {
    "product-images": "products/",
    "review-images": "reviews/",
    "custom-designs": "custom-designs/",
    avatars: "avatars/",
  };
  const buckets: Record<string, ManifestFile[]> = {};
  for (const bucket of STORAGE_BUCKETS) {
    const prefix = PREFIX[bucket];
    const files: ManifestFile[] = [];
    let token: string | undefined;
    do {
      const res = await storage.list({ prefix, maxKeys: 1000, continuationToken: token });
      for (const o of res.objects) {
        if (!o.key || o.key.endsWith("/")) continue;
        const rel = o.key.slice(prefix.length);
        if (rel.startsWith("_quarantine/")) continue;
        const signed_url = await storage.presignRead({ key: o.key, expiresIn: 60 * 60 * 6 });
        files.push({ path: rel, size: o.size ?? null, signed_url });
      }
      token = res.nextToken;
    } while (token);
    buckets[bucket] = files;
  }
  const total_files = Object.values(buckets).reduce((s, arr) => s + arr.length, 0);
  void logAdminActivity({
    user_id: userId,
    action: "backup.export_storage_manifest",
    entity: "backup",
    meta: { buckets: STORAGE_BUCKETS.length, total_files },
  });
  return { generated_at: new Date().toISOString(), buckets, total_files };
}

export async function createDatabaseSnapshotServer(userId: string, email?: string) {
  await requireBackupOwner(userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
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
  const sizeBytes = utf8ByteLength(serialized);
  const dateStr = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `elenorm-snapshot-${dateStr}.json`;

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
        created_by_email: email,
        client: "admin-backups-center",
      },
      created_by: userId,
    })
    .select("*")
    .single();

  if (dbErr) throw new Error(`Failed to record snapshot manifest: ${dbErr.message}`);

  void logAdminActivity({
    user_id: userId,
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
}

export async function listDatabaseSnapshotsServer(userId: string) {
  await requireBackupRead(userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("database_backups")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return [];
  return data ?? [];
}

export async function deleteDatabaseSnapshotServer(userId: string, id: string) {
  await requireBackupOwner(userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("database_backups").delete().eq("id", id);
  if (error) throw new Error(error.message);
  void logAdminActivity({
    user_id: userId,
    action: "backup.delete_snapshot",
    entity: "database_backups",
    entity_id: id,
  });
  return { success: true };
}

export async function restorePreviewServer(
  userId: string,
  input: { payload_json: string; selected_tables?: string[] },
) {
  await requireBackupRead(userId);
  const admin = await loadAdmin();
  let parsed: { data?: Record<string, unknown[]>; sha256_checksum?: string };
  try {
    parsed = JSON.parse(input.payload_json) as {
      data?: Record<string, unknown[]>;
      sha256_checksum?: string;
    };
  } catch {
    throw new Error("Invalid JSON payload — parsing failed");
  }

  const rows = parsed.data ?? {};
  const declaredChecksum = parsed.sha256_checksum;
  let checksumValid: boolean | null = null;
  if (declaredChecksum) {
    checksumValid = (await calculateSha256(JSON.stringify(rows))) === declaredChecksum;
  }

  const targetTables =
    input.selected_tables && input.selected_tables.length > 0
      ? input.selected_tables
      : [...BACKUP_TABLES];

  const dependencyWarnings: string[] = [];
  for (const table of targetTables) {
    const parent = TABLE_DEPENDENCIES[table];
    if (parent && !targetTables.includes(parent)) {
      dependencyWarnings.push(
        `Table "${table}" has foreign key constraints on "${parent}". Restoring "${table}" without restoring "${parent}" may cause orphan reference violations.`,
      );
    }
  }

  const diff: {
    table: string;
    incoming: number;
    existing: number;
    delta: number;
    selected: boolean;
  }[] = [];
  for (const table of BACKUP_TABLES) {
    const incoming = rows[table]?.length ?? 0;
    const { count } = await admin.from(table).select("*", { count: "exact", head: true });
    const existing = count ?? 0;
    diff.push({
      table,
      incoming,
      existing,
      delta: incoming - existing,
      selected: targetTables.includes(table),
    });
  }

  return {
    diff,
    checksum_declared: declaredChecksum ?? null,
    checksum_valid: checksumValid,
    dependency_warnings: dependencyWarnings,
    warning: "Restore is destructive. Applying replaces current data in the selected tables.",
  };
}

export async function restoreApplyServer(
  userId: string,
  input: { payload_json: string; tables?: string[] },
) {
  await requireBackupOwner(userId);
  if (input.tables?.some((t) => NON_RESTORABLE_TABLES.has(t))) {
    throw new Error(
      "Forbidden — security-sensitive tables (user_roles, admin_activity_log, payment_methods) cannot be overwritten via restore",
    );
  }
  const admin = await loadAdmin();
  let parsed: { data?: Record<string, unknown[]> };
  try {
    parsed = JSON.parse(input.payload_json) as { data?: Record<string, unknown[]> };
  } catch {
    throw new Error("Invalid JSON payload");
  }

  const rows = parsed.data ?? {};
  const restorable = (BACKUP_TABLES as readonly string[]).filter(
    (t) => !NON_RESTORABLE_TABLES.has(t),
  );
  const targetTables =
    input.tables && input.tables.length > 0
      ? input.tables.filter((t) => restorable.includes(t))
      : restorable;

  const results: { table: string; status: "ok" | "error"; rows: number; error?: string }[] = [];

  for (const table of [...targetTables].reverse()) {
    const { error } = await admin.from(table).delete().gte("created_at", "1900-01-01");
    if (error) {
      await admin.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    }
  }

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
    user_id: userId,
    action: "backup.restore_apply",
    entity: "backup",
    meta: {
      tables: results.length,
      ok: results.filter((r) => r.status === "ok").length,
      failed: results.filter((r) => r.status === "error").length,
    },
  });

  return { results };
}
