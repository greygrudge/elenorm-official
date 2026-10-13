-- 1) Drop old multi-provider image_hosts table
DROP TABLE IF EXISTS public.image_hosts CASCADE;

-- 2) Create migration_jobs
CREATE TABLE public.migration_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'cloudinary_migration',
  status text NOT NULL DEFAULT 'running',   -- running | completed | failed | cancelled
  total integer NOT NULL DEFAULT 0,
  done integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.migration_jobs TO authenticated;
GRANT ALL ON public.migration_jobs TO service_role;

ALTER TABLE public.migration_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view migration jobs"
  ON public.migration_jobs
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER touch_migration_jobs_updated_at
  BEFORE UPDATE ON public.migration_jobs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX idx_migration_jobs_status_started ON public.migration_jobs (status, started_at DESC);