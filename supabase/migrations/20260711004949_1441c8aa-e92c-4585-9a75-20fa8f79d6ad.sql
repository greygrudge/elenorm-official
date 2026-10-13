ALTER TABLE public.email_send_log ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.email_send_log ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS email_send_log_provider_idx ON public.email_send_log (provider);