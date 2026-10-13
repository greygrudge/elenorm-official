
-- 1) Add mirror columns to product_images
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS cloudinary_url    TEXT,
  ADD COLUMN IF NOT EXISTS cloudinary_id     TEXT,
  ADD COLUMN IF NOT EXISTS imgbb_url         TEXT,
  ADD COLUMN IF NOT EXISTS imgbb_id          TEXT,
  ADD COLUMN IF NOT EXISTS imgbb_delete_url  TEXT;

-- 2) Backfill from existing single-host rows
UPDATE public.product_images
   SET cloudinary_url = url,
       cloudinary_id  = COALESCE(cloudinary_id, provider_id)
 WHERE host = 'cloudinary' AND cloudinary_url IS NULL;

UPDATE public.product_images
   SET imgbb_url = url,
       imgbb_id  = COALESCE(imgbb_id, provider_id),
       imgbb_delete_url = COALESCE(imgbb_delete_url, (provider_meta ->> 'delete_url'))
 WHERE host = 'imgbb' AND imgbb_url IS NULL;

-- 3) Retire routing-settings table (feature simplified: always dual-upload)
DROP TABLE IF EXISTS public.image_host_settings CASCADE;
