create or replace function public.bootstrap_owner()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _first uuid;
  _existing int;
begin
  if _uid is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  select count(*) into _existing
    from public.user_roles
   where role in ('owner'::public.app_role, 'admin'::public.app_role);

  if _existing > 0 then
    return jsonb_build_object('ok', false, 'reason', 'already_claimed');
  end if;

  select id into _first from auth.users order by created_at asc limit 1;

  if _first is null or _first <> _uid then
    return jsonb_build_object('ok', false, 'reason', 'not_first_account');
  end if;

  insert into public.user_roles (user_id, role)
  values (_uid, 'owner'::public.app_role)
  on conflict (user_id, role) do nothing;

  insert into public.admin_activity_log (user_id, action, entity, entity_id, meta)
  values (
    _uid,
    'ownership.bootstrap',
    'user_roles',
    _uid::text,
    jsonb_build_object('role', 'owner', 'source', 'first_account')
  );

  return jsonb_build_object('ok', true, 'user_id', _uid);
end;
$$;

revoke all on function public.bootstrap_owner() from public;
grant execute on function public.bootstrap_owner() to authenticated;