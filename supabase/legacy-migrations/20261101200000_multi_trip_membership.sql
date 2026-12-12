begin;

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  destination text not null check (char_length(btrim(destination)) between 1 and 120),
  start_date date not null,
  end_date date not null,
  primary_color text not null default '#14b8a6'
    check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  theme_mode text not null default 'system'
    check (theme_mode in ('light', 'dark', 'system')),
  check (end_date >= start_date)
);

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'traveler', 'relative')),
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create index if not exists trip_members_user_id_idx
  on public.trip_members (user_id);

alter table public.family_updates
  add column if not exists trip_id uuid;
alter table public.expenses
  add column if not exists trip_id uuid;
alter table public.family_locations
  add column if not exists trip_id uuid;
alter table public.family_location_markers
  add column if not exists trip_id uuid;
alter table public.travel_documents
  add column if not exists trip_id uuid;

insert into public.trips (
  id, title, destination, start_date, end_date, primary_color, theme_mode
)
values (
  '00000000-0000-4000-8000-000000000001',
  'Voyage à Dublin',
  'Dublin, Irlande',
  date '2026-10-20',
  date '2026-10-23',
  '#14b8a6',
  'system'
)
on conflict (id) do nothing;

update public.family_updates
set trip_id = '00000000-0000-4000-8000-000000000001'
where trip_id is null;

update public.expenses
set trip_id = '00000000-0000-4000-8000-000000000001'
where trip_id is null;

update public.family_locations
set trip_id = '00000000-0000-4000-8000-000000000001'
where trip_id is null;

update public.family_location_markers
set trip_id = '00000000-0000-4000-8000-000000000001'
where trip_id is null;

update public.travel_documents
set trip_id = '00000000-0000-4000-8000-000000000001'
where trip_id is null;

insert into public.trip_members (trip_id, user_id, role)
select
  '00000000-0000-4000-8000-000000000001',
  identities.user_id,
  case
    when exists (
      select 1 from public.trip_admins admins
      where admins.user_id = identities.user_id
    ) then 'admin'
    else 'traveler'
  end
from (
  select user_id from public.trip_admins
  union
  select created_by from public.family_updates where created_by is not null
  union
  select created_by from public.expenses where created_by is not null
  union
  select created_by from public.travel_documents where created_by is not null
  union
  select user_id from public.family_location_markers
) as identities
on conflict (trip_id, user_id) do update
set role = 'admin'
where excluded.role = 'admin';

alter table public.family_updates alter column trip_id set not null;
alter table public.expenses alter column trip_id set not null;
alter table public.family_locations alter column trip_id set not null;
alter table public.family_location_markers alter column trip_id set not null;
alter table public.travel_documents alter column trip_id set not null;

alter table public.family_locations
  drop constraint if exists family_locations_id_check,
  drop constraint if exists family_locations_pkey;
alter table public.family_locations
  alter column id set default 'dublin-trip',
  add constraint family_locations_pkey primary key (trip_id);

alter table public.family_location_markers
  drop constraint if exists family_location_markers_user_id_key,
  drop constraint if exists family_location_markers_pkey;
alter table public.family_location_markers
  add constraint family_location_markers_pkey primary key (trip_id, user_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'family_updates_trip_id_fkey'
      and conrelid = 'public.family_updates'::regclass
  ) then
    alter table public.family_updates
      add constraint family_updates_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'expenses_trip_id_fkey'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'family_locations_trip_id_fkey'
      and conrelid = 'public.family_locations'::regclass
  ) then
    alter table public.family_locations
      add constraint family_locations_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'family_location_markers_trip_id_fkey'
      and conrelid = 'public.family_location_markers'::regclass
  ) then
    alter table public.family_location_markers
      add constraint family_location_markers_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'travel_documents_trip_id_fkey'
      and conrelid = 'public.travel_documents'::regclass
  ) then
    alter table public.travel_documents
      add constraint travel_documents_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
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

create or replace function public.add_trip_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, (select auth.uid()), 'admin');
  return new;
end;
$$;

drop trigger if exists trips_add_creator_as_admin on public.trips;
create trigger trips_add_creator_as_admin
after insert on public.trips
for each row execute function public.add_trip_creator_as_admin();

revoke all on function public.is_trip_member(uuid) from public, anon;
revoke all on function public.can_write_trip(uuid) from public, anon;
revoke all on function public.is_trip_owner(uuid) from public, anon;
revoke all on function public.add_trip_creator_as_admin() from public, anon, authenticated;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_write_trip(uuid) to authenticated;
grant execute on function public.is_trip_owner(uuid) to authenticated;

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.family_updates enable row level security;
alter table public.expenses enable row level security;
alter table public.family_locations enable row level security;
alter table public.family_location_markers enable row level security;
alter table public.travel_documents enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any (array[
        'trips',
        'trip_members',
        'family_updates',
        'expenses',
        'family_locations',
        'family_location_markers',
        'travel_documents'
      ])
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
using ((select public.is_trip_member(id)));

create policy "Authenticated users can create trips"
on public.trips for insert to authenticated
with check ((select auth.uid()) is not null);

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

create policy "Trip members can read journal posts"
on public.family_updates for select to authenticated
using ((select public.is_trip_member(trip_id)));
create policy "Trip travelers can publish journal posts"
on public.family_updates for insert to authenticated
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can update journal posts"
on public.family_updates for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can delete journal posts"
on public.family_updates for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read expenses"
on public.expenses for select to authenticated
using ((select public.is_trip_member(trip_id)));
create policy "Trip travelers can create expenses"
on public.expenses for insert to authenticated
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can update expenses"
on public.expenses for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can delete expenses"
on public.expenses for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read locations"
on public.family_locations for select to authenticated
using ((select public.is_trip_member(trip_id)));
create policy "Trip travelers can create locations"
on public.family_locations for insert to authenticated
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can update locations"
on public.family_locations for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can delete locations"
on public.family_locations for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read location markers"
on public.family_location_markers for select to authenticated
using ((select public.is_trip_member(trip_id)));
create policy "Trip travelers can create location markers"
on public.family_location_markers for insert to authenticated
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can update location markers"
on public.family_location_markers for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can delete location markers"
on public.family_location_markers for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read documents"
on public.travel_documents for select to authenticated
using ((select public.is_trip_member(trip_id)));
create policy "Trip travelers can add documents"
on public.travel_documents for insert to authenticated
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can update documents"
on public.travel_documents for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
create policy "Trip travelers can delete documents"
on public.travel_documents for delete to authenticated
using ((select public.can_write_trip(trip_id)));

revoke all on public.trips, public.trip_members, public.family_updates,
  public.expenses, public.family_locations, public.family_location_markers,
  public.travel_documents
from public, anon, authenticated;

revoke select (user_id, display_name, latitude, longitude, updated_at)
  on public.family_location_markers from anon;

grant select, insert, update, delete on public.trips to authenticated;
grant select, insert, update, delete on public.trip_members to authenticated;
grant select, insert, update, delete on public.family_updates to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.family_locations to authenticated;
grant select, insert, update, delete on public.family_location_markers to authenticated;
grant select, insert, update, delete on public.travel_documents to authenticated;

commit;
