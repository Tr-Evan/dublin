-- Canonical Supabase schema for the multi-trip application.
-- Re-runnable for the canonical schema. Back up or migrate any useful legacy
-- data before applying: the cleanup below permanently drops obsolete tables.
-- A legacy row without trip_id cannot be assigned safely; backfill it explicitly
-- before applying this contract to a database that contains legacy trip data.

begin;

do $$
declare
  legacy_table text;
  legacy_policy record;
begin
  foreach legacy_table in array array[
    'family_locations',
    'family_location_markers',
    'family_updates',
    'travel_documents',
    'trip_admins'
  ]
  loop
    if to_regclass(format('public.%I', legacy_table)) is not null then
      for legacy_policy in
        select policyname
        from pg_policies
        where schemaname = 'public' and tablename = legacy_table
      loop
        execute format('drop policy if exists %I on public.%I', legacy_policy.policyname, legacy_table);
      end loop;

      execute format('revoke all on table public.%I from anon', legacy_table);
      execute format('drop table if exists public.%I', legacy_table);
    end if;
  end loop;
end;
$$;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  updated_at timestamptz not null default now()
);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  destination text not null,
  start_date date not null,
  end_date date not null,
  primary_color text not null default '#6366f1',
  theme_mode text not null default 'light',
  -- Contexte du voyage (hébergement, voyageurs, mobilité) : alimente le futur moteur de recommandation.
  destination_lat double precision,
  destination_lng double precision,
  has_accommodation boolean not null default false,
  accommodation_name text,
  accommodation_address text,
  accommodation_lat double precision,
  accommodation_lng double precision,
  travelers_count integer not null default 1,
  mobility_preferences text[] not null default '{}',
  trip_preferences jsonb not null default '{}'::jsonb,
  -- Visuels d'ambiance et horodatage de la génération automatique (Edge Function generate-trip-plan).
  hero_image_url text,
  banner_image_url text,
  hero_image_attribution text,
  auto_plan_generated_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint trips_date_range_check check (end_date >= start_date),
  constraint trips_primary_color_check check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  constraint trips_theme_mode_check check (theme_mode in ('light', 'dark'))
);

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('admin', 'traveler', 'relative')),
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table if not exists public.journal_posts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  travel_date date not null,
  travel_time time not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '',
  image_paths text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  payer_id uuid not null references public.profiles (id) on delete restrict,
  reimbursed_to uuid references public.profiles (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  amount numeric(12, 2) not null check (amount > 0),
  expense_date date not null default current_date,
  is_shared boolean not null default false,
  is_reimbursement boolean not null default false,
  created_at timestamptz not null default now(),
  constraint expenses_reimbursement_check check (
    (is_reimbursement and reimbursed_to is not null and reimbursed_to <> payer_id and not is_shared)
    or (not is_reimbursement and reimbursed_to is null)
  )
);

create table if not exists public.locations (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null default 'Voyageur' check (char_length(btrim(display_name)) between 1 and 80),
  latitude numeric(8, 5) not null check (latitude between -90 and 90),
  longitude numeric(8, 5) not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  file_path text not null,
  slot_key text,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  file_size bigint not null check (file_size > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.places (
  trip_id uuid not null references public.trips (id) on delete cascade,
  id text not null,
  user_id uuid not null references public.profiles (id) on delete restrict,
  kind text not null check (kind in ('visite', 'food', 'pub')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text not null default '',
  description text not null default '',
  address text not null default '',
  opening_hours text not null default '',
  price text not null default '',
  official_website text,
  booking_link text,
  price_range text,
  transport_details jsonb,
  travel_time text not null default '',
  map_query text not null default '',
  image_path text,
  image_paths text[] not null default '{}',
  details jsonb not null default '[]'::jsonb,
  note text not null default '',
  accent text not null default 'mint',
  -- Lieux suggérés automatiquement (OpenStreetMap / Wikimedia) : position, trajet depuis l'hébergement, photo publique.
  image_url text,
  image_attribution text,
  latitude double precision,
  longitude double precision,
  distance_meters integer,
  travel_duration_minutes integer,
  travel_mode text,
  google_maps_url text,
  is_auto_generated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trip_id, id)
);

create table if not exists public.day_schedule (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  place_id text not null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  visit_date date not null,
  sort_order integer not null default 0,
  visited boolean not null default false,
  created_at timestamptz not null default now(),
  constraint day_schedule_trip_place_key unique (trip_id, place_id),
  constraint day_schedule_trip_place_fkey foreign key (trip_id, place_id)
    references public.places (trip_id, id) on delete cascade
);

create table if not exists public.departure_checklist (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null default '',
  is_done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.trip_invitations (
  id uuid not null default gen_random_uuid(),
  token_hash bytea primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  role text not null check (role in ('traveler', 'relative')),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint trip_invitations_expiration_check check (expires_at > created_at),
  constraint trip_invitations_token_hash_check check (octet_length(token_hash) = 32)
);

-- Proches invités sans compte (session anonyme Supabase) : demande validée par l'organisateur.
create table if not exists public.trip_access_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  invitation_id uuid,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'relative' check (role = 'relative'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'revoked')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles (id) on delete set null,
  constraint trip_access_requests_trip_user_key unique (trip_id, user_id)
);

-- Retraits décidés par l'organisateur : un lien d'invitation antérieur au retrait ne permet pas de
-- revenir. Lu et écrit uniquement par les fonctions sécurisées (aucun accès client).
create table if not exists public.trip_member_removals (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  removed_at timestamptz not null default now(),
  removed_by uuid references public.profiles (id) on delete set null,
  primary key (trip_id, user_id)
);

-- Étapes d'un voyage (road trip multi-logements) : destination, dates et hébergement par étape.
-- `position` = ordre chronologique ; la première étape (position 0) est l'étape principale, dont
-- l'hébergement reste recopié dans `trips.accommodation_*`. Plus d'une ligne = voyage multi-étapes.
create table if not exists public.trip_stages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  position integer not null default 0,
  title text,
  destination text not null,
  destination_lat double precision,
  destination_lng double precision,
  start_date date,
  end_date date,
  accommodation_name text,
  accommodation_address text,
  accommodation_lat double precision,
  accommodation_lng double precision,
  -- Verrou court de la génération automatique de l'étape (Edge Function generate-trip-plan).
  auto_plan_generated_at timestamptz,
  created_at timestamptz not null default now()
);

-- Add any missing canonical columns when resuming an interrupted installation.
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists updated_at timestamptz not null default now(),
  -- Page « Mon compte » : photo de profil (bucket privé `avatars`) et préférences d'affichage.
  add column if not exists avatar_path text,
  add column if not exists preferences jsonb not null default '{}'::jsonb;

alter table public.trips
  add column if not exists title text,
  add column if not exists destination text,
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists primary_color text not null default '#6366f1',
  add column if not exists theme_mode text not null default 'light',
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists destination_lat double precision,
  add column if not exists destination_lng double precision,
  add column if not exists has_accommodation boolean not null default false,
  add column if not exists accommodation_name text,
  add column if not exists accommodation_address text,
  add column if not exists accommodation_lat double precision,
  add column if not exists accommodation_lng double precision,
  add column if not exists travelers_count integer not null default 1,
  add column if not exists mobility_preferences text[] not null default '{}',
  add column if not exists trip_preferences jsonb not null default '{}'::jsonb,
  add column if not exists hero_image_url text,
  add column if not exists banner_image_url text,
  add column if not exists hero_image_attribution text,
  add column if not exists auto_plan_generated_at timestamptz;
alter table public.trips alter column primary_color set default '#6366f1';
alter table public.trips alter column theme_mode set default 'light';
alter table public.trips alter column created_by set default auth.uid();

alter table public.trip_members
  add column if not exists trip_id uuid,
  add column if not exists user_id uuid,
  add column if not exists role text,
  add column if not exists created_at timestamptz not null default now();

alter table public.journal_posts
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists trip_id uuid,
  add column if not exists user_id uuid,
  add column if not exists travel_date date,
  add column if not exists travel_time time,
  add column if not exists title text,
  add column if not exists description text not null default '',
  add column if not exists image_paths text[] not null default '{}',
  add column if not exists created_at timestamptz not null default now();

alter table public.expenses
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists trip_id uuid,
  add column if not exists payer_id uuid,
  add column if not exists reimbursed_to uuid,
  add column if not exists title text,
  add column if not exists amount numeric(12, 2),
  add column if not exists expense_date date not null default current_date,
  add column if not exists is_shared boolean not null default false,
  add column if not exists is_reimbursement boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

alter table public.locations
  add column if not exists trip_id uuid,
  add column if not exists user_id uuid,
  add column if not exists display_name text not null default 'Voyageur',
  add column if not exists latitude numeric(8, 5),
  add column if not exists longitude numeric(8, 5),
  add column if not exists updated_at timestamptz not null default now();

alter table public.documents
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists trip_id uuid,
  add column if not exists user_id uuid,
  add column if not exists title text,
  add column if not exists file_path text,
  add column if not exists slot_key text,
  add column if not exists mime_type text,
  add column if not exists file_size bigint,
  add column if not exists created_at timestamptz not null default now();

alter table public.places
  add column if not exists trip_id uuid,
  add column if not exists id text,
  add column if not exists user_id uuid,
  add column if not exists kind text,
  add column if not exists name text,
  add column if not exists category text not null default '',
  add column if not exists description text not null default '',
  add column if not exists address text not null default '',
  add column if not exists opening_hours text not null default '',
  add column if not exists price text not null default '',
  add column if not exists official_website text,
  add column if not exists booking_link text,
  add column if not exists price_range text,
  add column if not exists transport_details jsonb,
  add column if not exists travel_time text not null default '',
  add column if not exists map_query text not null default '',
  add column if not exists image_path text,
  add column if not exists image_paths text[] not null default '{}',
  add column if not exists details jsonb not null default '[]'::jsonb,
  add column if not exists note text not null default '',
  add column if not exists accent text not null default 'mint',
  add column if not exists image_url text,
  add column if not exists image_attribution text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists distance_meters integer,
  add column if not exists travel_duration_minutes integer,
  add column if not exists travel_mode text,
  add column if not exists google_maps_url text,
  add column if not exists is_auto_generated boolean not null default false,
  -- Étape du voyage à laquelle l'adresse est rattachée (null = adresse commune au voyage).
  add column if not exists stage_id uuid,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.trip_stages
  add column if not exists title text,
  add column if not exists destination_lat double precision,
  add column if not exists destination_lng double precision,
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists accommodation_name text,
  add column if not exists accommodation_address text,
  add column if not exists accommodation_lat double precision,
  add column if not exists accommodation_lng double precision,
  add column if not exists auto_plan_generated_at timestamptz;

-- Alias en lecture seule (colonnes générées) : `price` et `official_website` restent la source de vérité.
alter table public.places
  add column if not exists price_label text generated always as (nullif(btrim(price), '')) stored,
  add column if not exists official_url text generated always as (nullif(btrim(official_website), '')) stored;

alter table public.day_schedule
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists trip_id uuid,
  add column if not exists place_id text,
  add column if not exists created_by uuid,
  add column if not exists visit_date date,
  add column if not exists sort_order integer not null default 0,
  add column if not exists visited boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

alter table public.departure_checklist
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists trip_id uuid,
  add column if not exists created_by uuid,
  add column if not exists title text,
  add column if not exists description text not null default '',
  add column if not exists is_done boolean not null default false,
  add column if not exists sort_order integer not null default 0,
  add column if not exists created_at timestamptz not null default now();

alter table public.trip_invitations
  add column if not exists id uuid,
  add column if not exists token_hash bytea,
  add column if not exists trip_id uuid,
  add column if not exists role text,
  add column if not exists created_by uuid,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists expires_at timestamptz,
  add column if not exists revoked_at timestamptz;

update public.trip_invitations set id = gen_random_uuid() where id is null;
alter table public.trip_invitations alter column id set default gen_random_uuid();
alter table public.trip_invitations alter column id set not null;

update public.trips set theme_mode = 'light' where theme_mode is null or theme_mode not in ('light', 'dark');

insert into public.profiles (id, display_name)
select u.id, coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), nullif(u.raw_user_meta_data ->> 'full_name', ''))
from auth.users as u
on conflict (id) do nothing;
alter table public.trips drop constraint if exists trips_theme_mode_check;
alter table public.trips add constraint trips_theme_mode_check check (theme_mode in ('light', 'dark'));

