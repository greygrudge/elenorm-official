update public.ai_config
set feature_routes = coalesce(feature_routes, '{}'::jsonb) || jsonb_build_object(
  'support.chat', jsonb_build_object('provider','lovable','model','google/gemini-2.5-flash')
),
fallback_provider = 'lovable',
fallback_model = 'google/gemini-2.5-flash-lite'
where id = 'singleton';