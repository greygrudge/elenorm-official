UPDATE public.feature_flags
SET archived = true,
    coming_soon = false,
    kill_reason = COALESCE(kill_reason, 'Archived: no corresponding subsystem in the product (orphaned switch)'),
    updated_at = now()
WHERE key IN ('collections_nav','homepage_collections','translation','translations')
  AND archived = false;