CREATE TABLE IF NOT EXISTS public.abandoned_carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  customer_name text,
  phone text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  item_count integer NOT NULL DEFAULT 0,
  subtotal_bdt integer NOT NULL DEFAULT 0,
  recovery_token text NOT NULL DEFAULT encode(extensions.gen_random_bytes(18), 'hex'),
  source text,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  reminded_at timestamptz,
  remind_count integer NOT NULL DEFAULT 0,
  last_error text,
  recovered_at timestamptz,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS abandoned_carts_token_key ON public.abandoned_carts (recovery_token);
CREATE UNIQUE INDEX IF NOT EXISTS abandoned_carts_open_email_key ON public.abandoned_carts (lower(email)) WHERE recovered_at IS NULL;
CREATE INDEX IF NOT EXISTS abandoned_carts_pending_idx ON public.abandoned_carts (last_activity_at) WHERE recovered_at IS NULL AND reminded_at IS NULL;
CREATE INDEX IF NOT EXISTS abandoned_carts_created_idx ON public.abandoned_carts (created_at DESC);

GRANT ALL ON public.abandoned_carts TO service_role;
GRANT SELECT ON public.abandoned_carts TO authenticated;

ALTER TABLE public.abandoned_carts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can view abandoned carts"
ON public.abandoned_carts FOR SELECT TO authenticated
USING (public.has_area_access(auth.uid(), 'newsletter', 'read'));

CREATE TRIGGER abandoned_carts_touch
BEFORE UPDATE ON public.abandoned_carts
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();