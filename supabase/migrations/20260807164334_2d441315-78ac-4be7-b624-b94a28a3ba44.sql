insert into public.feature_flags (key, label, description, category, enabled, rollout_percentage, audience, owner, tags, config)
values (
  'admin_mobile_experience_v2',
  'Mobile Admin Experience v2',
  'Opt-in mobile-first admin interface for Orders and Products (card lists, filter drawer, bottom navigation, floating action button). Desktop admin is untouched. Disabled by default; instant rollback by toggling off.',
  'admin',
  false,
  100,
  'all',
  'platform',
  array['admin','mobile','ui'],
  '{"surface":"admin"}'::jsonb
)
on conflict (key) do nothing;