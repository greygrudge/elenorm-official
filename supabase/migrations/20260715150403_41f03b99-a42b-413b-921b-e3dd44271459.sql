
-- 1. Enum for notification categories
DO $$ BEGIN
  CREATE TYPE public.notification_category AS ENUM ('access', 'business', 'system');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Per-admin notification preferences
CREATE TABLE IF NOT EXISTS public.admin_notification_prefs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category public.notification_category NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, category)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_notification_prefs TO authenticated;
GRANT ALL ON public.admin_notification_prefs TO service_role;

ALTER TABLE public.admin_notification_prefs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read their own notification prefs"
  ON public.admin_notification_prefs FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins upsert their own notification prefs"
  ON public.admin_notification_prefs FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update their own notification prefs"
  ON public.admin_notification_prefs FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete their own notification prefs"
  ON public.admin_notification_prefs FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() AND public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER trg_admin_notification_prefs_touch
  BEFORE UPDATE ON public.admin_notification_prefs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 3. Audit log of every notification sent
CREATE TABLE IF NOT EXISTS public.admin_notifications_log (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  category public.notification_category NOT NULL,
  event_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  url text,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  delivered_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped boolean NOT NULL DEFAULT false,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_notifications_log_created_idx
  ON public.admin_notifications_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_notifications_log_category_idx
  ON public.admin_notifications_log (category, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_notifications_log_target_idx
  ON public.admin_notifications_log (target_user_id, created_at DESC);

GRANT SELECT ON public.admin_notifications_log TO authenticated;
GRANT ALL ON public.admin_notifications_log TO service_role;

ALTER TABLE public.admin_notifications_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read notifications log"
  ON public.admin_notifications_log FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

-- 4. Short-term debounce table for batching bursts
CREATE TABLE IF NOT EXISTS public.notification_debounce (
  key text PRIMARY KEY,
  first_at timestamptz NOT NULL DEFAULT now(),
  last_at timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL DEFAULT 1,
  suppressed_count integer NOT NULL DEFAULT 0,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS notification_debounce_last_at_idx
  ON public.notification_debounce (last_at);

GRANT SELECT ON public.notification_debounce TO authenticated;
GRANT ALL ON public.notification_debounce TO service_role;

ALTER TABLE public.notification_debounce ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read debounce state"
  ON public.notification_debounce FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

-- 5. Low-stock threshold site setting (default 5)
INSERT INTO public.site_settings (key, value)
VALUES ('low_stock_threshold', '5'::jsonb)
ON CONFLICT (key) DO NOTHING;
