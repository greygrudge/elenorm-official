CREATE TABLE public.storage_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  name text NOT NULL,
  url text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  content_type text NOT NULL DEFAULT 'application/octet-stream',
  folder text NOT NULL DEFAULT '',
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX storage_uploads_created_at_idx ON public.storage_uploads (created_at DESC);
CREATE INDEX storage_uploads_key_idx ON public.storage_uploads (key);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.storage_uploads TO authenticated;
GRANT ALL ON public.storage_uploads TO service_role;

ALTER TABLE public.storage_uploads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read upload history" ON public.storage_uploads
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff can insert upload history" ON public.storage_uploads
  FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "Staff can update upload history" ON public.storage_uploads
  FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "Staff can delete upload history" ON public.storage_uploads
  FOR DELETE TO authenticated USING (public.is_staff(auth.uid()));