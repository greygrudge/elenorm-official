UPDATE public.ai_config SET
  active_provider = 'gemini',
  active_model = 'gemini-2.5-flash',
  fallback_provider = 'gemini',
  fallback_model = 'gemini-2.5-flash-lite',
  feature_routes = jsonb_build_object(
    'product.description',   jsonb_build_object('provider','gemini',      'model','gemini-2.5-flash'),
    'product.seo',           jsonb_build_object('provider','groq',        'model','llama-3.3-70b-versatile'),
    'site.seo',              jsonb_build_object('provider','openrouter',  'model','google/gemini-2.5-flash'),
    'product.assistant',     jsonb_build_object('provider','openrouter',  'model','meta-llama/llama-3.3-70b-instruct'),
    'product.image_analysis',jsonb_build_object('provider','gemini',      'model','gemini-2.5-flash'),
    'support.chat',          jsonb_build_object('provider','groq',        'model','llama-3.1-8b-instant'),
    'errors.analyze',        jsonb_build_object('provider','gemini',      'model','gemini-2.5-pro'),
    'analytics.insights',    jsonb_build_object('provider','openrouter',  'model','google/gemini-2.5-flash'),
    'system.test',           jsonb_build_object('provider','huggingface', 'model','meta-llama/Llama-3.3-70B-Instruct')
  )
WHERE id = 'singleton';