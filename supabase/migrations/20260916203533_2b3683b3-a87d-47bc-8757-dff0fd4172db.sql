CREATE TABLE public.deleted_order_archive (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id uuid,
  order_number text,
  email text,
  phone text,
  customer_name text,
  address text,
  district text,
  total_bdt integer NOT NULL DEFAULT 0,
  items_qty integer NOT NULL DEFAULT 0,
  status text,
  payment_status text,
  payment_method text,
  user_id uuid,
  ip_address text,
  city text,
  country text,
  device_fingerprint text,
  risk_score integer,
  risk_level text,
  order_created_at timestamp with time zone,
  deleted_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX idx_deleted_order_archive_email ON public.deleted_order_archive (lower(email));
CREATE INDEX idx_deleted_order_archive_phone ON public.deleted_order_archive (phone);
CREATE INDEX idx_deleted_order_archive_created ON public.deleted_order_archive (created_at DESC);

GRANT SELECT ON public.deleted_order_archive TO authenticated;
GRANT ALL ON public.deleted_order_archive TO service_role;

ALTER TABLE public.deleted_order_archive ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read deleted order archive"
ON public.deleted_order_archive
FOR SELECT
TO authenticated
USING (public.is_staff(auth.uid()));

CREATE TRIGGER trg_deleted_order_archive_updated_at
BEFORE UPDATE ON public.deleted_order_archive
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
