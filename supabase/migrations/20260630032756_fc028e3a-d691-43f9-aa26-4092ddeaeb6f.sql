
REVOKE EXECUTE ON FUNCTION public.adjust_variant_stock(uuid,integer,text,uuid,text,boolean) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.adjust_variant_stock(uuid,integer,text,uuid,text,boolean) TO service_role;
