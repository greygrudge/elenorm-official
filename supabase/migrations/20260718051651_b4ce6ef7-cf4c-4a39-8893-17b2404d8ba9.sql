CREATE OR REPLACE FUNCTION public.trending_searches(_since timestamp with time zone, _limit integer DEFAULT 10)
 RETURNS TABLE(query text, hits bigint)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT normalized AS query, count(*)::BIGINT AS hits
    FROM public.search_query_log
   WHERE created_at >= _since
     AND zero_results = false
     AND length(normalized) >= 2
   GROUP BY normalized
   ORDER BY hits DESC, max(created_at) DESC
   LIMIT GREATEST(1, LEAST(50, coalesce(_limit, 10)));
$function$;

GRANT EXECUTE ON FUNCTION public.trending_searches(timestamp with time zone, integer) TO anon, authenticated;