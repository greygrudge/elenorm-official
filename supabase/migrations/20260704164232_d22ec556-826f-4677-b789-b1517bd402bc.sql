CREATE TABLE public.email_send_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  to_email text NOT NULL,
  from_email text,
  subject text NOT NULL,
  event text NOT NULL,
  order_id uuid,
  status text NOT NULL CHECK (status IN ('sent','failed','skipped')),
  provider_id text,
  error text,
  triggered_by text
);
CREATE INDEX email_send_log_created_at_idx ON public.email_send_log (created_at DESC);
CREATE INDEX email_send_log_status_idx ON public.email_send_log (status);
CREATE INDEX email_send_log_event_idx ON public.email_send_log (event);

GRANT SELECT ON public.email_send_log TO authenticated;
GRANT ALL ON public.email_send_log TO service_role;

ALTER TABLE public.email_send_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read email log"
  ON public.email_send_log
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));