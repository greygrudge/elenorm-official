
ALTER TABLE public.collection_events DROP CONSTRAINT IF EXISTS collection_events_event_type_check;
ALTER TABLE public.collection_events ADD CONSTRAINT collection_events_event_type_check
CHECK (event_type = ANY (ARRAY[
  'impression','click','view','filter','sort','paginate',
  'product_click','add_to_cart','wishlist_add','purchase',
  'search_impression','search_click',
  'rule_impression','rule_click',
  'campaign_impression','campaign_click',
  'block_impression','block_click',
  'recommendation_impression','recommendation_click'
]));
CREATE INDEX IF NOT EXISTS collection_events_event_type_created_idx ON public.collection_events (event_type, created_at DESC);