-- Retire the pre-SaaS columns only when their tables are empty. Existing legacy
-- rows need an explicit data migration; silently guessing their trip is unsafe.
do $$
declare
  has_rows boolean;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'journal_posts' and column_name = 'content'
  ) then
    execute 'select exists (select 1 from public.journal_posts)' into has_rows;
    if has_rows then
      raise exception 'Legacy journal_posts rows use content/image_urls; migrate them to the canonical journal format before applying this schema.';
    end if;
    alter table public.journal_posts drop column content;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'journal_posts' and column_name = 'image_urls'
  ) then
    execute 'select exists (select 1 from public.journal_posts)' into has_rows;
    if has_rows then
      raise exception 'Legacy journal_posts rows use content/image_urls; migrate them to the canonical journal format before applying this schema.';
    end if;
    alter table public.journal_posts drop column image_urls;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'expenses' and column_name = 'date'
  ) then
    update public.expenses set expense_date = date;
    alter table public.expenses drop column date;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'documents' and column_name = 'file_url'
  ) then
    execute 'select exists (select 1 from public.documents)' into has_rows;
    if has_rows then
      raise exception 'Legacy documents rows use file_url; migrate their private objects and paths before applying this schema.';
    end if;
    alter table public.documents drop column file_url;
  end if;
end;
$$;

-- Refuse to guess how unscoped legacy rows should be assigned to trips.
do $$
declare
  table_name text;
  missing_trip boolean;
begin
  foreach table_name in array array[
    'trip_members', 'journal_posts', 'expenses', 'locations', 'documents',
    'places', 'day_schedule', 'departure_checklist', 'trip_invitations'
  ]
  loop
    execute format('select exists (select 1 from public.%I where trip_id is null)', table_name)
      into missing_trip;
    if missing_trip then
      raise exception 'Table public.% has rows without trip_id; assign those rows to a trip before applying this schema.', table_name;
    end if;
  end loop;

  if exists (select 1 from public.journal_posts where user_id is null or travel_date is null or travel_time is null or title is null)
     or exists (select 1 from public.expenses where payer_id is null or title is null or amount is null)
     or exists (select 1 from public.locations where user_id is null or latitude is null or longitude is null)
     or exists (select 1 from public.documents where id is null or user_id is null or title is null or file_path is null or mime_type is null or file_size is null)
     or exists (select 1 from public.places where id is null or user_id is null or kind is null or name is null)
     or exists (select 1 from public.day_schedule where id is null or place_id is null or created_by is null or visit_date is null)
     or exists (select 1 from public.departure_checklist where id is null or created_by is null or title is null)
     or exists (select 1 from public.trip_invitations where token_hash is null or role is null or created_by is null or expires_at is null)
  then
    raise exception 'A partially populated table has null values in required canonical columns; migrate those rows explicitly before applying this schema.';
  end if;
end;
$$;

