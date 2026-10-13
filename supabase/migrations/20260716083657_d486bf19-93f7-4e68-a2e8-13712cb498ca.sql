
CREATE OR REPLACE FUNCTION public.reviews_restrict_customer_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role text := current_setting('request.jwt.claim.role', true);
BEGIN
  -- Trusted backend contexts: service_role JWT, or no JWT at all
  -- (server functions using supabaseAdmin, migrations, cron, FK cascade updates).
  IF _role = 'service_role' OR _role IS NULL OR _role = '' THEN
    RETURN NEW;
  END IF;

  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.verified      IS DISTINCT FROM OLD.verified      OR
     NEW.admin_reply   IS DISTINCT FROM OLD.admin_reply   OR
     NEW.pinned        IS DISTINCT FROM OLD.pinned        OR
     NEW.helpful_count IS DISTINCT FROM OLD.helpful_count OR
     NEW.status        IS DISTINCT FROM OLD.status        OR
     NEW.source        IS DISTINCT FROM OLD.source        OR
     NEW.user_id       IS DISTINCT FROM OLD.user_id       OR
     NEW.product_id    IS DISTINCT FROM OLD.product_id    OR
     NEW.order_id      IS DISTINCT FROM OLD.order_id
  THEN
    RAISE EXCEPTION 'not_allowed: field is admin-managed';
  END IF;

  RETURN NEW;
END;
$$;
