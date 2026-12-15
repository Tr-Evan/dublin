-- Repair trip creation and RETURNING visibility on an existing Supabase project.
-- Run as the project owner in the Supabase SQL Editor.
-- ⚠ Rouvre les écritures directes sur trip_members : relancer ensuite
--   supabase/security_hardening.sql (toutes les écritures passent par les fonctions sécurisées).
begin;

alter table public.trips
  add column if not exists created_by uuid;
alter table public.trips alter column created_by set default auth.uid();

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'trips_created_by_fkey'
      and conrelid = 'public.trips'::regclass
  ) then
    alter table public.trips
      add constraint trips_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete set null
      not valid;
  end if;
end;
$$;

create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members as members
    where members.trip_id = p_trip_id
      and members.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_trip_owner(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members as members
    where members.trip_id = p_trip_id
      and members.user_id = (select auth.uid())
      and members.role = 'admin'
  );
$$;

create or replace function public.set_trip_creator()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  creator_id uuid := (select auth.uid());
begin
  if creator_id is null then
    raise exception 'An authenticated user must create a trip';
  end if;
  if new.created_by is not null and new.created_by <> creator_id then
    raise exception 'A trip can only be created for the authenticated user';
  end if;
  new.created_by := creator_id;
  return new;
end;
$$;

create or replace function public.add_trip_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is null then
    raise exception 'An authenticated user must create a trip';
  end if;
  insert into public.profiles (id)
  values (new.created_by)
  on conflict (id) do nothing;
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.created_by, 'admin')
  on conflict (trip_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trips_set_creator on public.trips;
create trigger trips_set_creator
before insert on public.trips
for each row execute function public.set_trip_creator();

drop trigger if exists trips_add_creator_as_admin on public.trips;
create trigger trips_add_creator_as_admin
after insert on public.trips
for each row execute function public.add_trip_creator_as_admin();

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trips no force row level security;
alter table public.trip_members no force row level security;

-- Remove every legacy permissive/restrictive policy on these two tables before
-- installing the complete policy matrix below.
do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('trips', 'trip_members')
  loop
    execute format(
      'drop policy if exists %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

create policy "Trip members can read their trips"
on public.trips for select to authenticated
using (created_by = (select auth.uid()) or (select public.is_trip_member(id)));

create policy "Authenticated users can create trips"
on public.trips for insert to authenticated
with check (
  (select auth.uid()) is not null
  and created_by = (select auth.uid())
);

create policy "Trip admins can update their trips"
on public.trips for update to authenticated
using ((select public.is_trip_owner(id)))
with check ((select public.is_trip_owner(id)));

create policy "Trip admins can delete their trips"
on public.trips for delete to authenticated
using ((select public.is_trip_owner(id)));

create policy "Trip members can read trip memberships"
on public.trip_members for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Trip admins can add trip members"
on public.trip_members for insert to authenticated
with check ((select public.is_trip_owner(trip_id)));

create policy "Trip admins can update trip members"
on public.trip_members for update to authenticated
using ((select public.is_trip_owner(trip_id)))
with check ((select public.is_trip_owner(trip_id)));

create policy "Trip admins can remove trip members"
on public.trip_members for delete to authenticated
using ((select public.is_trip_owner(trip_id)));

revoke all on public.trips, public.trip_members from public, anon, authenticated;
grant select, insert, delete on public.trips to authenticated;
revoke update (created_by) on public.trips from authenticated;
grant update (title, destination, start_date, end_date, primary_color, theme_mode)
  on public.trips to authenticated;
grant select, insert, update, delete on public.trip_members to authenticated;

revoke all on function public.is_trip_member(uuid) from public, anon;
revoke all on function public.is_trip_owner(uuid) from public, anon;
revoke all on function public.set_trip_creator() from public, anon, authenticated;
revoke all on function public.add_trip_creator_as_admin() from public, anon, authenticated;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.is_trip_owner(uuid) to authenticated;

commit;