alter table public.trips alter column title set not null;
alter table public.trips alter column destination set not null;
alter table public.trips alter column start_date set not null;
alter table public.trips alter column end_date set not null;
alter table public.trips alter column primary_color set not null;
alter table public.trips alter column theme_mode set not null;
alter table public.trip_members alter column trip_id set not null;
alter table public.trip_members alter column user_id set not null;
alter table public.trip_members alter column role set not null;
alter table public.journal_posts alter column trip_id set not null;
alter table public.journal_posts alter column user_id set not null;
alter table public.journal_posts alter column travel_date set not null;
alter table public.journal_posts alter column travel_time set not null;
alter table public.journal_posts alter column title set not null;
alter table public.expenses alter column trip_id set not null;
alter table public.expenses alter column payer_id set not null;
alter table public.expenses alter column title set not null;
alter table public.expenses alter column amount set not null;
alter table public.locations alter column trip_id set not null;
alter table public.locations alter column user_id set not null;
alter table public.locations alter column latitude set not null;
alter table public.locations alter column longitude set not null;
alter table public.documents alter column id set not null;
alter table public.documents alter column trip_id set not null;
alter table public.documents alter column user_id set not null;
alter table public.documents alter column title set not null;
alter table public.documents alter column file_path set not null;
alter table public.documents alter column mime_type set not null;
alter table public.documents alter column file_size set not null;
alter table public.places alter column trip_id set not null;
alter table public.places alter column id set not null;
alter table public.places alter column user_id set not null;
alter table public.places alter column kind set not null;
alter table public.places alter column name set not null;
alter table public.day_schedule alter column id set not null;
alter table public.day_schedule alter column trip_id set not null;
alter table public.day_schedule alter column place_id set not null;
alter table public.day_schedule alter column created_by set not null;
alter table public.day_schedule alter column visit_date set not null;
alter table public.departure_checklist alter column id set not null;
alter table public.departure_checklist alter column trip_id set not null;
alter table public.departure_checklist alter column created_by set not null;
alter table public.departure_checklist alter column title set not null;
alter table public.trip_invitations alter column token_hash set not null;
alter table public.trip_invitations alter column trip_id set not null;
alter table public.trip_invitations alter column role set not null;
alter table public.trip_invitations alter column created_by set not null;
alter table public.trip_invitations alter column expires_at set not null;

