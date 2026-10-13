CREATE TABLE IF NOT EXISTS public.broadcast_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subject TEXT,
  preview_text TEXT,
  content_text TEXT NOT NULL,
  content_html TEXT,
  cta_label TEXT,
  cta_url TEXT,
  channels TEXT[] NOT NULL DEFAULT '{email}',
  segment_target TEXT NOT NULL DEFAULT 'all_subscribers',
  segment_filter_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  banner_config JSONB NOT NULL DEFAULT '{"placement": "top_bar", "bg_color": "#000000", "text_color": "#ffffff", "dismissible": true, "show_cta": true}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft',
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  opened_count INTEGER NOT NULL DEFAULT 0,
  clicked_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  scheduled_for TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.broadcast_campaigns(id) ON DELETE CASCADE,
  recipient_key TEXT NOT NULL,
  recipient_type TEXT NOT NULL DEFAULT 'email',
  customer_id UUID REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'queued',
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_status ON public.broadcast_campaigns(status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_lookup ON public.broadcast_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_key ON public.broadcast_recipients(recipient_key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.broadcast_campaigns TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.broadcast_recipients TO authenticated;
GRANT SELECT ON public.broadcast_campaigns TO anon;
GRANT ALL ON public.broadcast_campaigns TO service_role;
GRANT ALL ON public.broadcast_recipients TO service_role;

ALTER TABLE public.broadcast_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_recipients ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view broadcast campaigns" ON public.broadcast_campaigns
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff with write access can manage campaigns" ON public.broadcast_campaigns
  FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'broadcasts', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'broadcasts', 'write'));

CREATE POLICY "Public can read live storefront banners" ON public.broadcast_campaigns
  FOR SELECT TO anon
  USING (
    status = 'processing'
    AND 'storefront_banner' = ANY(channels)
  );

CREATE POLICY "Staff can view broadcast recipients" ON public.broadcast_recipients
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff with write access can manage recipients" ON public.broadcast_recipients
  FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'broadcasts', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'broadcasts', 'write'));

CREATE TRIGGER broadcast_campaigns_touch_updated_at
  BEFORE UPDATE ON public.broadcast_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();