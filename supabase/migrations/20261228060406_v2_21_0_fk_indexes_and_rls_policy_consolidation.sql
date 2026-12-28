-- Migration: v2_21_0_fk_indexes_and_rls_policy_consolidation
-- Created (UTC): 2026-12-28T06:04:06.000Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

-- 1. Covering B-tree indexes for the 16 remaining unindexed foreign keys (16 -> 0).
CREATE INDEX IF NOT EXISTS idx_api_keys_updated_by
  ON public.api_keys (updated_by) WHERE updated_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_automation_rules_created_by
  ON public.automation_rules (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_blocked_ips_blocked_by
  ON public.blocked_ips (blocked_by) WHERE blocked_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_created_by
  ON public.broadcast_campaigns (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_customer_id
  ON public.broadcast_recipients (customer_id) WHERE customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_block_templates_created_by
  ON public.cms_block_templates (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_experience_settings_updated_by
  ON public.cms_experience_settings (updated_by) WHERE updated_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_media_created_by
  ON public.cms_media (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_page_versions_created_by
  ON public.cms_page_versions (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cms_pages_created_by
  ON public.cms_pages (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_database_backups_created_by
  ON public.database_backups (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_error_events_assigned_to
  ON public.error_events (assigned_to) WHERE assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_migration_jobs_created_by
  ON public.migration_jobs (created_by) WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_staff_access_requests_reviewed_by
  ON public.staff_access_requests (reviewed_by) WHERE reviewed_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_history_initiated_by
  ON public.storage_cleanup_history (initiated_by) WHERE initiated_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_storage_uploads_uploaded_by
  ON public.storage_uploads (uploaded_by) WHERE uploaded_by IS NOT NULL;

-- 2. Drop duplicate / subsumed permissive SELECT policies (preserves exact access).
DROP POLICY IF EXISTS "admins read activity log" ON public.admin_activity_log;
DROP POLICY IF EXISTS "Staff read embeddings" ON public.product_embeddings;

-- 3. Split FOR ALL write policies into INSERT / UPDATE / DELETE TO authenticated
--    so they no longer overlap with dedicated SELECT policies (multiple_permissive_policies).
--    Explicitly skips `payment_methods` per locked project constraints.

-- 3a. public.pwa_screenshots (was FOR ALL TO public -> INSERT/UPDATE/DELETE TO authenticated)
DROP POLICY IF EXISTS "pwa_screenshots staff write" ON public.pwa_screenshots;
DROP POLICY IF EXISTS "pwa_screenshots staff insert" ON public.pwa_screenshots;
DROP POLICY IF EXISTS "pwa_screenshots staff update" ON public.pwa_screenshots;
DROP POLICY IF EXISTS "pwa_screenshots staff delete" ON public.pwa_screenshots;
CREATE POLICY "pwa_screenshots staff insert" ON public.pwa_screenshots
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));
CREATE POLICY "pwa_screenshots staff update" ON public.pwa_screenshots
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));
CREATE POLICY "pwa_screenshots staff delete" ON public.pwa_screenshots
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));

-- 3b. public.ai_config
DROP POLICY IF EXISTS "manager write ai_config" ON public.ai_config;
DROP POLICY IF EXISTS "manager insert ai_config" ON public.ai_config;
DROP POLICY IF EXISTS "manager update ai_config" ON public.ai_config;
DROP POLICY IF EXISTS "manager delete ai_config" ON public.ai_config;
CREATE POLICY "manager insert ai_config" ON public.ai_config
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));
CREATE POLICY "manager update ai_config" ON public.ai_config
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));
CREATE POLICY "manager delete ai_config" ON public.ai_config
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'settings'::text, 'write'::text));

-- 3c. public.blocked_ips
DROP POLICY IF EXISTS "Admin write blocked_ips" ON public.blocked_ips;
DROP POLICY IF EXISTS "Admin insert blocked_ips" ON public.blocked_ips;
DROP POLICY IF EXISTS "Admin update blocked_ips" ON public.blocked_ips;
DROP POLICY IF EXISTS "Admin delete blocked_ips" ON public.blocked_ips;
CREATE POLICY "Admin insert blocked_ips" ON public.blocked_ips
  FOR INSERT TO authenticated
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));
CREATE POLICY "Admin update blocked_ips" ON public.blocked_ips
  FOR UPDATE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role))
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));
CREATE POLICY "Admin delete blocked_ips" ON public.blocked_ips
  FOR DELETE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));

