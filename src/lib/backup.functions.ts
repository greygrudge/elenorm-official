/**
 * Server functions to create, list, download, and restore database backups.
 *
 * Thin RPC layer; implementation resides in `src/lib/backup.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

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

export const exportAllDataJson = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exportAllDataJsonServer } = await import("./backup.server");
    return exportAllDataJsonServer(context.userId);
  });

export const exportAllDataSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exportAllDataSqlServer } = await import("./backup.server");
    return exportAllDataSqlServer(context.userId);
  });

export const exportSchemaSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireBackupRead } = await import("./backup.server");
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

export const exportStorageManifest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exportStorageManifestServer } = await import("./backup.server");
    return exportStorageManifestServer(context.userId);
  });

export const createDatabaseSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { createDatabaseSnapshotServer } = await import("./backup.server");
    return createDatabaseSnapshotServer(context.userId, context.claims?.email);
  });

export const listDatabaseSnapshots = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { listDatabaseSnapshotsServer } = await import("./backup.server");
    return listDatabaseSnapshotsServer(context.userId);
  });

export const deleteDatabaseSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { deleteDatabaseSnapshotServer } = await import("./backup.server");
    return deleteDatabaseSnapshotServer(context.userId, data.id);
  });

const restorePreviewSchema = z.object({
  payload_json: z.string().max(200 * 1024 * 1024),
  selected_tables: z.array(z.string()).optional(),
});

export const restorePreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restorePreviewSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { restorePreviewServer } = await import("./backup.server");
    return restorePreviewServer(context.userId, data);
  });

const restoreApplySchema = z.object({
  payload_json: z.string().max(200 * 1024 * 1024),
  tables: z.array(z.string()).optional(),
  confirm: z.literal("REPLACE-DATA"),
});

export const restoreApply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => restoreApplySchema.parse(d))
  .handler(async ({ data, context }) => {
    const { restoreApplyServer } = await import("./backup.server");
    return restoreApplyServer(context.userId, data);
  });

export const listBackupTables = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const {
      BACKUP_TABLES: tables,
      STORAGE_BUCKETS: buckets,
      requireBackupRead,
    } = await import("./backup.server");
    await requireBackupRead(context.userId);
    return { tables: [...tables], buckets: [...buckets] };
  });
