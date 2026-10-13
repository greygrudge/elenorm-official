CREATE TABLE public.storage_cleanup_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  run_type TEXT NOT NULL CHECK (run_type IN ('scan','dry_run','cleanup','scheduled')),
  bucket TEXT NOT NULL,
  orphans_found INTEGER NOT NULL DEFAULT 0,
  duplicates_found INTEGER NOT NULL DEFAULT 0,
  files_removed INTEGER NOT NULL DEFAULT 0,
  bytes_freed BIGINT NOT NULL DEFAULT 0,
  initiated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX storage_cleanup_history_created_at_idx
  ON public.storage_cleanup_history (created_at DESC);
CREATE INDEX storage_cleanup_history_bucket_idx
  ON public.storage_cleanup_history (bucket);

GRANT SELECT, INSERT ON public.storage_cleanup_history TO authenticated;
GRANT ALL ON public.storage_cleanup_history TO service_role;

ALTER TABLE public.storage_cleanup_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view cleanup history"
  ON public.storage_cleanup_history FOR SELECT TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'read'));

CREATE POLICY "Staff can insert cleanup entries"
  ON public.storage_cleanup_history FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE POLICY "Admins can delete cleanup history"
  ON public.storage_cleanup_history FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));