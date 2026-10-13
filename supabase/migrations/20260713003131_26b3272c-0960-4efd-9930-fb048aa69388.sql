
-- 1) Fix the orders update trigger so trusted server-side callers (service_role,
--    used by admin server functions via supabaseAdmin) are not blocked.
CREATE OR REPLACE FUNCTION public.orders_restrict_customer_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role text := current_setting('request.jwt.claim.role', true);
BEGIN
  -- Trusted backend contexts: service_role JWT, or no JWT at all
  -- (server functions calling with supabaseAdmin, migrations, cron, triggers).
  -- RLS has already gated any client-issued UPDATE before we get here.
  IF _role = 'service_role' OR _role IS NULL OR _role = '' THEN
    RETURN NEW;
  END IF;

  -- Staff/admin bypass all restrictions
  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Guest-claim path: OLD.user_id was NULL, non-staff caller.
  IF OLD.user_id IS NULL AND NEW.user_id IS NOT DISTINCT FROM auth.uid() THEN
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
    NEW := OLD;
    NEW.user_id := auth.uid();
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'not_allowed';
END;
$$;

-- 2) Sync homepage_blocks type check with the UI's block types.
ALTER TABLE public.homepage_blocks DROP CONSTRAINT IF EXISTS homepage_blocks_type_check;
ALTER TABLE public.homepage_blocks
  ADD CONSTRAINT homepage_blocks_type_check
  CHECK (type = ANY (ARRAY[
    'hero','banner','featured','bestsellers','new','flashsale',
    'testimonial','announcement','collections','newsletter',
    'trust_badges','recently_viewed'
  ]));
