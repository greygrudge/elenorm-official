
CREATE TABLE public.cms_block_templates (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  responsive JSONB NOT NULL DEFAULT '{}'::jsonb,
  visibility_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  thumbnail_url TEXT,
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX cms_block_templates_kind_idx ON public.cms_block_templates(kind);
CREATE INDEX cms_block_templates_tags_idx ON public.cms_block_templates USING GIN(tags);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_block_templates TO authenticated;
GRANT ALL ON public.cms_block_templates TO service_role;

ALTER TABLE public.cms_block_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view templates"
  ON public.cms_block_templates FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Managers can insert templates"
  ON public.cms_block_templates FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'cms', 'write'));

CREATE POLICY "Managers can update templates"
  ON public.cms_block_templates FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'cms', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'cms', 'write'));

CREATE POLICY "Managers can delete templates"
  ON public.cms_block_templates FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'cms', 'write'));

CREATE TRIGGER cms_block_templates_touch
  BEFORE UPDATE ON public.cms_block_templates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
