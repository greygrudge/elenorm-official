-- Reviews were disappearing on product pages because the sanitized public view
-- runs as the caller (security_invoker=on), and the base table no longer has
-- an anon SELECT policy. Switch the view back to definer mode so the sanitized
-- projection runs with the view owner's privileges, keeping customer_email
-- hidden while making approved reviews readable again.

ALTER VIEW public.reviews_public SET (security_invoker = off);

-- Make the base-table restriction explicit: anon must never read raw reviews,
-- only the sanitized view.
REVOKE SELECT ON public.reviews FROM anon;

-- Re-grant view read (idempotent) in case a prior revoke touched it.
GRANT SELECT ON public.reviews_public TO anon, authenticated;