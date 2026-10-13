
-- =====================================================================
-- Customer Notification Center: full schema foundation
-- =====================================================================

-- Enum: notification categories customers see
DO $$ BEGIN
  CREATE TYPE public.notification_category AS ENUM (
    'orders',
    'reviews',
    'promotions',
    'discounts',
    'new_arrivals',
    'announcements',
    'account_security'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Enum: delivery channel
DO $$ BEGIN
  CREATE TYPE public.notification_channel AS ENUM ('in_app', 'push', 'email');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Enum: delivery status per channel
DO $$ BEGIN
  CREATE TYPE public.notification_delivery_status AS ENUM (
    'pending',
    'sent',
    'delivered',
    'failed',
    'skipped'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =====================================================================
-- customer_notifications: one row per notification per recipient
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.customer_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  category public.notification_category NOT NULL,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  deep_link TEXT,
  image_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  broadcast_id UUID,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_notifications TO authenticated;
GRANT ALL ON public.customer_notifications TO service_role;
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_customer_notifications_user
  ON public.customer_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_user_unread
  ON public.customer_notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customer_notifications_category
  ON public.customer_notifications (user_id, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_broadcast
  ON public.customer_notifications (broadcast_id) WHERE broadcast_id IS NOT NULL;

CREATE POLICY "own_notifications_select" ON public.customer_notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own_notifications_update" ON public.customer_notifications
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own_notifications_delete" ON public.customer_notifications
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "staff_notifications_all" ON public.customer_notifications
  FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

-- =====================================================================
-- customer_notification_prefs: per-user, per-category channel toggles
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.customer_notification_prefs (
  user_id UUID NOT NULL,
  category public.notification_category NOT NULL,
  in_app BOOLEAN NOT NULL DEFAULT true,
  push BOOLEAN NOT NULL DEFAULT true,
  email BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_notification_prefs TO authenticated;
GRANT ALL ON public.customer_notification_prefs TO service_role;
ALTER TABLE public.customer_notification_prefs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own_prefs_all" ON public.customer_notification_prefs
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "staff_prefs_read" ON public.customer_notification_prefs
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE TRIGGER customer_notification_prefs_touch
  BEFORE UPDATE ON public.customer_notification_prefs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- =====================================================================
-- customer_push_subscriptions: browser push endpoints per user
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.customer_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_push_subscriptions TO authenticated;
GRANT ALL ON public.customer_push_subscriptions TO service_role;
ALTER TABLE public.customer_push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_customer_push_user ON public.customer_push_subscriptions (user_id);

CREATE POLICY "own_push_all" ON public.customer_push_subscriptions
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- =====================================================================
-- notification_delivery_log: per-channel delivery audit
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.notification_delivery_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID REFERENCES public.customer_notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  channel public.notification_channel NOT NULL,
  status public.notification_delivery_status NOT NULL DEFAULT 'pending',
  error TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

GRANT SELECT ON public.notification_delivery_log TO authenticated;
GRANT ALL ON public.notification_delivery_log TO service_role;
ALTER TABLE public.notification_delivery_log ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_ndl_notification ON public.notification_delivery_log (notification_id);
CREATE INDEX IF NOT EXISTS idx_ndl_user_time ON public.notification_delivery_log (user_id, attempted_at DESC);

CREATE POLICY "own_delivery_log_select" ON public.notification_delivery_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "staff_delivery_log_all" ON public.notification_delivery_log
  FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

-- =====================================================================
-- notification_broadcasts: admin-created broadcasts
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.notification_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category public.notification_category NOT NULL,
  deep_link TEXT,
  image_url TEXT,
  -- segment: 'all' | 'signed_in' | 'has_orders' | 'no_orders' | 'user_ids'
  segment TEXT NOT NULL DEFAULT 'all',
  segment_user_ids UUID[] DEFAULT NULL,
  channels public.notification_channel[] NOT NULL DEFAULT ARRAY['in_app','push','email']::public.notification_channel[],
  scheduled_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | scheduled | sending | sent | failed
  total_recipients INTEGER,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb, -- {in_app: {sent, failed}, push: {...}, email: {...}}
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_broadcasts TO authenticated;
GRANT ALL ON public.notification_broadcasts TO service_role;
ALTER TABLE public.notification_broadcasts ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_broadcasts_status ON public.notification_broadcasts (status, scheduled_at);

CREATE POLICY "staff_broadcasts_all" ON public.notification_broadcasts
  FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

CREATE TRIGGER notification_broadcasts_touch
  BEFORE UPDATE ON public.notification_broadcasts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- =====================================================================
-- notification_settings: single-row admin config (retention etc.)
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.notification_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  retention_days INTEGER NOT NULL DEFAULT 90, -- 0 = never
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.notification_settings TO authenticated;
GRANT ALL ON public.notification_settings TO service_role;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "notification_settings_read" ON public.notification_settings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "notification_settings_staff_write" ON public.notification_settings
  FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

INSERT INTO public.notification_settings (id, retention_days) VALUES (true, 90)
  ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER notification_settings_touch
  BEFORE UPDATE ON public.notification_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- =====================================================================
-- order_timeline_events: persistent order status history
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.order_timeline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL, -- order_received, payment_confirmed, confirmed, preparing, packed, shipped, out_for_delivery, delivered, cancelled, refunded
  title TEXT NOT NULL,
  note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.order_timeline_events TO authenticated;
GRANT ALL ON public.order_timeline_events TO service_role;
ALTER TABLE public.order_timeline_events ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_order_timeline_order ON public.order_timeline_events (order_id, created_at ASC);

CREATE POLICY "order_timeline_owner_select" ON public.order_timeline_events
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_timeline_events.order_id
        AND (o.user_id = auth.uid()
             OR (o.email IS NOT NULL AND lower(o.email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))))
    )
  );
CREATE POLICY "order_timeline_staff_all" ON public.order_timeline_events
  FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

-- =====================================================================
-- Helpers
-- =====================================================================

-- Unread count for the current user
CREATE OR REPLACE FUNCTION public.customer_notification_unread_count()
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(count(*)::INTEGER, 0)
    FROM public.customer_notifications
   WHERE user_id = auth.uid() AND read_at IS NULL;
$$;

GRANT EXECUTE ON FUNCTION public.customer_notification_unread_count() TO authenticated;

-- Mark all as read for current user
CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE _n INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  WITH upd AS (
    UPDATE public.customer_notifications
       SET read_at = now()
     WHERE user_id = auth.uid() AND read_at IS NULL
     RETURNING id
  ) SELECT count(*) INTO _n FROM upd;
  RETURN COALESCE(_n, 0);
END $$;

GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;

-- Retention purge (called by cron)
CREATE OR REPLACE FUNCTION public.purge_expired_notifications()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _days INTEGER;
  _cutoff TIMESTAMPTZ;
  _n INTEGER := 0;
BEGIN
  SELECT retention_days INTO _days FROM public.notification_settings WHERE id = true;
  IF _days IS NULL OR _days <= 0 THEN RETURN 0; END IF;
  _cutoff := now() - make_interval(days => _days);
  WITH del AS (
    DELETE FROM public.customer_notifications
     WHERE created_at < _cutoff
     RETURNING id
  ) SELECT count(*) INTO _n FROM del;
  RETURN COALESCE(_n, 0);
END $$;

-- Seed default prefs for existing users (they can override any time)
INSERT INTO public.customer_notification_prefs (user_id, category, in_app, push, email)
SELECT p.user_id, c.category, true, true, true
  FROM public.profiles p
 CROSS JOIN (
   SELECT unnest(enum_range(NULL::public.notification_category)) AS category
 ) c
ON CONFLICT (user_id, category) DO NOTHING;
