-- HeyHans : génération automatique des visuels et des lieux autour de l'hébergement.
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
-- Peut être relancé sans risque : aucune donnée n'est supprimée ni réécrite.
--
-- Colonnes du contrat utilisées par l'Edge Function `generate-trip-plan` :
--   trips  : destination_lat/lng, has_accommodation, accommodation_name/address/lat/lng, travelers_count,
--            mobility_preferences (text[]), trip_preferences (jsonb),
--            hero_image_url, banner_image_url, hero_image_attribution, auto_plan_generated_at
--   places : address, opening_hours, price, official_website, image_url, image_attribution,
--            latitude, longitude, distance_meters, travel_duration_minutes, travel_mode,
--            google_maps_url, is_auto_generated
--   Alias en lecture seule (colonnes générées, jamais écrites) :
--            price_label  = price             (« Gratuit » quand l'accès est libre)
--            official_url = official_website

begin;

-- Contexte du voyage : coordonnées de la destination et de l'hébergement, préférences.
alter table public.trips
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

alter table public.places
  add column if not exists address text not null default '',
  add column if not exists opening_hours text not null default '',
  add column if not exists price text not null default '',
  add column if not exists official_website text,
  add column if not exists image_url text,
  add column if not exists image_attribution text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists distance_meters integer,
  add column if not exists travel_duration_minutes integer,
  add column if not exists travel_mode text,
  add column if not exists google_maps_url text,
  add column if not exists is_auto_generated boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- Alias lisibles, calculés par Postgres : une seule source de vérité (`price`, `official_website`).
alter table public.places
  add column if not exists price_label text generated always as (nullif(btrim(price), '')) stored,
  add column if not exists official_url text generated always as (nullif(btrim(official_website), '')) stored;

do $$
begin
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
end;
$$;

-- `updated_at` suit chaque modification : une suggestion automatique retouchée
-- par un voyageur (updated_at <> created_at) n'est jamais supprimée par une actualisation.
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

drop trigger if exists places_set_updated_at on public.places;
create trigger places_set_updated_at before update on public.places
for each row execute function public.set_updated_at();

create index if not exists places_trip_auto_generated_idx on public.places (trip_id) where is_auto_generated;

-- Écriture des lieux par l'Edge Function avec le JWT de l'appelant (RLS `can_write_trip`).
grant select, insert, update, delete on public.places to authenticated;
-- L'organisateur peut remplacer ou effacer les visuels ; l'horodatage de génération reste serveur.
grant update (hero_image_url, banner_image_url, hero_image_attribution) on public.trips to authenticated;

-- Realtime : Explorer se met à jour dès l'insertion des suggestions.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'places') then
    alter publication supabase_realtime add table public.places;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
