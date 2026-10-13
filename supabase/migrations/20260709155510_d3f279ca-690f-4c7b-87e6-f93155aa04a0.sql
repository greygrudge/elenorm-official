DROP POLICY IF EXISTS "Users can create their own staff access request" ON public.staff_access_requests;
CREATE POLICY "Users can create their own staff access request"
ON public.staff_access_requests
FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND status = 'pending'
  AND reviewed_by IS NULL
  AND admin_note IS NULL
  AND reviewed_at IS NULL
);