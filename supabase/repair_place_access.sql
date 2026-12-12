-- Ensure trip admins and travelers can write places and schedules while
-- relatives remain read-only. Run as the project owner in the SQL Editor.
begin;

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

create or replace function public.can_write_trip(p_trip_id uuid)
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
      and members.role in ('admin', 'traveler')
  );
$$;

revoke all on function public.can_write_trip(uuid) from public, anon;
revoke all on function public.is_trip_member(uuid) from public, anon;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_write_trip(uuid) to authenticated;

alter table public.places enable row level security;
alter table public.day_schedule enable row level security;
alter table public.places no force row level security;
alter table public.day_schedule no force row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('places', 'day_schedule')
  loop
    execute format(
      'drop policy if exists %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

create policy "Trip members can read places"
on public.places for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Trip writers can create places"
on public.places for insert to authenticated
with check (
  (select public.can_write_trip(trip_id))
  and user_id = (select auth.uid())
);

create policy "Trip writers can update places"
on public.places for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Trip writers can delete places"
on public.places for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read day schedule"
on public.day_schedule for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Trip writers can create day schedule"
on public.day_schedule for insert to authenticated
with check (
  (select public.can_write_trip(trip_id))
  and created_by = (select auth.uid())
);

create policy "Trip writers can update day schedule"
on public.day_schedule for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Trip writers can delete day schedule"
on public.day_schedule for delete to authenticated
using ((select public.can_write_trip(trip_id)));

revoke all on public.places, public.day_schedule from public, anon, authenticated;
grant select, insert, update, delete on public.places, public.day_schedule to authenticated;

commit;
notify pgrst, 'reload schema';
