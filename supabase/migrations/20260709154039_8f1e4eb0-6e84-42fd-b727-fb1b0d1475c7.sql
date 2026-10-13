
CREATE TABLE public.automation_rules (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL,
  conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 100,
  run_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TIMESTAMP WITH TIME ZONE,
  last_result JSONB,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.automation_rules TO authenticated;
GRANT ALL ON public.automation_rules TO service_role;

ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read rules"
  ON public.automation_rules FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'products', 'read'));

CREATE POLICY "Managers can insert rules"
  ON public.automation_rules FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'products', 'write'));

CREATE POLICY "Managers can update rules"
  ON public.automation_rules FOR UPDATE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'products', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'products', 'write'));

CREATE POLICY "Managers can delete rules"
  ON public.automation_rules FOR DELETE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'products', 'write'));

CREATE TRIGGER trg_automation_rules_updated_at
  BEFORE UPDATE ON public.automation_rules
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX idx_automation_rules_trigger_enabled
  ON public.automation_rules (trigger, priority)
  WHERE enabled = true;
