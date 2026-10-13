
-- Grant Data API access to collections so the anon storefront can list them.
GRANT SELECT ON public.collections TO anon, authenticated;
GRANT SELECT ON public.collection_products TO anon, authenticated;
GRANT ALL ON public.collections TO service_role;
GRANT ALL ON public.collection_products TO service_role;

-- Storage usage RPC (avoids '.schema("storage")' which PostgREST rejects unless exposed).
CREATE OR REPLACE FUNCTION public.storage_usage_stats()
RETURNS TABLE(bucket_id text, files bigint, bytes bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT o.bucket_id::text,
         COUNT(*)::bigint AS files,
         COALESCE(SUM(COALESCE((o.metadata->>'size')::bigint, 0)), 0)::bigint AS bytes
    FROM storage.objects o
   GROUP BY o.bucket_id
$$;

REVOKE ALL ON FUNCTION public.storage_usage_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_usage_stats() TO authenticated, service_role;
