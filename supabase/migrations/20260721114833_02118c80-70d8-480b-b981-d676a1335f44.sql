CREATE OR REPLACE FUNCTION public.reviewable_items_for_user()
 RETURNS TABLE(order_id uuid, order_number text, delivered_at timestamp with time zone, product_id uuid, product_name text, product_slug text, image_url text, review_id uuid, review_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT o.id            AS order_id,
         o.order_number,
         o.updated_at    AS delivered_at,
         p.id            AS product_id,
         p.name          AS product_name,
         p.slug          AS product_slug,
         (
           SELECT pi.url FROM public.product_images pi
            WHERE pi.product_id = p.id
            ORDER BY pi.sort_order ASC LIMIT 1
         ) AS image_url,
         r.id            AS review_id,
         r.status        AS review_status
    FROM public.orders o
    JOIN public.order_items oi ON oi.order_id = o.id
    JOIN public.products p     ON p.id = oi.product_id
    LEFT JOIN public.reviews r
           ON r.order_id = o.id AND r.product_id = p.id
   WHERE o.status = 'delivered'
     AND auth.uid() IS NOT NULL
     AND (
       o.user_id = auth.uid()
       OR (o.email IS NOT NULL
           AND lower(o.email) = lower(coalesce((auth.jwt() ->> 'email')::text, '')))
     )
   ORDER BY o.updated_at DESC, p.name ASC;
$function$;

REVOKE ALL ON FUNCTION public.reviewable_items_for_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reviewable_items_for_user() TO authenticated;