
CREATE TABLE IF NOT EXISTS public.staff_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  admin_note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS staff_access_requests_status_idx
  ON public.staff_access_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_access_requests_user_idx
  ON public.staff_access_requests (user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON public.staff_access_requests TO authenticated;
GRANT ALL ON public.staff_access_requests TO service_role;

ALTER TABLE public.staff_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can create their own staff access request" ON public.staff_access_requests;
CREATE POLICY "Users can create their own staff access request"
  ON public.staff_access_requests FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can read their own staff access requests" ON public.staff_access_requests;
CREATE POLICY "Users can read their own staff access requests"
  ON public.staff_access_requests FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can read all staff access requests" ON public.staff_access_requests;
CREATE POLICY "Admins can read all staff access requests"
  ON public.staff_access_requests FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can update staff access requests" ON public.staff_access_requests;
CREATE POLICY "Admins can update staff access requests"
  ON public.staff_access_requests FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

DROP TRIGGER IF EXISTS staff_access_requests_touch ON public.staff_access_requests;
CREATE TRIGGER staff_access_requests_touch
  BEFORE UPDATE ON public.staff_access_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
