
-- Remove Cloudinary/ImgBB dual-host image system. Restore to Supabase Storage only.
ALTER TABLE public.product_images
  DROP COLUMN IF EXISTS cloudinary_url,
  DROP COLUMN IF EXISTS cloudinary_id,
  DROP COLUMN IF EXISTS imgbb_url,
  DROP COLUMN IF EXISTS imgbb_id,
  DROP COLUMN IF EXISTS imgbb_delete_url,
  DROP COLUMN IF EXISTS host,
  DROP COLUMN IF EXISTS provider_id,
  DROP COLUMN IF EXISTS provider_meta;

ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS storage_path text NULL;

-- Update the access-control function to drop the retired `image_hosts` area.
CREATE OR REPLACE FUNCTION public.has_area_access(_user_id uuid, _area text, _mode text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  _roles text[];
BEGIN
  IF _user_id IS NULL OR _user_id <> auth.uid() THEN
    RETURN false;
  END IF;

  SELECT array_agg(role::text) INTO _roles FROM public.user_roles WHERE user_id = _user_id;
  IF _roles IS NULL THEN RETURN false; END IF;
  IF 'admin' = ANY(_roles) THEN RETURN true; END IF;

  IF _mode = 'read' THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles)) OR ('viewer' = ANY(_roles));
  END IF;

  IF _mode = 'write' THEN
    IF _area IN ('roles','payment_methods') THEN
      RETURN false;
    END IF;
    IF _area IN ('orders','returns','reviews','pathao','notifications') THEN
      RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles));
    END IF;
    RETURN 'manager' = ANY(_roles);
  END IF;

  RETURN false;
END;
$function$;

-- Widen storage policies on product-images to any staff (not just admin) so
-- managers can upload/delete product photos via the admin product form.
DROP POLICY IF EXISTS "Admins upload product images" ON storage.objects;
DROP POLICY IF EXISTS "Admins update product images" ON storage.objects;
DROP POLICY IF EXISTS "Admins delete product images" ON storage.objects;

CREATE POLICY "Staff upload product images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_staff(auth.uid()));

CREATE POLICY "Staff update product images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_staff(auth.uid()));

CREATE POLICY "Staff delete product images"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_staff(auth.uid()));
