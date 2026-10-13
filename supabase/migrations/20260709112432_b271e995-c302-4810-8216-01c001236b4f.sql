
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE public.product_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  locale text NOT NULL,
  name text,
  short_description text,
  long_description text,
  seo_title text,
  meta_description text,
  model text,
  provider text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, locale)
);
CREATE INDEX idx_product_translations_product ON public.product_translations (product_id);
CREATE INDEX idx_product_translations_locale ON public.product_translations (locale);

GRANT SELECT ON public.product_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_translations TO authenticated;
GRANT ALL ON public.product_translations TO service_role;

ALTER TABLE public.product_translations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read translations" ON public.product_translations FOR SELECT USING (true);
CREATE POLICY "Staff write translations" ON public.product_translations
  FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'products', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'products', 'write'));

CREATE TRIGGER product_translations_updated_at
  BEFORE UPDATE ON public.product_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.product_embeddings (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  embedding extensions.vector(768) NOT NULL,
  content_hash text,
  model text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_product_embeddings_vec
  ON public.product_embeddings
  USING ivfflat (embedding extensions.vector_cosine_ops)
  WITH (lists = 100);

GRANT SELECT ON public.product_embeddings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_embeddings TO authenticated;
GRANT ALL ON public.product_embeddings TO service_role;

ALTER TABLE public.product_embeddings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read embeddings" ON public.product_embeddings FOR SELECT USING (true);
CREATE POLICY "Staff write embeddings" ON public.product_embeddings
  FOR ALL TO authenticated
  USING (public.is_staff(auth.uid()))
  WITH CHECK (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.search_products_semantic(
  _query_embedding extensions.vector(768),
  _match_count int DEFAULT 12,
  _min_similarity float DEFAULT 0.35
)
RETURNS TABLE (product_id uuid, similarity float)
LANGUAGE sql
STABLE
SET search_path TO 'public','extensions'
AS $$
  SELECT pe.product_id,
         1 - (pe.embedding <=> _query_embedding) AS similarity
  FROM public.product_embeddings pe
  JOIN public.products p ON p.id = pe.product_id
  WHERE p.active = true
    AND 1 - (pe.embedding <=> _query_embedding) >= _min_similarity
  ORDER BY pe.embedding <=> _query_embedding ASC
  LIMIT _match_count;
$$;

GRANT EXECUTE ON FUNCTION public.search_products_semantic(extensions.vector, int, float) TO anon, authenticated;

CREATE TABLE public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  session_id text,
  title text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','escalated')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_conv_user ON public.support_conversations (user_id);
CREATE INDEX idx_support_conv_session ON public.support_conversations (session_id);
CREATE INDEX idx_support_conv_created ON public.support_conversations (created_at DESC);

GRANT SELECT ON public.support_conversations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_conversations TO authenticated;
GRANT ALL ON public.support_conversations TO service_role;

ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read all support" ON public.support_conversations
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Users read own support" ON public.support_conversations
  FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND user_id = auth.uid());

CREATE TRIGGER support_conv_updated_at
  BEFORE UPDATE ON public.support_conversations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','system')),
  content text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_messages_conv ON public.support_messages (conversation_id, created_at);

GRANT SELECT ON public.support_messages TO anon;
GRANT SELECT, INSERT ON public.support_messages TO authenticated;
GRANT ALL ON public.support_messages TO service_role;

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read all messages" ON public.support_messages
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Users read own messages" ON public.support_messages
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.support_conversations c WHERE c.id = conversation_id AND c.user_id = auth.uid())
  );

INSERT INTO public.feature_flags (key, label, description, category, enabled)
VALUES
  ('translation', 'Product translations (AI)', 'Show translated product content per locale', 'storefront', false),
  ('semantic_search', 'Semantic search', 'Use AI embeddings for storefront search', 'storefront', false),
  ('support_chat', 'Customer support chat (AI)', 'Show the AI chat widget on the storefront', 'storefront', false)
ON CONFLICT (key) DO NOTHING;
