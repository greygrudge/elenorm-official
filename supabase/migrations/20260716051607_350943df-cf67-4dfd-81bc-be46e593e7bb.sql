
CREATE TABLE public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  starts_at timestamptz,
  ends_at timestamptz,
  priority integer NOT NULL DEFAULT 100,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','scheduled','published','archived')),
  overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  targeting_rules jsonb NOT NULL DEFAULT '{"op":"and","children":[]}'::jsonb,
  banner_image_url text,
  banner_link_url text,
  discount_code text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX campaigns_status_schedule_idx ON public.campaigns (status, starts_at, ends_at);
CREATE INDEX campaigns_priority_idx ON public.campaigns (priority);

GRANT SELECT ON public.campaigns TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.campaigns TO authenticated;
GRANT ALL ON public.campaigns TO service_role;

ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read active running campaigns"
  ON public.campaigns FOR SELECT
  USING (
    (status = 'published'
      AND (starts_at IS NULL OR starts_at <= now())
      AND (ends_at   IS NULL OR ends_at   >= now()))
    OR public.is_staff(auth.uid())
  );

CREATE POLICY "Staff with merchandising write can insert campaigns"
  ON public.campaigns FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can update campaigns"
  ON public.campaigns FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can delete campaigns"
  ON public.campaigns FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE TRIGGER campaigns_touch
  BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
