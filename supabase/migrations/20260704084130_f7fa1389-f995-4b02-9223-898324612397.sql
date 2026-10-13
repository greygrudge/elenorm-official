CREATE TABLE IF NOT EXISTS public.newsletter_signups (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS newsletter_signups_email_key
  ON public.newsletter_signups (lower(email));

GRANT SELECT, INSERT ON public.newsletter_signups TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.newsletter_signups TO authenticated;
GRANT ALL ON public.newsletter_signups TO service_role;

ALTER TABLE public.newsletter_signups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can subscribe" ON public.newsletter_signups;
CREATE POLICY "Anyone can subscribe"
  ON public.newsletter_signups
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can read signups" ON public.newsletter_signups;
CREATE POLICY "Admins can read signups"
  ON public.newsletter_signups
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete signups" ON public.newsletter_signups;
CREATE POLICY "Admins can delete signups"
  ON public.newsletter_signups
  FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));