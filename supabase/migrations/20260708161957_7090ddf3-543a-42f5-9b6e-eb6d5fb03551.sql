
ALTER TABLE public.email_send_log ADD COLUMN IF NOT EXISTS body_snapshot text;
ALTER TABLE public.newsletter_signups ADD COLUMN IF NOT EXISTS unsubscribed_at timestamptz;
CREATE INDEX IF NOT EXISTS newsletter_signups_active_idx ON public.newsletter_signups (created_at DESC) WHERE unsubscribed_at IS NULL;
