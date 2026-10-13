
UPDATE public.ai_config
SET
  active_provider = 'groq',
  active_model = 'llama-3.3-70b-versatile',
  fallback_provider = 'openrouter',
  fallback_model = 'google/gemini-2.5-flash',
  feature_routes = jsonb_build_object(
    'errors.analyze',        jsonb_build_object('provider','openrouter','model','meta-llama/llama-3.3-70b-instruct'),
    'analytics.insights',    jsonb_build_object('provider','openrouter','model','google/gemini-2.5-flash'),
    'product.assistant',     jsonb_build_object('provider','openrouter','model','meta-llama/llama-3.3-70b-instruct'),
    'product.description',   jsonb_build_object('provider','groq','model','llama-3.3-70b-versatile'),
    'product.image_analysis',jsonb_build_object('provider','openrouter','model','google/gemini-2.5-flash'),
    'product.seo',           jsonb_build_object('provider','groq','model','llama-3.3-70b-versatile'),
    'site.seo',              jsonb_build_object('provider','openrouter','model','google/gemini-2.5-flash'),
    'support.chat',          jsonb_build_object('provider','groq','model','llama-3.1-8b-instant'),
    'system.test',           jsonb_build_object('provider','huggingface','model','meta-llama/Llama-3.3-70B-Instruct')
  )
WHERE id = 'singleton';
