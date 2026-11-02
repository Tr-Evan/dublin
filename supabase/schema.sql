-- Schéma initial Supabase pour l'application de voyages multi-voyages.
-- À exécuter avec un rôle ayant les droits nécessaires sur les schémas public et auth.

begin;

create extension if not exists pgcrypto;

-- Tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  updated_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  destination text not null,
  start_date date not null,
  end_date date not null,
  primary_color text not null default '#10b981',
  theme_mode text not null default 'light',
  created_at timestamptz not null default now(),
  constraint trips_date_range_check check (end_date >= start_date)
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('admin', 'traveler', 'relative')),
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table public.journal_posts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null,
  image_urls text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  payer_id uuid not null references public.profiles (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  title text not null,
  date date not null default current_date,
  is_shared boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now(),
  constraint locations_trip_user_key unique (trip_id, user_id)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  file_url text not null,
  created_at timestamptz not null default now()
);

create index trip_members_user_id_idx on public.trip_members (user_id);
create index journal_posts_trip_id_created_at_idx on public.journal_posts (trip_id, created_at desc);
create index expenses_trip_id_date_idx on public.expenses (trip_id, date desc);
create index documents_trip_id_created_at_idx on public.documents (trip_id, created_at desc);

-- RLS helper functions. SECURITY DEFINER avoids recursive evaluation of trip_members RLS.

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

create or replace function public.is_trip_admin(p_trip_id uuid)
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

revoke all on function public.is_trip_member(uuid) from public, anon;
revoke all on function public.can_write_trip(uuid) from public, anon;
revoke all on function public.is_trip_admin(uuid) from public, anon;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_write_trip(uuid) to authenticated;
grant execute on function public.is_trip_admin(uuid) to authenticated;

-- Keep profile timestamps current when a profile is edited.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- Create a profile for every new Supabase Auth user.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', '')
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- The trip creator becomes its first admin member automatically.

create or replace function public.add_trip_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_id uuid := (select auth.uid());
begin
  if creator_id is not null then
    insert into public.trip_members (trip_id, user_id, role)
    values (new.id, creator_id, 'admin')
    on conflict (trip_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.add_trip_creator_as_admin() from public, anon, authenticated;

create trigger trips_add_creator_as_admin
after insert on public.trips
for each row execute function public.add_trip_creator_as_admin();

-- Row Level Security

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.journal_posts enable row level security;
alter table public.expenses enable row level security;
alter table public.locations enable row level security;
alter table public.documents enable row level security;

create policy "Profiles are readable by authenticated users"
on public.profiles for select to authenticated
using (true);

create policy "Users can update their own profile"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "Trip members can read their trips"
on public.trips for select to authenticated
using ((select public.is_trip_member(id)));

drop policy if exists "Authenticated users can create trips" on public.trips;
create policy "Authenticated users can create trips"
on public.trips for insert to authenticated
with check (auth.uid() is not null);

create policy "Trip members can update their trips"
on public.trips for update to authenticated
using ((select public.is_trip_member(id)))
with check ((select public.is_trip_member(id)));

create policy "Trip members can delete their trips"
on public.trips for delete to authenticated
using ((select public.is_trip_member(id)));

create policy "Trip members can read trip membership"
on public.trip_members for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Trip admins can add members"
on public.trip_members for insert to authenticated
with check ((select public.is_trip_admin(trip_id)));

create policy "Trip admins can update members"
on public.trip_members for update to authenticated
using ((select public.is_trip_admin(trip_id)))
with check ((select public.is_trip_admin(trip_id)));

create policy "Trip admins can remove members"
on public.trip_members for delete to authenticated
using ((select public.is_trip_admin(trip_id)));

-- Relative members can read trip content; only admins and travelers can change it.

create policy "Trip members can read journal posts"
on public.journal_posts for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Writers can create journal posts"
on public.journal_posts for insert to authenticated
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can update journal posts"
on public.journal_posts for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can delete journal posts"
on public.journal_posts for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read expenses"
on public.expenses for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Writers can create expenses"
on public.expenses for insert to authenticated
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can update expenses"
on public.expenses for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can delete expenses"
on public.expenses for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read locations"
on public.locations for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Writers can create locations"
on public.locations for insert to authenticated
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can update locations"
on public.locations for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can delete locations"
on public.locations for delete to authenticated
using ((select public.can_write_trip(trip_id)));

create policy "Trip members can read documents"
on public.documents for select to authenticated
using ((select public.is_trip_member(trip_id)));

create policy "Writers can create documents"
on public.documents for insert to authenticated
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can update documents"
on public.documents for update to authenticated
using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));

create policy "Writers can delete documents"
on public.documents for delete to authenticated
using ((select public.can_write_trip(trip_id)));

-- Explicit grants complement RLS; profile rows are only writable through UPDATE.

revoke all on public.profiles, public.trips, public.trip_members,
  public.journal_posts, public.expenses, public.locations, public.documents
from public, anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant select, insert, update, delete on public.trip_members to authenticated;
grant select, insert, update, delete on public.journal_posts, public.expenses,
  public.locations, public.documents to authenticated;

commit;
