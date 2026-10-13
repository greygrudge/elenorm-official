
-- Orders: restrict guest-claim UPDATE to only setting user_id.
CREATE OR REPLACE FUNCTION public.orders_restrict_customer_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Staff/admin bypass all restrictions
  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Guest-claim path: OLD.user_id was NULL, non-staff caller.
  -- Only allow user_id to change; every other column must be identical.
  IF OLD.user_id IS NULL AND NEW.user_id IS NOT DISTINCT FROM auth.uid() THEN
    IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
      -- Rebuild NEW with only user_id changed; reject anything else.
      IF NEW.id                   IS DISTINCT FROM OLD.id                   OR
         NEW.email                IS DISTINCT FROM OLD.email                OR
         NEW.order_number         IS DISTINCT FROM OLD.order_number         OR
         NEW.status               IS DISTINCT FROM OLD.status               OR
         NEW.subtotal_bdt         IS DISTINCT FROM OLD.subtotal_bdt         OR
         NEW.discount_bdt         IS DISTINCT FROM OLD.discount_bdt         OR
         NEW.total_bdt            IS DISTINCT FROM OLD.total_bdt            OR
         NEW.created_at           IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'not_allowed: guest-claim can only set user_id';
      END IF;
      -- Force other JSON/text columns to remain unchanged by copying them
      NEW := OLD;
      NEW.user_id := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  -- Any other non-staff UPDATE path is disallowed
  RAISE EXCEPTION 'not_allowed';
END;
$$;

DROP TRIGGER IF EXISTS orders_restrict_customer_update_trg ON public.orders;
CREATE TRIGGER orders_restrict_customer_update_trg
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.orders_restrict_customer_update();

-- Reviews: prevent customers from setting verified/admin_reply/pinned/helpful_count.
CREATE OR REPLACE FUNCTION public.reviews_restrict_customer_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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

DROP TRIGGER IF EXISTS reviews_restrict_customer_update_trg ON public.reviews;
CREATE TRIGGER reviews_restrict_customer_update_trg
BEFORE UPDATE ON public.reviews
FOR EACH ROW
EXECUTE FUNCTION public.reviews_restrict_customer_update();
