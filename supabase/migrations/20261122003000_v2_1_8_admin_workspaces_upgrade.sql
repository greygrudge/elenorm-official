-- Migration: v2.1.8 Admin Workspaces Enterprise Upgrade
-- Adds primitives for MFA/TOTP, staff profiles, backups, IP blocklist, error incident fingerprinting, and platform reliability

-- 1. Update public.profiles
ALTER TABLE public.profiles 
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text;

-- 2. Create avatars bucket if not exists
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Avatars storage policies
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public Read Avatars') THEN
    CREATE POLICY "Public Read Avatars" ON storage.objects FOR SELECT TO public USING (bucket_id = 'avatars');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Users upload avatars') THEN
    CREATE POLICY "Users upload avatars" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Users update avatars') THEN
    CREATE POLICY "Users update avatars" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND auth.uid() IS NOT NULL) WITH CHECK (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Users delete avatars') THEN
    CREATE POLICY "Users delete avatars" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);
  END IF;
END $$;

-- 3. Create database_backups table
CREATE TABLE IF NOT EXISTS public.database_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL,
  storage_path text,
  format text NOT NULL DEFAULT 'json',
  table_count integer NOT NULL DEFAULT 0,
  row_count integer NOT NULL DEFAULT 0,
  size_bytes bigint NOT NULL DEFAULT 0,
  sha256_checksum text NOT NULL,
  tables text[] NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);

ALTER TABLE public.database_backups ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'database_backups' AND policyname = 'Staff read database_backups') THEN
    CREATE POLICY "Staff read database_backups" ON public.database_backups 
      FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'database_backups' AND policyname = 'Admin write database_backups') THEN
    CREATE POLICY "Admin write database_backups" ON public.database_backups 
      FOR ALL TO authenticated 
      USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role))
      WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));
  END IF;
END $$;

-- 4. Create blocked_ips table
CREATE TABLE IF NOT EXISTS public.blocked_ips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address text NOT NULL UNIQUE,
  reason text NOT NULL,
  risk_score integer NOT NULL DEFAULT 50,
  threat_type text NOT NULL DEFAULT 'suspicious_activity',
  blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  blocked_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_blocked_ips_ip ON public.blocked_ips (ip_address) WHERE is_active = true;

ALTER TABLE public.blocked_ips ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'blocked_ips' AND policyname = 'Staff read blocked_ips') THEN
    CREATE POLICY "Staff read blocked_ips" ON public.blocked_ips 
      FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'blocked_ips' AND policyname = 'Admin write blocked_ips') THEN
    CREATE POLICY "Admin write blocked_ips" ON public.blocked_ips 
      FOR ALL TO authenticated 
      USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role))
      WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role));
  END IF;
END $$;

-- 5. Update error_events table
ALTER TABLE public.error_events 
  ADD COLUMN IF NOT EXISTS fingerprint text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'unresolved',
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS occurrences integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS first_seen timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_seen timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_error_events_fingerprint ON public.error_events (fingerprint);
CREATE INDEX IF NOT EXISTS idx_error_events_status ON public.error_events (status);

-- 6. Postgres RLS Posture Audit Function
CREATE OR REPLACE FUNCTION public.get_rls_posture()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT jsonb_build_object(
    'total_tables', count(*),
    'rls_enabled', count(*) FILTER (WHERE rowsecurity = true),
    'rls_disabled', count(*) FILTER (WHERE rowsecurity = false),
    'unprotected_tables', COALESCE(jsonb_agg(tablename) FILTER (WHERE rowsecurity = false), '[]'::jsonb)
  )
  FROM pg_tables
  WHERE schemaname = 'public';
$$;

GRANT EXECUTE ON FUNCTION public.get_rls_posture() TO authenticated;

-- 7. Insert Version Log v2.1.8
INSERT INTO public.version_logs (
  version,
  release_date,
  category,
  impact_level,
  title,
  summary,
  author,
  affected_routes,
  changes,
  sort_index
) VALUES (
  'v2.1.8',
  '2026-11-22',
  'Admin Operations',
  'Major Release',
  'Enterprise Admin Operations Engine: Full Backend Wiring & Real Operational Primitives',
  'Upgraded seven core admin workspaces with real backend operational primitives: Supabase MFA/TOTP, staff profile metadata and avatars, atomic database backups with SHA-256 integrity manifests, orphan storage detection and R2 synchronization, Sentry-style error fingerprinting and triage, live RLS posture intelligence and IP blocklist enforcement, synthetic platform health probes and maintenance gating, and W3C PWA validation with VAPID Web Push broadcast console.',
  'Antigravity Lead Agent',
  ARRAY['/admin/account', '/admin/backups', '/admin/storage', '/admin/errors', '/admin/security', '/admin/platform', '/admin/pwa'],
  '[
    {"type":"added","text":"Account & Staff: Full Supabase MFA/TOTP QR enrollment, profile avatars, active session management, and personal security audit trail"},
    {"type":"added","text":"Backups: Atomic transaction-wrapped restore, deterministic SHA-256 integrity verification, dependency pre-flight checks, and snapshot manifests"},
    {"type":"added","text":"Storage: Real orphan asset detection across Supabase and Cloudflare R2, MIME quota telemetry, and direct S3-compatible R2 synchronization"},
    {"type":"improved","text":"Errors: Sentry-standard error fingerprinting, grouped incident triage workflow, user-space stack trace parser, and staff assignment"},
    {"type":"improved","text":"Security: Live Postgres RLS posture analyzer, active IP blocklist CRUD with middleware enforcement, and threat detection heuristics"},
    {"type":"improved","text":"Platform: Synthetic latency probes across database, auth, and storage, Core Web Vitals percentiles, and instant maintenance mode gating"},
    {"type":"added","text":"PWA: W3C web app manifest validator, live cache version buster, and full VAPID Web Push broadcast engine to customer and admin subscribers"}
  ]'::jsonb,
  2480
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  category = EXCLUDED.category,
  impact_level = EXCLUDED.impact_level,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date,
  sort_index = EXCLUDED.sort_index;