-- 3d. public.broadcast_campaigns
DROP POLICY IF EXISTS "Staff with write access can manage campaigns" ON public.broadcast_campaigns;
DROP POLICY IF EXISTS "Staff with write access can insert campaigns" ON public.broadcast_campaigns;
DROP POLICY IF EXISTS "Staff with write access can update campaigns" ON public.broadcast_campaigns;
DROP POLICY IF EXISTS "Staff with write access can delete campaigns" ON public.broadcast_campaigns;
CREATE POLICY "Staff with write access can insert campaigns" ON public.broadcast_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));
CREATE POLICY "Staff with write access can update campaigns" ON public.broadcast_campaigns
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));
CREATE POLICY "Staff with write access can delete campaigns" ON public.broadcast_campaigns
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));

-- 3e. public.broadcast_recipients
DROP POLICY IF EXISTS "Staff with write access can manage recipients" ON public.broadcast_recipients;
DROP POLICY IF EXISTS "Staff with write access can insert recipients" ON public.broadcast_recipients;
DROP POLICY IF EXISTS "Staff with write access can update recipients" ON public.broadcast_recipients;
DROP POLICY IF EXISTS "Staff with write access can delete recipients" ON public.broadcast_recipients;
CREATE POLICY "Staff with write access can insert recipients" ON public.broadcast_recipients
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));
CREATE POLICY "Staff with write access can update recipients" ON public.broadcast_recipients
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));
CREATE POLICY "Staff with write access can delete recipients" ON public.broadcast_recipients
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'broadcasts'::text, 'write'::text));

-- 3f. public.cms_experience_settings
DROP POLICY IF EXISTS "cxp settings staff write" ON public.cms_experience_settings;
DROP POLICY IF EXISTS "cxp settings staff insert" ON public.cms_experience_settings;
DROP POLICY IF EXISTS "cxp settings staff update" ON public.cms_experience_settings;
DROP POLICY IF EXISTS "cxp settings staff delete" ON public.cms_experience_settings;
CREATE POLICY "cxp settings staff insert" ON public.cms_experience_settings
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));
CREATE POLICY "cxp settings staff update" ON public.cms_experience_settings
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));
CREATE POLICY "cxp settings staff delete" ON public.cms_experience_settings
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));

-- 3g. public.cms_media
DROP POLICY IF EXISTS "cms_media staff write" ON public.cms_media;
DROP POLICY IF EXISTS "cms_media staff insert" ON public.cms_media;
DROP POLICY IF EXISTS "cms_media staff update" ON public.cms_media;
DROP POLICY IF EXISTS "cms_media staff delete" ON public.cms_media;
CREATE POLICY "cms_media staff insert" ON public.cms_media
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));
CREATE POLICY "cms_media staff update" ON public.cms_media
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));
CREATE POLICY "cms_media staff delete" ON public.cms_media
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'homepage'::text, 'write'::text));

-- 3h. public.database_backups
DROP POLICY IF EXISTS "Admin write database_backups" ON public.database_backups;
DROP POLICY IF EXISTS "Admin insert database_backups" ON public.database_backups;
DROP POLICY IF EXISTS "Admin update database_backups" ON public.database_backups;
DROP POLICY IF EXISTS "Admin delete database_backups" ON public.database_backups;
CREATE POLICY "Admin insert database_backups" ON public.database_backups
  FOR INSERT TO authenticated
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));
CREATE POLICY "Admin update database_backups" ON public.database_backups
  FOR UPDATE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role))
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));
CREATE POLICY "Admin delete database_backups" ON public.database_backups
  FOR DELETE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR has_role((SELECT auth.uid()), 'owner'::app_role));

-- 3i. public.feature_flags
DROP POLICY IF EXISTS "feature_flags_admin_write" ON public.feature_flags;
DROP POLICY IF EXISTS "feature_flags_admin_insert" ON public.feature_flags;
DROP POLICY IF EXISTS "feature_flags_admin_update" ON public.feature_flags;
DROP POLICY IF EXISTS "feature_flags_admin_delete" ON public.feature_flags;
CREATE POLICY "feature_flags_admin_insert" ON public.feature_flags
  FOR INSERT TO authenticated
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role));
CREATE POLICY "feature_flags_admin_update" ON public.feature_flags
  FOR UPDATE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role))
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role));
CREATE POLICY "feature_flags_admin_delete" ON public.feature_flags
  FOR DELETE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role));