-- Canonical keys and foreign keys, added conditionally for partial installs.
do $$
begin
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.trip_members'::regclass) then
    alter table public.trip_members add constraint trip_members_pkey primary key (trip_id, user_id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.journal_posts'::regclass) then
    alter table public.journal_posts add constraint journal_posts_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.departure_checklist'::regclass) then
    alter table public.departure_checklist add constraint departure_checklist_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.trip_invitations'::regclass) then
    alter table public.trip_invitations add constraint trip_invitations_pkey primary key (token_hash);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_members_role_check' and conrelid = 'public.trip_members'::regclass) then
    alter table public.trip_members add constraint trip_members_role_check check (role in ('admin', 'traveler', 'relative'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_date_range_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_date_range_check check (end_date >= start_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_primary_color_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_primary_color_check check (primary_color ~ '^#[0-9A-Fa-f]{6}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_destination_coordinates_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_destination_coordinates_check check (
      (destination_lat is null and destination_lng is null)
      or (destination_lat between -90 and 90 and destination_lng between -180 and 180)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_accommodation_coordinates_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_accommodation_coordinates_check check (
      (accommodation_lat is null and accommodation_lng is null)
      or (accommodation_lat between -90 and 90 and accommodation_lng between -180 and 180)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_accommodation_text_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_accommodation_text_check check (
      coalesce(char_length(accommodation_name), 0) <= 200
      and coalesce(char_length(accommodation_address), 0) <= 400
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_travelers_count_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_travelers_count_check check (travelers_count between 1 and 50);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_mobility_preferences_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_mobility_preferences_check check (
      mobility_preferences <@ array['walk', 'public_transport', 'train', 'car', 'bike']::text[]
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_trip_preferences_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_trip_preferences_check check (jsonb_typeof(trip_preferences) = 'object');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_visual_urls_check' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_visual_urls_check check (
      (hero_image_url is null or (hero_image_url ~ '^https://' and char_length(hero_image_url) <= 2000))
      and (banner_image_url is null or (banner_image_url ~ '^https://' and char_length(banner_image_url) <= 2000))
      and coalesce(char_length(hero_image_attribution), 0) <= 300
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_coordinates_check' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_coordinates_check check (
      (latitude is null and longitude is null)
      or (latitude between -90 and 90 and longitude between -180 and 180)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_travel_check' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_travel_check check (
      (travel_mode is null or travel_mode in ('walking', 'transit', 'driving', 'cycling'))
      and (distance_meters is null or distance_meters >= 0)
      and (travel_duration_minutes is null or travel_duration_minutes >= 0)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_external_urls_check' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_external_urls_check check (
      (image_url is null or (image_url ~ '^https://' and char_length(image_url) <= 2000))
      and (google_maps_url is null or (google_maps_url ~ '^https://www\.google\.com/maps/' and char_length(google_maps_url) <= 2000))
      and coalesce(char_length(image_attribution), 0) <= 300
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_account_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_account_check check (
      (display_name is null or char_length(btrim(display_name)) between 1 and 80)
      and (avatar_path is null or (avatar_path like id::text || '/%' and char_length(avatar_path) <= 300))
      and jsonb_typeof(preferences) = 'object'
    ) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trips_created_by_fkey' and conrelid = 'public.trips'::regclass) then
    alter table public.trips add constraint trips_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_id_fkey' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_id_fkey
      foreign key (id) references auth.users (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_members_trip_id_fkey' and conrelid = 'public.trip_members'::regclass) then
    alter table public.trip_members add constraint trip_members_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'journal_posts_trip_id_fkey' and conrelid = 'public.journal_posts'::regclass) then
    alter table public.journal_posts add constraint journal_posts_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_trip_id_fkey' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'locations_trip_id_fkey' and conrelid = 'public.locations'::regclass) then
    alter table public.locations add constraint locations_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_trip_id_fkey' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_trip_id_fkey' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'day_schedule_trip_id_fkey' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'departure_checklist_trip_id_fkey' and conrelid = 'public.departure_checklist'::regclass) then
    alter table public.departure_checklist add constraint departure_checklist_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_members_user_id_fkey' and conrelid = 'public.trip_members'::regclass) then
    alter table public.trip_members add constraint trip_members_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_payer_id_fkey' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_payer_id_fkey
      foreign key (payer_id) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_reimbursed_to_fkey' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_reimbursed_to_fkey
      foreign key (reimbursed_to) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'locations_user_id_fkey' and conrelid = 'public.locations'::regclass) then
    alter table public.locations add constraint locations_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_user_id_fkey' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_user_id_fkey' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_user_id_fkey
      foreign key (user_id) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'day_schedule_created_by_fkey' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'departure_checklist_created_by_fkey' and conrelid = 'public.departure_checklist'::regclass) then
    alter table public.departure_checklist add constraint departure_checklist_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_invitations_trip_id_fkey' and conrelid = 'public.trip_invitations'::regclass) then
    alter table public.trip_invitations add constraint trip_invitations_trip_id_fkey
      foreign key (trip_id) references public.trips (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_invitations_created_by_fkey' and conrelid = 'public.trip_invitations'::regclass) then
    alter table public.trip_invitations add constraint trip_invitations_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.locations'::regclass) then
    alter table public.locations add constraint locations_pkey primary key (trip_id, user_id);
  end if;
  if not exists (select 1 from pg_constraint where contype = 'p' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_pkey primary key (trip_id, id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.locations'::regclass and contype in ('p', 'u')
      and position('(trip_id, user_id)' in pg_get_constraintdef(oid)) > 0
  ) then
    alter table public.locations add constraint locations_trip_user_key unique (trip_id, user_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.places'::regclass and contype in ('p', 'u')
      and position('(trip_id, id)' in pg_get_constraintdef(oid)) > 0
  ) then
    alter table public.places add constraint places_trip_id_id_key unique (trip_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'day_schedule_trip_place_key' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_trip_place_key unique (trip_id, place_id);
  end if;
  if exists (select 1 from pg_constraint where conname = 'documents_trip_slot_key' and conrelid = 'public.documents'::regclass) then
    alter table public.documents drop constraint documents_trip_slot_key;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_trip_user_slot_key' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_trip_user_slot_key unique (trip_id, user_id, slot_key);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'journal_posts_trip_user_fkey' and conrelid = 'public.journal_posts'::regclass) then
    alter table public.journal_posts add constraint journal_posts_trip_user_fkey
      foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_trip_payer_fkey' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_trip_payer_fkey
      foreign key (trip_id, payer_id) references public.trip_members (trip_id, user_id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_trip_recipient_fkey' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_trip_recipient_fkey
      foreign key (trip_id, reimbursed_to) references public.trip_members (trip_id, user_id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'locations_trip_user_fkey' and conrelid = 'public.locations'::regclass) then
    alter table public.locations add constraint locations_trip_user_fkey
      foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'documents_trip_user_fkey' and conrelid = 'public.documents'::regclass) then
    alter table public.documents add constraint documents_trip_user_fkey
      foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'places_trip_user_fkey' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_trip_user_fkey
      foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'day_schedule_trip_creator_fkey' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_trip_creator_fkey
      foreign key (trip_id, created_by) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'day_schedule_trip_place_fkey' and conrelid = 'public.day_schedule'::regclass) then
    alter table public.day_schedule add constraint day_schedule_trip_place_fkey
      foreign key (trip_id, place_id) references public.places (trip_id, id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'departure_checklist_trip_creator_fkey' and conrelid = 'public.departure_checklist'::regclass) then
    alter table public.departure_checklist add constraint departure_checklist_trip_creator_fkey
      foreign key (trip_id, created_by) references public.trip_members (trip_id, user_id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_stages_position_check' and conrelid = 'public.trip_stages'::regclass) then
    alter table public.trip_stages add constraint trip_stages_position_check check (position between 0 and 99);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_stages_text_check' and conrelid = 'public.trip_stages'::regclass) then
    alter table public.trip_stages add constraint trip_stages_text_check check (
      char_length(btrim(destination)) between 1 and 120
      and coalesce(char_length(title), 0) <= 120
      and coalesce(char_length(accommodation_name), 0) <= 200
      and coalesce(char_length(accommodation_address), 0) <= 400
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_stages_date_range_check' and conrelid = 'public.trip_stages'::regclass) then
    alter table public.trip_stages add constraint trip_stages_date_range_check check (
      start_date is null or end_date is null or end_date >= start_date
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_stages_destination_coordinates_check' and conrelid = 'public.trip_stages'::regclass) then
    alter table public.trip_stages add constraint trip_stages_destination_coordinates_check check (
      (destination_lat is null and destination_lng is null)
      or (destination_lat between -90 and 90 and destination_lng between -180 and 180)
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trip_stages_accommodation_coordinates_check' and conrelid = 'public.trip_stages'::regclass) then
    alter table public.trip_stages add constraint trip_stages_accommodation_coordinates_check check (
      (accommodation_lat is null and accommodation_lng is null)
      or (accommodation_lat between -90 and 90 and accommodation_lng between -180 and 180)
    );
  end if;
  -- Étape supprimée : ses adresses conservées deviennent communes au voyage.
  if not exists (select 1 from pg_constraint where conname = 'places_stage_id_fkey' and conrelid = 'public.places'::regclass) then
    alter table public.places add constraint places_stage_id_fkey
      foreign key (stage_id) references public.trip_stages (id) on delete set null;
  end if;
end;
$$;

create index if not exists trip_members_user_id_idx on public.trip_members (user_id);
create index if not exists journal_posts_trip_created_idx on public.journal_posts (trip_id, created_at desc);
create index if not exists expenses_trip_date_idx on public.expenses (trip_id, expense_date desc);
create index if not exists documents_trip_created_idx on public.documents (trip_id, created_at desc);
create index if not exists places_trip_kind_name_idx on public.places (trip_id, kind, name);
create index if not exists places_trip_auto_generated_idx on public.places (trip_id) where is_auto_generated;
create index if not exists day_schedule_trip_date_order_idx on public.day_schedule (trip_id, visit_date, sort_order);
create index if not exists departure_checklist_trip_order_idx on public.departure_checklist (trip_id, sort_order, created_at);
create index if not exists trip_invitations_trip_id_idx on public.trip_invitations (trip_id);
create unique index if not exists trip_invitations_id_key on public.trip_invitations (id);
create index if not exists trip_access_requests_trip_status_idx on public.trip_access_requests (trip_id, status, created_at);
create index if not exists trip_stages_trip_position_idx on public.trip_stages (trip_id, position, created_at);
create index if not exists places_trip_stage_idx on public.places (trip_id, stage_id);

create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members as m
    where m.trip_id = p_trip_id and m.user_id = (select auth.uid())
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
    select 1 from public.trip_members as m
    where m.trip_id = p_trip_id
      and m.user_id = (select auth.uid())
      and m.role in ('admin', 'traveler')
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
    select 1 from public.trip_members as m
    where m.trip_id = p_trip_id
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
  );
$$;

-- Session anonyme Supabase (proche sans compte) : ne crée pas de voyage, ne rejoint qu'après validation.
create or replace function public.is_anonymous_session()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false);
$$;

-- Photo de profil visible par son propriétaire et par les membres d'un voyage en commun.
create or replace function public.can_view_avatar(p_owner text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner = (select auth.uid())::text
    or exists (
      select 1
      from public.trip_members as mine
      join public.trip_members as theirs on theirs.trip_id = mine.trip_id
      where mine.user_id = (select auth.uid())
        and theirs.user_id::text = p_owner
    );
$$;

-- Profils lisibles : le sien et ceux des personnes avec qui l'on partage au moins un voyage.
create or replace function public.is_trip_co_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = (select auth.uid())
    or exists (
      select 1
      from public.trip_members as mine
      join public.trip_members as theirs on theirs.trip_id = mine.trip_id
      where mine.user_id = (select auth.uid())
        and theirs.user_id = p_user_id
    );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- `updated_at` des adresses : rattacher une adresse à une étape (ou la détacher d'une étape
-- supprimée) n'est pas une retouche ; une suggestion automatique reste alors remplaçable.
create or replace function public.set_place_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage_id is distinct from old.stage_id
     and (to_jsonb(new) - array['stage_id', 'updated_at', 'price_label', 'official_url'])
       = (to_jsonb(old) - array['stage_id', 'updated_at', 'price_label', 'official_url']) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Une adresse ne peut être rattachée qu'à une étape de son propre voyage.
create or replace function public.check_place_stage_trip()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage_id is not null and not exists (
    select 1 from public.trip_stages as s where s.id = new.stage_id and s.trip_id = new.trip_id
  ) then
    raise exception 'The stage does not belong to this trip' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Une étape ne change jamais de voyage.
create or replace function public.guard_trip_stage_trip()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.trip_id is distinct from old.trip_id then
    raise exception 'A stage cannot be moved to another trip';
  end if;
  return new;
end;
$$;

-- Étape supprimée : ses suggestions automatiques encore « libres » (ni programmées, ni annotées,
-- ni photographiées, ni réservées) disparaissent avec elle ; les autres adresses deviennent communes.
create or replace function public.cleanup_trip_stage_places()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.places as p
  where p.trip_id = old.trip_id
    and p.stage_id = old.id
    and p.is_auto_generated
    and btrim(coalesce(p.note, '')) = ''
    and btrim(coalesce(p.booking_link, '')) = ''
    and p.image_path is null
    and coalesce(cardinality(p.image_paths), 0) = 0
    and not exists (
      select 1 from public.day_schedule as d
      where d.trip_id = p.trip_id and d.place_id = p.id
    );
  return old;
end;
$$;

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

create or replace function public.add_trip_creator_as_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_id uuid := new.created_by;
begin
  if creator_id is null then
    raise exception 'An authenticated user must create a trip';
  end if;
  insert into public.profiles (id)
  values (creator_id)
  on conflict (id) do nothing;
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, creator_id, 'admin')
  on conflict (trip_id, user_id) do nothing;
  return new;
end;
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

-- Idempotently install triggers and ensure profiles exist for current auth users.
insert into public.profiles (id, display_name)
select u.id, coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), nullif(u.raw_user_meta_data ->> 'full_name', ''))
from auth.users as u
on conflict (id) do nothing;

drop trigger if exists trips_set_creator on public.trips;
create trigger trips_set_creator before insert on public.trips
for each row execute function public.set_trip_creator();

drop trigger if exists trips_add_creator_as_admin on public.trips;
create trigger trips_add_creator_as_admin after insert on public.trips
for each row execute function public.add_trip_creator_as_admin();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

-- Une suggestion automatique retouchée (updated_at <> created_at) n'est jamais supprimée par une actualisation.
drop trigger if exists places_set_updated_at on public.places;
create trigger places_set_updated_at before update on public.places
for each row execute function public.set_place_updated_at();

drop trigger if exists places_check_stage_trip on public.places;
create trigger places_check_stage_trip before insert or update of stage_id, trip_id on public.places
for each row execute function public.check_place_stage_trip();

drop trigger if exists trip_stages_guard_trip on public.trip_stages;
create trigger trip_stages_guard_trip before update of trip_id on public.trip_stages
for each row execute function public.guard_trip_stage_trip();

drop trigger if exists trip_stages_cleanup_places on public.trip_stages;
create trigger trip_stages_cleanup_places before delete on public.trip_stages
for each row execute function public.cleanup_trip_stage_places();

-- Étape initiale des voyages sans étape (reprend destination, dates et hébergement de `trips`)
-- et rattachement de leurs adresses existantes. Une instruction par voyage : l'étape insérée
-- est visible du contrôle `places_check_stage_trip`.
do $$
declare
  v_trip record;
  v_stage_id uuid;
begin
  for v_trip in
    select t.*
    from public.trips as t
    where not exists (select 1 from public.trip_stages as s where s.trip_id = t.id)
  loop
    insert into public.trip_stages (
      trip_id, position, destination, destination_lat, destination_lng, start_date, end_date,
      accommodation_name, accommodation_address, accommodation_lat, accommodation_lng
    )
    values (
      v_trip.id,
      0,
      coalesce(nullif(btrim(left(btrim(v_trip.destination), 120)), ''), 'Destination'),
      case when v_trip.destination_lat is not null and v_trip.destination_lng is not null then v_trip.destination_lat end,
      case when v_trip.destination_lat is not null and v_trip.destination_lng is not null then v_trip.destination_lng end,
      v_trip.start_date,
      v_trip.end_date,
      case when v_trip.has_accommodation then left(v_trip.accommodation_name, 200) end,
      case when v_trip.has_accommodation then left(v_trip.accommodation_address, 400) end,
      case when v_trip.has_accommodation and v_trip.accommodation_lat is not null and v_trip.accommodation_lng is not null then v_trip.accommodation_lat end,
      case when v_trip.has_accommodation and v_trip.accommodation_lat is not null and v_trip.accommodation_lng is not null then v_trip.accommodation_lng end
    )
    returning id into v_stage_id;

    update public.places
    set stage_id = v_stage_id
    where trip_id = v_trip.id and stage_id is null;
  end loop;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists handle_new_user on auth.users;
create trigger handle_new_user after insert on auth.users
for each row execute function public.handle_new_user();

-- Invitation tokens are random bearer secrets; only their SHA-256 hashes persist.
drop function if exists public.create_trip_invitation(uuid, text);
create or replace function public.create_trip_invitation(p_trip_id uuid, p_role text)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_id uuid;
  v_token text;
  v_expires_at timestamptz := now() + interval '30 days';
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if p_role is null or p_role not in ('traveler', 'relative') then raise exception 'Invitation role must be traveler or relative'; end if;
  if not public.is_trip_owner(p_trip_id) then raise exception 'Only trip admins can create invitations'; end if;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.trip_invitations (token_hash, trip_id, role, created_by, expires_at)
  values (digest(v_token, 'sha256'), p_trip_id, p_role, (select auth.uid()), v_expires_at)
  returning trip_invitations.id into v_id;
  return query select v_id, v_token, v_expires_at;
end;
$$;

create or replace function public.list_trip_invitations(p_trip_id uuid)
returns table (id uuid, role text, created_at timestamptz, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if not public.is_trip_owner(p_trip_id) then raise exception 'Only trip admins can view invitations'; end if;

  return query
  select i.id, i.role, i.created_at, i.expires_at
  from public.trip_invitations as i
  where i.trip_id = p_trip_id
    and i.revoked_at is null
    and i.expires_at > now()
  order by i.created_at desc;
end;
$$;

create or replace function public.revoke_trip_invitation(p_trip_id uuid, p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if not public.is_trip_owner(p_trip_id) then raise exception 'Only trip admins can revoke invitations'; end if;

  update public.trip_invitations
  set revoked_at = now()
  where id = p_invitation_id
    and trip_id = p_trip_id
    and revoked_at is null
    and expires_at > now();
  get diagnostics v_updated = row_count;
  if v_updated = 0 then raise exception 'Invitation is no longer active'; end if;
  return true;
end;
$$;

create or replace function public.accept_trip_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_trip_id uuid;
  v_role text;
  v_invited_at timestamptz;
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  -- Un proche sans compte passe par request_trip_access (validation de l'organisateur).
  if public.is_anonymous_session() then raise exception 'An account is required to accept this invitation'; end if;
  if p_token is null or length(p_token) <> 64 then raise exception 'Invitation is invalid or expired'; end if;

  select i.trip_id, i.role, i.created_at into v_trip_id, v_role, v_invited_at
  from public.trip_invitations as i
  where i.token_hash = digest(p_token, 'sha256')
    and i.revoked_at is null
    and i.expires_at > now();
  if v_trip_id is null then raise exception 'Invitation is invalid or expired'; end if;

  if exists (select 1 from public.trip_members as m where m.trip_id = v_trip_id and m.user_id = (select auth.uid())) then
    return v_trip_id;
  end if;
  -- Retiré par l'organisateur : un lien antérieur au retrait ne permet pas de revenir.
  if exists (
    select 1 from public.trip_member_removals as r
    where r.trip_id = v_trip_id and r.user_id = (select auth.uid()) and r.removed_at >= v_invited_at
  ) then
    raise exception 'Access to this trip was removed by its organizer';
  end if;

  insert into public.trip_members (trip_id, user_id, role)
  values (v_trip_id, (select auth.uid()), v_role)
  on conflict (trip_id, user_id) do nothing;
  return v_trip_id;
end;
$$;

-- Aperçu minimal d'un lien (rôle + titre) avant toute connexion ; rien si le lien est invalide.
create or replace function public.get_trip_invitation_preview(p_token text)
returns table (role text, trip_title text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, extensions
as $$
begin
  if p_token is null or length(p_token) <> 64 then return; end if;
  return query
  select i.role, t.title
  from public.trip_invitations as i
  join public.trips as t on t.id = i.trip_id
  where i.token_hash = digest(p_token, 'sha256')
    and i.revoked_at is null
    and i.expires_at > now();
end;
$$;

-- Demande d'accès « proche » (idempotente) : statut `pending` jusqu'à la décision de l'organisateur.
create or replace function public.request_trip_access(p_token text, p_display_name text)
returns table (id uuid, trip_id uuid, status text, display_name text)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_display_name, ''));
  v_invitation_id uuid;
  v_trip_id uuid;
  v_role text;
  v_request public.trip_access_requests%rowtype;
begin
  if v_user is null then raise exception 'Authentication is required'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'Pseudonym must contain 1 to 40 characters'; end if;
  if p_token is null or length(p_token) <> 64 then raise exception 'Invitation is invalid or expired'; end if;

  select i.id, i.trip_id, i.role into v_invitation_id, v_trip_id, v_role
  from public.trip_invitations as i
  where i.token_hash = digest(p_token, 'sha256')
    and i.revoked_at is null
    and i.expires_at > now();
  if v_trip_id is null then raise exception 'Invitation is invalid or expired'; end if;
  if v_role <> 'relative' then raise exception 'This invitation requires an account'; end if;

  select * into v_request
  from public.trip_access_requests as r
  where r.trip_id = v_trip_id and r.user_id = v_user;

  if exists (select 1 from public.trip_members as m where m.trip_id = v_trip_id and m.user_id = v_user) then
    return query select v_request.id, v_trip_id, 'approved'::text, coalesce(v_request.display_name, v_name);
    return;
  end if;

  if v_request.id is not null then
    if v_request.status = 'pending' and v_request.display_name <> v_name then
      update public.trip_access_requests as r set display_name = v_name where r.id = v_request.id;
      v_request.display_name := v_name;
    end if;
    return query select v_request.id, v_request.trip_id, v_request.status, v_request.display_name;
    return;
  end if;

  if (select count(*) from public.trip_access_requests as r where r.trip_id = v_trip_id and r.status = 'pending') >= 50 then
    raise exception 'Too many pending access requests for this trip';
  end if;

  insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
  if public.is_anonymous_session() then
    update public.profiles as p set display_name = v_name where p.id = v_user;
  end if;

  insert into public.trip_access_requests (trip_id, user_id, invitation_id, display_name)
  values (v_trip_id, v_user, v_invitation_id, v_name)
  returning * into v_request;

  return query select v_request.id, v_request.trip_id, v_request.status, v_request.display_name;
end;
$$;

-- Statut de la demande de l'utilisateur courant pour ce lien (même révoqué ou expiré depuis).
create or replace function public.get_my_trip_access_request(p_token text)
returns table (id uuid, trip_id uuid, status text, display_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, extensions
as $$
#variable_conflict use_column
declare
  v_user uuid := (select auth.uid());
  v_trip_id uuid;
begin
  if v_user is null or p_token is null or length(p_token) <> 64 then return; end if;
  select i.trip_id into v_trip_id
  from public.trip_invitations as i
  where i.token_hash = digest(p_token, 'sha256');
  if v_trip_id is null then return; end if;

  return query
  select r.id, r.trip_id,
    case
      when exists (select 1 from public.trip_members as m where m.trip_id = r.trip_id and m.user_id = v_user) then 'approved'
      when r.status = 'approved' then 'revoked'
      else r.status
    end,
    r.display_name
  from public.trip_access_requests as r
  where r.trip_id = v_trip_id and r.user_id = v_user;
end;
$$;

-- Décision de l'organisateur : accepter (ajout en `relative`) ou refuser.
create or replace function public.review_trip_access_request(p_trip_id uuid, p_request_id uuid, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.trip_access_requests%rowtype;
  v_status text := case when p_approve then 'approved' else 'rejected' end;
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if not public.is_trip_owner(p_trip_id) then raise exception 'Only trip admins can review access requests'; end if;

  select * into v_request
  from public.trip_access_requests as r
  where r.id = p_request_id and r.trip_id = p_trip_id
  for update;
  if v_request.id is null then raise exception 'Access request not found'; end if;
  if v_request.status <> 'pending' then raise exception 'Access request was already reviewed'; end if;

  if p_approve then
    insert into public.trip_members (trip_id, user_id, role)
    values (v_request.trip_id, v_request.user_id, 'relative')
    on conflict (trip_id, user_id) do nothing;
  end if;

  update public.trip_access_requests as r
  set status = v_status, decided_at = now(), decided_by = (select auth.uid())
  where r.id = v_request.id;
  return v_status;
end;
$$;

-- Retrait d'un co-voyageur ou d'un proche par l'organisateur (jamais d'un organisateur).
create or replace function public.remove_trip_member(p_trip_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if not public.is_trip_owner(p_trip_id) then raise exception 'Only trip admins can remove members'; end if;
  if p_user_id = (select auth.uid()) then raise exception 'You cannot remove yourself from the trip'; end if;

  select m.role into v_role
  from public.trip_members as m
  where m.trip_id = p_trip_id and m.user_id = p_user_id;
  if v_role is null then raise exception 'Member not found'; end if;
  if v_role = 'admin' then raise exception 'Trip admins cannot be removed'; end if;

  delete from public.trip_members as m where m.trip_id = p_trip_id and m.user_id = p_user_id;
  update public.trip_access_requests as r
  set status = 'revoked', decided_at = now(), decided_by = (select auth.uid())
  where r.trip_id = p_trip_id and r.user_id = p_user_id and r.status in ('pending', 'approved');
  insert into public.trip_member_removals (trip_id, user_id, removed_by)
  values (p_trip_id, p_user_id, (select auth.uid()))
  on conflict (trip_id, user_id) do update set removed_at = now(), removed_by = excluded.removed_by;
  return true;
end;
$$;

-- Storage paths are <trip UUID>/<uploader UUID>/<file>. This parser is safe for malformed paths.
create or replace function public.storage_path_trip_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  path_part text := split_part(coalesce(p_name, ''), '/', 1);
begin
  if path_part ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return path_part::uuid;
  end if;
  return null;
end;
$$;

revoke all on function public.is_trip_member(uuid) from public, anon;
revoke all on function public.can_write_trip(uuid) from public, anon;
revoke all on function public.is_trip_owner(uuid) from public, anon;
revoke all on function public.set_trip_creator() from public, anon, authenticated;
revoke all on function public.add_trip_creator_as_admin() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.create_trip_invitation(uuid, text) from public, anon;
revoke all on function public.list_trip_invitations(uuid) from public, anon;
revoke all on function public.revoke_trip_invitation(uuid, uuid) from public, anon;
revoke all on function public.accept_trip_invitation(text) from public, anon;
revoke all on function public.storage_path_trip_id(text) from public, anon;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.can_write_trip(uuid) to authenticated;
grant execute on function public.is_trip_owner(uuid) to authenticated;
revoke all on function public.can_view_avatar(text) from public, anon;
grant execute on function public.can_view_avatar(text) to authenticated;
revoke all on function public.is_trip_co_member(uuid) from public, anon;
grant execute on function public.is_trip_co_member(uuid) to authenticated;
grant execute on function public.create_trip_invitation(uuid, text) to authenticated;
grant execute on function public.list_trip_invitations(uuid) to authenticated;
grant execute on function public.revoke_trip_invitation(uuid, uuid) to authenticated;
grant execute on function public.accept_trip_invitation(text) to authenticated;
grant execute on function public.storage_path_trip_id(text) to authenticated;
revoke all on function public.is_anonymous_session() from public, anon;
revoke all on function public.get_trip_invitation_preview(text) from public;
revoke all on function public.request_trip_access(text, text) from public, anon;
revoke all on function public.get_my_trip_access_request(text) from public, anon;
revoke all on function public.review_trip_access_request(uuid, uuid, boolean) from public, anon;
revoke all on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_anonymous_session() to authenticated;
grant execute on function public.get_trip_invitation_preview(text) to anon, authenticated;
grant execute on function public.request_trip_access(text, text) to authenticated;
grant execute on function public.get_my_trip_access_request(text) to authenticated;
grant execute on function public.review_trip_access_request(uuid, uuid, boolean) to authenticated;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trips no force row level security;
alter table public.trip_members no force row level security;
alter table public.journal_posts enable row level security;
alter table public.expenses enable row level security;
alter table public.locations enable row level security;
alter table public.documents enable row level security;
alter table public.places enable row level security;
alter table public.day_schedule enable row level security;
alter table public.departure_checklist enable row level security;
alter table public.trip_invitations enable row level security;
alter table public.trip_access_requests enable row level security;
alter table public.trip_member_removals enable row level security;
alter table public.trip_stages enable row level security;

-- Remove legacy permissive policies before installing the strict role matrix.
do $$
declare
  table_name text;
  policy_name text;
begin
  foreach table_name in array array[
    'profiles', 'trips', 'trip_members', 'journal_posts', 'expenses',
    'locations', 'documents', 'places', 'day_schedule',
    'departure_checklist', 'trip_invitations', 'trip_access_requests', 'trip_stages'
  ]
  loop
    for policy_name in
      select p.policyname from pg_policies as p
      where p.schemaname = 'public' and p.tablename = table_name
    loop
      execute format('drop policy %I on public.%I', policy_name, table_name);
    end loop;
  end loop;

  -- The project-level storage policy set is replaced to prevent an older
  -- broad policy from making these private buckets publicly readable.
  for policy_name in
    select p.policyname from pg_policies as p
    where p.schemaname = 'storage' and p.tablename = 'objects'
  loop
    execute format('drop policy %I on storage.objects', policy_name);
  end loop;
end;
$$;

-- Pas de lecture globale : une session anonyme (proche sans compte) suffirait sinon à lister tous les comptes.
drop policy if exists "Profiles are readable by authenticated users" on public.profiles;
drop policy if exists "Profiles are readable by trip co-members" on public.profiles;
create policy "Profiles are readable by trip co-members" on public.profiles
for select to authenticated using (
  id = (select auth.uid()) or public.is_trip_co_member(id)
);
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

drop policy if exists "Trip members can read their trips" on public.trips;
create policy "Trip members can read their trips" on public.trips
for select to authenticated using (
  created_by = (select auth.uid()) or (select public.is_trip_member(id))
);
drop policy if exists "Authenticated users can create trips" on public.trips;
drop policy if exists "Permettre la création de voyages" on public.trips;
create policy "Authenticated users can create trips" on public.trips
for insert to authenticated with check (
  (select auth.uid()) is not null and created_by = (select auth.uid())
  and not (select public.is_anonymous_session())
);
drop policy if exists "Trip members can update their trips" on public.trips;
drop policy if exists "Trip admins can update their trips" on public.trips;
create policy "Trip admins can update their trips" on public.trips
for update to authenticated using ((select public.is_trip_owner(id)))
with check ((select public.is_trip_owner(id)));
drop policy if exists "Trip members can delete their trips" on public.trips;
drop policy if exists "Trip admins can delete their trips" on public.trips;
create policy "Trip admins can delete their trips" on public.trips
for delete to authenticated using ((select public.is_trip_owner(id)));

drop policy if exists "Trip members can read trip membership" on public.trip_members;
drop policy if exists "Trip members can read trip memberships" on public.trip_members;
create policy "Trip members can read trip memberships" on public.trip_members
for select to authenticated using ((select public.is_trip_member(trip_id)));
-- Aucune écriture directe : création du voyage (trigger), invitation, validation d'un proche et
-- retrait passent par des fonctions `security definer`. Sinon, un organisateur pourrait ajouter
-- n'importe quel compte à son voyage (et lire ensuite son profil et sa photo).
drop policy if exists "Trip admins can add members" on public.trip_members;
drop policy if exists "Trip admins can add trip members" on public.trip_members;
drop policy if exists "Trip admins can update members" on public.trip_members;
drop policy if exists "Trip admins can update trip members" on public.trip_members;
drop policy if exists "Trip admins can remove members" on public.trip_members;
drop policy if exists "Trip admins can remove trip members" on public.trip_members;

drop policy if exists "Trip members can read journal posts" on public.journal_posts;
create policy "Trip members can read journal posts" on public.journal_posts
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Writers can create journal posts" on public.journal_posts;
drop policy if exists "Trip travelers can publish journal posts" on public.journal_posts;
create policy "Writers can create journal posts" on public.journal_posts
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
-- Un souvenir n'est modifié que par son auteur ; supprimé par son auteur ou l'organisateur.
drop policy if exists "Writers can update journal posts" on public.journal_posts;
drop policy if exists "Trip travelers can update journal posts" on public.journal_posts;
create policy "Writers can update journal posts" on public.journal_posts
for update to authenticated using (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
) with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
drop policy if exists "Writers can delete journal posts" on public.journal_posts;
drop policy if exists "Trip travelers can delete journal posts" on public.journal_posts;
create policy "Writers can delete journal posts" on public.journal_posts
for delete to authenticated using (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);

drop policy if exists "Trip members can read expenses" on public.expenses;
create policy "Trip members can read expenses" on public.expenses
for select to authenticated using ((select public.can_write_trip(trip_id)));
drop policy if exists "Writers can create expenses" on public.expenses;
drop policy if exists "Trip travelers can create expenses" on public.expenses;
create policy "Writers can create expenses" on public.expenses
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and payer_id = (select auth.uid())
  and (reimbursed_to is null or (select public.is_trip_member(trip_id)))
);
drop policy if exists "Writers can update expenses" on public.expenses;
drop policy if exists "Trip travelers can update expenses" on public.expenses;
-- Une dépense n'est modifiée que par celui qui l'a payée (pas de réattribution à soi d'une dépense d'autrui).
create policy "Writers can update expenses" on public.expenses
for update to authenticated using (
  (select public.can_write_trip(trip_id)) and payer_id = (select auth.uid())
) with check (
  (select public.can_write_trip(trip_id)) and payer_id = (select auth.uid())
  and (reimbursed_to is null or (select public.is_trip_member(trip_id)))
);
drop policy if exists "Writers can delete expenses" on public.expenses;
drop policy if exists "Trip travelers can delete expenses" on public.expenses;
create policy "Writers can delete expenses" on public.expenses
for delete to authenticated using ((select public.can_write_trip(trip_id)));

drop policy if exists "Trip members can read locations" on public.locations;
create policy "Trip members can read locations" on public.locations
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Writers can create locations" on public.locations;
create policy "Writers can create locations" on public.locations
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
drop policy if exists "Writers can update locations" on public.locations;
create policy "Writers can update locations" on public.locations
for update to authenticated using (
  (select public.can_write_trip(trip_id)) and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
)
with check (
  (select public.can_write_trip(trip_id)) and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);
drop policy if exists "Writers can delete locations" on public.locations;
create policy "Writers can delete locations" on public.locations
for delete to authenticated using (
  (select public.can_write_trip(trip_id)) and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);

drop policy if exists "Trip members can read documents" on public.documents;
create policy "Trip members can read documents" on public.documents
for select to authenticated using ((select public.can_write_trip(trip_id)));
drop policy if exists "Writers can create documents" on public.documents;
create policy "Writers can create documents" on public.documents
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
drop policy if exists "Writers can update documents" on public.documents;
create policy "Writers can update documents" on public.documents
for update to authenticated using (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
)
with check (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);
-- Même périmètre que les fichiers (Storage) et l'interface : l'auteur du document ou l'organisateur.
drop policy if exists "Writers can delete documents" on public.documents;
create policy "Writers can delete documents" on public.documents
for delete to authenticated using (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);

drop policy if exists "Trip members can read places" on public.places;
create policy "Trip members can read places" on public.places
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Writers can create places" on public.places;
create policy "Writers can create places" on public.places
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
drop policy if exists "Writers can update places" on public.places;
create policy "Writers can update places" on public.places
for update to authenticated using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
drop policy if exists "Writers can delete places" on public.places;
create policy "Writers can delete places" on public.places
for delete to authenticated using ((select public.can_write_trip(trip_id)));

drop policy if exists "Trip members can read day schedule" on public.day_schedule;
create policy "Trip members can read day schedule" on public.day_schedule
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Writers can create day schedule" on public.day_schedule;
create policy "Writers can create day schedule" on public.day_schedule
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and created_by = (select auth.uid())
);
drop policy if exists "Writers can update day schedule" on public.day_schedule;
create policy "Writers can update day schedule" on public.day_schedule
for update to authenticated using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
drop policy if exists "Writers can delete day schedule" on public.day_schedule;
create policy "Writers can delete day schedule" on public.day_schedule
for delete to authenticated using ((select public.can_write_trip(trip_id)));

drop policy if exists "Trip members can read departure checklist" on public.departure_checklist;
create policy "Trip members can read departure checklist" on public.departure_checklist
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Writers can create departure checklist" on public.departure_checklist;
create policy "Writers can create departure checklist" on public.departure_checklist
for insert to authenticated with check (
  (select public.can_write_trip(trip_id)) and created_by = (select auth.uid())
);
drop policy if exists "Writers can update departure checklist" on public.departure_checklist;
create policy "Writers can update departure checklist" on public.departure_checklist
for update to authenticated using ((select public.can_write_trip(trip_id)))
with check ((select public.can_write_trip(trip_id)));
drop policy if exists "Writers can delete departure checklist" on public.departure_checklist;
create policy "Writers can delete departure checklist" on public.departure_checklist
for delete to authenticated using ((select public.can_write_trip(trip_id)));

revoke all on public.trip_invitations from public, anon, authenticated;

-- Demandes d'accès : lecture par le demandeur et l'organisateur ; écritures via les fonctions dédiées.
drop policy if exists "Requesters and trip admins read access requests" on public.trip_access_requests;
create policy "Requesters and trip admins read access requests" on public.trip_access_requests
for select to authenticated using (
  user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id))
);
revoke all on public.trip_access_requests from public, anon, authenticated;
grant select on public.trip_access_requests to authenticated;

revoke all on public.profiles, public.trips, public.trip_members,
  public.journal_posts, public.expenses, public.locations, public.documents,
  public.places, public.day_schedule, public.departure_checklist
from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_path, preferences) on public.profiles to authenticated;
grant select, insert, delete on public.trips to authenticated;
revoke update (created_by) on public.trips from authenticated;
grant update (title, destination, start_date, end_date, primary_color, theme_mode,
  destination_lat, destination_lng, has_accommodation, accommodation_name, accommodation_address,
  accommodation_lat, accommodation_lng, travelers_count, mobility_preferences, trip_preferences,
  hero_image_url, banner_image_url, hero_image_attribution)
  on public.trips to authenticated;
grant select on public.trip_members to authenticated;
grant select, insert, update, delete on
  public.journal_posts, public.expenses, public.locations, public.documents,
  public.places, public.day_schedule, public.departure_checklist
to authenticated;
revoke all on public.trip_member_removals from public, anon, authenticated;

-- Étapes : lecture par les membres du voyage (proches approuvés compris, comme `trips`) ;
-- écriture réservée à l'organisateur, comme l'hébergement. Le verrou de génération
-- (`auto_plan_generated_at`) reste écrit côté serveur uniquement.
drop policy if exists "Trip members can read trip stages" on public.trip_stages;
create policy "Trip members can read trip stages" on public.trip_stages
for select to authenticated using ((select public.is_trip_member(trip_id)));
drop policy if exists "Trip admins can create trip stages" on public.trip_stages;
create policy "Trip admins can create trip stages" on public.trip_stages
for insert to authenticated with check ((select public.is_trip_owner(trip_id)));
drop policy if exists "Trip admins can update trip stages" on public.trip_stages;
create policy "Trip admins can update trip stages" on public.trip_stages
for update to authenticated using ((select public.is_trip_owner(trip_id)))
with check ((select public.is_trip_owner(trip_id)));
drop policy if exists "Trip admins can delete trip stages" on public.trip_stages;
create policy "Trip admins can delete trip stages" on public.trip_stages
for delete to authenticated using ((select public.is_trip_owner(trip_id)));
revoke all on public.trip_stages from public, anon, authenticated;
grant select, delete on public.trip_stages to authenticated;
grant insert (id, trip_id, position, title, destination, destination_lat, destination_lng, start_date, end_date,
  accommodation_name, accommodation_address, accommodation_lat, accommodation_lng)
  on public.trip_stages to authenticated;
grant update (id, trip_id, position, title, destination, destination_lat, destination_lng, start_date, end_date,
  accommodation_name, accommodation_address, accommodation_lat, accommodation_lng)
  on public.trip_stages to authenticated;

-- Private buckets: every object starts with its trip UUID and uploader UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('place-covers', 'place-covers', false, 8388608, array['image/jpeg', 'image/png', 'image/webp']),
  ('journal-media', 'journal-media', false, 26214400, array['image/jpeg', 'image/png', 'image/webp']),
  ('travel-documents', 'travel-documents', false, 15728640, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Trip members read place covers" on storage.objects;
create policy "Trip members read place covers" on storage.objects
for select to authenticated using (
  bucket_id = 'place-covers'
  and (select public.is_trip_member(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers upload place covers" on storage.objects;
create policy "Trip writers upload place covers" on storage.objects
for insert to authenticated with check (
  bucket_id = 'place-covers'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers update place covers" on storage.objects;
create policy "Trip writers update place covers" on storage.objects
for update to authenticated using (
  bucket_id = 'place-covers'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
) with check (
  bucket_id = 'place-covers'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);
drop policy if exists "Trip writers delete place covers" on storage.objects;
create policy "Trip writers delete place covers" on storage.objects
for delete to authenticated using (
  bucket_id = 'place-covers'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);

drop policy if exists "Trip members read journal media" on storage.objects;
create policy "Trip members read journal media" on storage.objects
for select to authenticated using (
  bucket_id = 'journal-media'
  and (select public.is_trip_member(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers upload journal media" on storage.objects;
create policy "Trip writers upload journal media" on storage.objects
for insert to authenticated with check (
  bucket_id = 'journal-media'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers update journal media" on storage.objects;
create policy "Trip writers update journal media" on storage.objects
for update to authenticated using (
  bucket_id = 'journal-media'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
) with check (
  bucket_id = 'journal-media'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);
drop policy if exists "Trip writers delete journal media" on storage.objects;
create policy "Trip writers delete journal media" on storage.objects
for delete to authenticated using (
  bucket_id = 'journal-media'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);

drop policy if exists "Trip members read travel documents" on storage.objects;
drop policy if exists "Trip writers read travel documents" on storage.objects;
create policy "Trip writers read travel documents" on storage.objects
for select to authenticated using (
  bucket_id = 'travel-documents'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers upload travel documents" on storage.objects;
create policy "Trip writers upload travel documents" on storage.objects
for insert to authenticated with check (
  bucket_id = 'travel-documents'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
);
drop policy if exists "Trip writers update travel documents" on storage.objects;
create policy "Trip writers update travel documents" on storage.objects
for update to authenticated using (
  bucket_id = 'travel-documents'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
) with check (
  bucket_id = 'travel-documents'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);
drop policy if exists "Trip writers delete travel documents" on storage.objects;
create policy "Trip writers delete travel documents" on storage.objects
for delete to authenticated using (
  bucket_id = 'travel-documents'
  and (select public.can_write_trip(public.storage_path_trip_id(name)))
  and (split_part(name, '/', 2) = (select auth.uid())::text or (select public.is_trip_owner(public.storage_path_trip_id(name))))
);

-- Avatars : `<user_id>/<fichier>`, écrits par leur propriétaire, lus par lui et ses co-voyageurs.
drop policy if exists "Users read shared avatars" on storage.objects;
create policy "Users read shared avatars" on storage.objects
for select to authenticated using (
  bucket_id = 'avatars'
  and (select public.can_view_avatar(split_part(name, '/', 1)))
);
drop policy if exists "Users upload their avatar" on storage.objects;
create policy "Users upload their avatar" on storage.objects
for insert to authenticated with check (
  bucket_id = 'avatars'
  and split_part(name, '/', 1) = (select auth.uid())::text
);
drop policy if exists "Users update their avatar" on storage.objects;
create policy "Users update their avatar" on storage.objects
for update to authenticated using (
  bucket_id = 'avatars'
  and split_part(name, '/', 1) = (select auth.uid())::text
) with check (
  bucket_id = 'avatars'
  and split_part(name, '/', 1) = (select auth.uid())::text
);
drop policy if exists "Users delete their avatar" on storage.objects;
create policy "Users delete their avatar" on storage.objects
for delete to authenticated using (
  bucket_id = 'avatars'
  and split_part(name, '/', 1) = (select auth.uid())::text
);

-- Realtime subscriptions are trip-filtered by the client and RLS-filtered here.
do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array[
      'trips', 'trip_members', 'journal_posts', 'expenses', 'locations',
      'documents', 'places', 'day_schedule', 'departure_checklist', 'trip_access_requests',
      'trip_stages'
    ]
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
