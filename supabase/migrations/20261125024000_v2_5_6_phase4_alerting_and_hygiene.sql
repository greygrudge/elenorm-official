-- Migration: v2.5.6 Phase 4 Operational Alerting Deliveries & Hygiene
-- Adds durable alert_deliveries ledger for multi-channel Slack/Discord/Email fan-out
-- with cross-isolate cooldown deduplication.

CREATE TABLE IF NOT EXISTS public.alert_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('slack', 'discord', 'email', 'push')),
  severity text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  category text NOT NULL,
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error text,
  latency_ms integer,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_alert_deliveries_dedupe_created
  ON public.alert_deliveries (dedupe_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_alert_deliveries_created
  ON public.alert_deliveries (created_at DESC);

ALTER TABLE public.alert_deliveries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'alert_deliveries'
      AND policyname = 'Staff read alert deliveries'
  ) THEN
    CREATE POLICY "Staff read alert deliveries"
      ON public.alert_deliveries
      FOR SELECT
      TO authenticated
      USING (public.has_area_access(auth.uid(), 'settings', 'read'));
  END IF;
END $$;

REVOKE ALL ON TABLE public.alert_deliveries FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.alert_deliveries TO authenticated;
GRANT ALL ON TABLE public.alert_deliveries TO service_role;

INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.5.6',
  'Phase 4 Codebase Modularization, Lint Fixes & Multi-Channel Ops Alerting',
  '2026-11-25',
  'Admin Operations',
  'Principal Full-Stack Architect',
  'Feature Update',
  'Refactored 9 oversized server-function modules into thin createServerFn RPC layers backed by *.server.ts services, eliminated a conditional React Hook bug in checkout and 31 empty catch blocks, and launched deduplicated Slack, Discord, and critical Admin Email operational alert fan-out inside /admin/platform.',
  '[
    {"type": "improved", "text": "Extracted server business logic from admin, pathao, cms, pwa, homepage-blocks, reviews, backup, customers, and post-commit order flows into dedicated *.server.ts modules"},
    {"type": "fixed", "text": "Resolved conditional React useFeatureFlag hook call in /checkout, unused-expression/prefer-const/regex lint issues, 31 empty catch blocks, and deprecated inputValidator warnings"},
    {"type": "added", "text": "Built src/lib/alerting.server.ts and public.alert_deliveries table with 30-minute cross-worker deduplication fanning critical health, synthetic probe, and rate-limit outages to Slack, Discord, push, and admin email"},
    {"type": "added", "text": "Added Alert Channels & Webhook Delivery configuration, delivery log, and Send Test Alert control inside /admin/platform"}
  ]'::jsonb,
  ARRAY['/checkout', '/admin/platform', '/admin/orders', '/admin/products'],
  2590
)
ON CONFLICT DO NOTHING;
