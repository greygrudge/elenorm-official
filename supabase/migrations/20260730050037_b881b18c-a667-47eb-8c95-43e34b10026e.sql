-- 1) Remove "integrations" from the publicly readable site_settings allowlist.
DROP POLICY IF EXISTS "Public can view public site settings" ON public.site_settings;

CREATE POLICY "Public can view public site settings"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (
  key = ANY (ARRAY[
    'analytics','announcement','brand','catalog','contact','cookie_consent',
    'delivery','featured_section','footer','hero','layout','loyalty',
    'page_about','page_privacy','page_shipping','page_terms','returns',
    'seo','socials','store','support','trust_badges'
  ])
);

-- Staff (non-admin) can still read every settings key, including integrations.
CREATE POLICY "Staff can view all site settings"
ON public.site_settings
FOR SELECT
TO authenticated
USING (public.is_staff(auth.uid()));

-- 2) Owner-scoped access to customer_profiles, keyed on the verified JWT email.
GRANT SELECT, UPDATE ON public.customer_profiles TO authenticated;

CREATE POLICY "Customers can view their own profile"
ON public.customer_profiles
FOR SELECT
TO authenticated
USING (
  auth.uid() IS NOT NULL
  AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
);

CREATE POLICY "Customers can update their own profile"
ON public.customer_profiles
FOR UPDATE
TO authenticated
USING (
  auth.uid() IS NOT NULL
  AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
)
WITH CHECK (
  auth.uid() IS NOT NULL
  AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
);

-- Customers may only change their own contact/delivery fields; staff-only
-- columns (notes, manual_tags, loyalty_override, email) are frozen for them.
CREATE OR REPLACE FUNCTION public.customer_profiles_restrict_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role text := current_setting('request.jwt.claim.role', true);
BEGIN
  IF _role = 'service_role' OR _role IS NULL OR _role = '' THEN
    RETURN NEW;
  END IF;
  IF public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.manual_tags IS DISTINCT FROM OLD.manual_tags
     OR NEW.loyalty_override IS DISTINCT FROM OLD.loyalty_override
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customer_profiles_restrict_self_update ON public.customer_profiles;
CREATE TRIGGER customer_profiles_restrict_self_update
BEFORE UPDATE ON public.customer_profiles
FOR EACH ROW EXECUTE FUNCTION public.customer_profiles_restrict_self_update();