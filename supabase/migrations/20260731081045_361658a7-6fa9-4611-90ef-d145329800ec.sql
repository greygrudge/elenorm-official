-- 1. Columns for triage
ALTER TABLE public.support_conversations
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS priority smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_customer_at timestamptz,
  ADD COLUMN IF NOT EXISTS message_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_message_preview text;

-- 2. Indexes for a 1000+ concurrent queue
CREATE INDEX IF NOT EXISTS idx_support_conv_status_updated
  ON public.support_conversations (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_conv_escalated
  ON public.support_conversations (escalated_at DESC) WHERE status = 'escalated';
CREATE INDEX IF NOT EXISTS idx_support_conv_assigned
  ON public.support_conversations (assigned_to) WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_conv_category
  ON public.support_conversations (category, status);
CREATE INDEX IF NOT EXISTS idx_support_msgs_conv_created
  ON public.support_messages (conversation_id, created_at DESC);

-- 3. Classifier
CREATE OR REPLACE FUNCTION public.support_classify(_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN _text IS NULL THEN 'general'
    WHEN lower(_text) ~ '(refund|return|exchange|replace|damaged|wrong item|broken)' THEN 'returns'
    WHEN lower(_text) ~ '(track|tracking|where is my|delivery|deliver|courier|pathao|shipment|shipping)' THEN 'delivery'
    WHEN lower(_text) ~ '(order|invoice|receipt|cancel my|placed an order|order id|order number)' THEN 'orders'
    WHEN lower(_text) ~ '(size|sizing|fit|measurement|chest|length|large|medium|small|xl)' THEN 'sizing'
    WHEN lower(_text) ~ '(payment|bkash|nagad|cash on delivery|cod|paid|charge|price|discount|promo|coupon)' THEN 'payment'
    WHEN lower(_text) ~ '(stock|available|restock|color|colour|fabric|material|product|design|custom)' THEN 'product'
    WHEN lower(_text) ~ '(complain|complaint|terrible|worst|scam|angry|unacceptable|report)' THEN 'complaint'
    ELSE 'general'
  END
$$;

-- 4. Keep conversation triage fields fresh on every message
CREATE OR REPLACE FUNCTION public.support_messages_sync_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _cat text;
  _prio smallint;
BEGIN
  IF NEW.role = 'user' THEN
    _cat := public.support_classify(NEW.content);
    _prio := CASE
      WHEN _cat IN ('complaint', 'returns') THEN 2
      WHEN _cat IN ('orders', 'delivery', 'payment') THEN 1
      ELSE 0
    END;
    UPDATE public.support_conversations c
       SET last_customer_at = NEW.created_at,
           updated_at = NEW.created_at,
           message_count = c.message_count + 1,
           last_message_preview = left(NEW.content, 160),
           category = CASE WHEN c.category = 'general' OR _cat <> 'general' THEN _cat ELSE c.category END,
           priority = GREATEST(c.priority, _prio)
     WHERE c.id = NEW.conversation_id;
  ELSE
    UPDATE public.support_conversations c
       SET updated_at = NEW.created_at,
           message_count = c.message_count + 1,
           last_message_preview = left(NEW.content, 160)
     WHERE c.id = NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_messages_sync ON public.support_messages;
CREATE TRIGGER trg_support_messages_sync
AFTER INSERT ON public.support_messages
FOR EACH ROW EXECUTE FUNCTION public.support_messages_sync_conversation();

-- 5. Backfill existing rows
UPDATE public.support_conversations c
   SET category = COALESCE(sub.cat, c.category),
       message_count = COALESCE(sub.cnt, 0),
       last_message_preview = sub.preview,
       last_customer_at = sub.last_user_at
  FROM (
    SELECT m.conversation_id,
           count(*) AS cnt,
           public.support_classify((array_agg(m.content ORDER BY m.created_at) FILTER (WHERE m.role = 'user'))[1]) AS cat,
           left((array_agg(m.content ORDER BY m.created_at DESC))[1], 160) AS preview,
           max(m.created_at) FILTER (WHERE m.role = 'user') AS last_user_at
      FROM public.support_messages m
     GROUP BY m.conversation_id
  ) sub
 WHERE sub.conversation_id = c.id;

-- 6. Paginated queue feed (staff only)
CREATE OR REPLACE FUNCTION public.support_queue(
  _status text DEFAULT NULL,
  _category text DEFAULT NULL,
  _mine boolean DEFAULT false,
  _q text DEFAULT NULL,
  _limit integer DEFAULT 50,
  _offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  user_id uuid,
  session_id text,
  title text,
  status text,
  category text,
  priority smallint,
  message_count integer,
  last_message_preview text,
  last_customer_at timestamptz,
  escalated_at timestamptz,
  assigned_to uuid,
  assigned_at timestamptz,
  first_agent_user_id uuid,
  first_agent_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RETURN QUERY
  SELECT c.id, c.user_id, c.session_id, c.title, c.status, c.category, c.priority,
         c.message_count, c.last_message_preview, c.last_customer_at, c.escalated_at,
         c.assigned_to, c.assigned_at, c.first_agent_user_id, c.first_agent_at,
         c.created_at, c.updated_at
    FROM public.support_conversations c
   WHERE (_status IS NULL OR c.status = _status)
     AND (_category IS NULL OR c.category = _category)
     AND (NOT _mine OR c.assigned_to = auth.uid())
     AND (
       _q IS NULL OR _q = '' OR
       c.title ILIKE '%' || _q || '%' OR
       c.last_message_preview ILIKE '%' || _q || '%' OR
       c.session_id ILIKE '%' || _q || '%' OR
       c.id::text ILIKE '%' || _q || '%'
     )
   ORDER BY (c.status = 'escalated') DESC,
            c.priority DESC,
            COALESCE(c.escalated_at, c.updated_at) DESC
   LIMIT LEAST(GREATEST(_limit, 1), 200)
  OFFSET GREATEST(_offset, 0);
END;
$$;

-- 7. Live counters without loading rows
CREATE OR REPLACE FUNCTION public.support_queue_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _out jsonb;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT jsonb_build_object(
    'total', count(*),
    'escalated', count(*) FILTER (WHERE status = 'escalated'),
    'open', count(*) FILTER (WHERE status = 'open'),
    'closed', count(*) FILTER (WHERE status = 'closed'),
    'unclaimed', count(*) FILTER (
      WHERE status = 'escalated'
        AND (assigned_to IS NULL OR assigned_at < now() - interval '10 minutes')
    ),
    'mine', count(*) FILTER (WHERE assigned_to = auth.uid() AND status <> 'closed'),
    'longest_wait_seconds', COALESCE(
      EXTRACT(EPOCH FROM (now() - min(escalated_at) FILTER (WHERE status = 'escalated')))::int, 0),
    'categories', COALESCE((
      SELECT jsonb_object_agg(cat, n) FROM (
        SELECT category AS cat, count(*) AS n
          FROM public.support_conversations
         WHERE status <> 'closed'
         GROUP BY category
      ) t
    ), '{}'::jsonb)
  )
  INTO _out
  FROM public.support_conversations;
  RETURN _out;
END;
$$;

-- 8. Atomic claim so two staff never grab the same chat
CREATE OR REPLACE FUNCTION public.support_claim(
  _conversation_id uuid,
  _release boolean DEFAULT false,
  _force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _prev uuid;
  _prev_at timestamptz;
  _stale boolean;
BEGIN
  IF NOT public.is_staff(_uid) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT assigned_to, assigned_at INTO _prev, _prev_at
    FROM public.support_conversations
   WHERE id = _conversation_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  _stale := _prev_at IS NULL OR _prev_at < now() - interval '10 minutes';

  IF _release THEN
    IF _prev IS NOT NULL AND _prev <> _uid AND NOT _force THEN
      RAISE EXCEPTION 'Attended by another team member';
    END IF;
    UPDATE public.support_conversations
       SET assigned_to = NULL, assigned_at = NULL
     WHERE id = _conversation_id;
    RETURN jsonb_build_object('ok', true, 'assigned_to', NULL, 'previous', _prev);
  END IF;

  IF _prev IS NOT NULL AND _prev <> _uid AND NOT _stale AND NOT _force THEN
    RAISE EXCEPTION 'Already attended by another team member';
  END IF;

  UPDATE public.support_conversations
     SET assigned_to = _uid, assigned_at = now()
   WHERE id = _conversation_id;

  RETURN jsonb_build_object('ok', true, 'assigned_to', _uid, 'previous', _prev);
END;
$$;

GRANT EXECUTE ON FUNCTION public.support_classify(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_queue(text, text, boolean, text, integer, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_queue_stats() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_claim(uuid, boolean, boolean) TO authenticated, service_role;