-- 3j. public.observability_alerts
DROP POLICY IF EXISTS "admin write alerts" ON public.observability_alerts;
DROP POLICY IF EXISTS "admin insert alerts" ON public.observability_alerts;
DROP POLICY IF EXISTS "admin update alerts" ON public.observability_alerts;
DROP POLICY IF EXISTS "admin delete alerts" ON public.observability_alerts;
CREATE POLICY "admin insert alerts" ON public.observability_alerts
  FOR INSERT TO authenticated
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role));
CREATE POLICY "admin update alerts" ON public.observability_alerts
  FOR UPDATE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role))
  WITH CHECK (has_role((SELECT auth.uid()), 'admin'::app_role));
CREATE POLICY "admin delete alerts" ON public.observability_alerts
  FOR DELETE TO authenticated
  USING (has_role((SELECT auth.uid()), 'admin'::app_role));

-- 3k. public.pathao_reliability_cache
DROP POLICY IF EXISTS "staff_write_reliability_cache" ON public.pathao_reliability_cache;
DROP POLICY IF EXISTS "staff_insert_reliability_cache" ON public.pathao_reliability_cache;
DROP POLICY IF EXISTS "staff_update_reliability_cache" ON public.pathao_reliability_cache;
DROP POLICY IF EXISTS "staff_delete_reliability_cache" ON public.pathao_reliability_cache;
CREATE POLICY "staff_insert_reliability_cache" ON public.pathao_reliability_cache
  FOR INSERT TO authenticated
  WITH CHECK (has_area_access((SELECT auth.uid()), 'pathao'::text, 'write'::text));
CREATE POLICY "staff_update_reliability_cache" ON public.pathao_reliability_cache
  FOR UPDATE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'pathao'::text, 'write'::text))
  WITH CHECK (has_area_access((SELECT auth.uid()), 'pathao'::text, 'write'::text));
CREATE POLICY "staff_delete_reliability_cache" ON public.pathao_reliability_cache
  FOR DELETE TO authenticated
  USING (has_area_access((SELECT auth.uid()), 'pathao'::text, 'write'::text));

-- 4. Log release v2.21.0 in public.version_logs (idempotent).
INSERT INTO public.version_logs (
  version,
  sort_index,
  release_date,
  category,
  author,
  impact_level,
  title,
  summary,
  changes,
  affected_routes
)
SELECT
  'v2.21.0',
  22100,
  '2026-12-28',
  'Database & API',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Zero-Vulnerability Dependencies, Latin Font Trimming, Storefront Polish & Full FK/RLS Consolidation',
  'Removed unused vercel CLI devDependency (clearing all remaining npm advisories down to 0 total), trimmed non-Latin @fontsource imports to Latin-only subsets, fixed /auth link wrapping and /track-order + /contact placeholder consistency, added covering indexes for all 16 remaining unindexed foreign keys, and consolidated overlapping RLS write policies.',
  '[
    {"type": "fixed", "text": "Removed unused vercel CLI devDependency from package.json, eliminating all 35 remaining dev advisories (0 total vulnerabilities across npm audit)"},
    {"type": "improved", "text": "Switched @fontsource imports (Poppins, Inter, Fraunces) in src/styles.css to Latin-only CSS subsets, stripping unused Cyrillic, Greek, Vietnamese, and Devanagari font assets from production builds"},
    {"type": "improved", "text": "Fixed two-line wrapping on /auth secondary actions (Create account / Forgot password?), added min-h-9 tap targets and aria-hidden icon markup on /track-order, and aligned order-number placeholders to real EL-1006 format across /track-order and /contact"},
    {"type": "improved", "text": "Added covering B-tree indexes for all 16 remaining unindexed foreign keys (24 -> 0 across v2.20.0–v2.21.0) and split 11 overlapping FOR ALL RLS write policies into explicit INSERT/UPDATE/DELETE TO authenticated policies while dropping 2 redundant SELECT policies"}
  ]'::jsonb,
  ARRAY['/auth','/track-order','/contact','/','/shop']
WHERE NOT EXISTS (
  SELECT 1 FROM public.version_logs WHERE version = 'v2.21.0'
);
