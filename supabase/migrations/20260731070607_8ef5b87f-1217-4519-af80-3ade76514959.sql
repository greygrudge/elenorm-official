ALTER TABLE public.support_conversations
  ADD COLUMN IF NOT EXISTS assigned_to uuid,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS first_agent_user_id uuid,
  ADD COLUMN IF NOT EXISTS first_agent_at timestamptz;

CREATE INDEX IF NOT EXISTS support_conversations_assigned_to_idx ON public.support_conversations (assigned_to);
CREATE INDEX IF NOT EXISTS support_conversations_first_agent_idx ON public.support_conversations (first_agent_user_id);

DROP POLICY IF EXISTS "Staff update support conversations" ON public.support_conversations;
CREATE POLICY "Staff update support conversations"
  ON public.support_conversations FOR UPDATE TO authenticated
  USING (public.is_staff(auth.uid()))
  WITH CHECK (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.support_agent_leaderboard(_since timestamptz DEFAULT now() - interval '30 days')
RETURNS TABLE(
  staff_user_id uuid,
  email text,
  handoffs_attended bigint,
  conversations_replied bigint,
  replies bigint,
  last_reply_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH agent_msgs AS (
    SELECT (m.meta->>'staff_user_id')::uuid AS staff_user_id,
           m.conversation_id,
           m.created_at
    FROM public.support_messages m
    WHERE m.meta->>'agent' = 'true'
      AND m.meta->>'staff_user_id' IS NOT NULL
      AND m.created_at >= _since
  )
  SELECT a.staff_user_id,
         u.email::text,
         COUNT(DISTINCT c.id) FILTER (WHERE c.first_agent_user_id = a.staff_user_id) AS handoffs_attended,
         COUNT(DISTINCT a.conversation_id) AS conversations_replied,
         COUNT(*) AS replies,
         MAX(a.created_at) AS last_reply_at
  FROM agent_msgs a
  LEFT JOIN public.support_conversations c ON c.id = a.conversation_id
  LEFT JOIN auth.users u ON u.id = a.staff_user_id
  WHERE public.is_staff(auth.uid())
  GROUP BY a.staff_user_id, u.email
  ORDER BY handoffs_attended DESC, replies DESC
$$;

REVOKE ALL ON FUNCTION public.support_agent_leaderboard(timestamptz) FROM public;
GRANT EXECUTE ON FUNCTION public.support_agent_leaderboard(timestamptz) TO authenticated;