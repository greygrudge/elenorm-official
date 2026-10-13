create table if not exists public.back_in_stock_subscriptions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  email text not null,
  user_id uuid references auth.users(id) on delete set null,
  source text not null default 'pdp',
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  cancelled_at timestamptz,
  notify_attempts integer not null default 0,
  last_error text
);

create index if not exists bis_pending_idx on public.back_in_stock_subscriptions (product_id, variant_id) where notified_at is null and cancelled_at is null;
create index if not exists bis_email_idx on public.back_in_stock_subscriptions (lower(email));
create index if not exists bis_user_idx on public.back_in_stock_subscriptions (user_id);
create unique index if not exists bis_unique_pending_idx on public.back_in_stock_subscriptions
  (product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(email))
  where notified_at is null and cancelled_at is null;

grant select, insert, update, delete on public.back_in_stock_subscriptions to authenticated;
grant all on public.back_in_stock_subscriptions to service_role;

alter table public.back_in_stock_subscriptions enable row level security;

create policy "bis_staff_all" on public.back_in_stock_subscriptions
  for all to authenticated
  using (public.is_staff(auth.uid()))
  with check (public.is_staff(auth.uid()));

create policy "bis_owner_select" on public.back_in_stock_subscriptions
  for select to authenticated
  using (user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

create policy "bis_owner_cancel" on public.back_in_stock_subscriptions
  for update to authenticated
  using (user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (user_id = auth.uid() or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));