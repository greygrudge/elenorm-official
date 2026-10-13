
-- Homepage block scheduling
ALTER TABLE public.homepage_blocks
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_homepage_blocks_schedule
  ON public.homepage_blocks (enabled, starts_at, ends_at);

-- Storage quarantine table (soft-delete for storage cleanup)
CREATE TABLE IF NOT EXISTS public.storage_quarantine (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket text NOT NULL,
  original_path text NOT NULL,
  quarantine_path text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  purge_after timestamptz NOT NULL,
  restored_at timestamptz,
  purged_at timestamptz,
  initiated_by uuid,
  source text NOT NULL DEFAULT 'manual',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.storage_quarantine TO authenticated;
GRANT ALL ON public.storage_quarantine TO service_role;

ALTER TABLE public.storage_quarantine ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff read quarantine" ON public.storage_quarantine;
CREATE POLICY "staff read quarantine" ON public.storage_quarantine
  FOR SELECT TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'read'));

DROP POLICY IF EXISTS "staff insert quarantine" ON public.storage_quarantine;
CREATE POLICY "staff insert quarantine" ON public.storage_quarantine
  FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

DROP POLICY IF EXISTS "staff update quarantine" ON public.storage_quarantine;
CREATE POLICY "staff update quarantine" ON public.storage_quarantine
  FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

DROP POLICY IF EXISTS "staff delete quarantine" ON public.storage_quarantine;
CREATE POLICY "staff delete quarantine" ON public.storage_quarantine
  FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE INDEX IF NOT EXISTS idx_storage_quarantine_purge
  ON public.storage_quarantine (bucket, purge_after)
  WHERE restored_at IS NULL AND purged_at IS NULL;

CREATE OR REPLACE FUNCTION public.touch_storage_quarantine_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_storage_quarantine_updated ON public.storage_quarantine;
CREATE TRIGGER trg_storage_quarantine_updated
  BEFORE UPDATE ON public.storage_quarantine
  FOR EACH ROW EXECUTE FUNCTION public.touch_storage_quarantine_updated_at();
