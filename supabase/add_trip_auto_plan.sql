-- HeyHans : génération automatique des visuels et des lieux autour de l'hébergement.
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
--
-- Colonnes déjà présentes dans le contrat et réutilisées (aucun doublon créé) :
--   trips  : destination_lat/lng, has_accommodation, accommodation_name/address/lat/lng, travelers_count
--            mobility_preferences (text[])  -> tient lieu de « mobility_mode »
--            trip_preferences (jsonb)       -> tient lieu de « travel_preferences »
--   places : address, opening_hours
--            official_website               -> tient lieu de « official_url »
--            price                          -> tient lieu de « price_label »

begin;

alter table public.trips
  add column if not exists hero_image_url text,
  add column if not exists banner_image_url text,
  add column if not exists hero_image_attribution text,
  add column if not exists auto_plan_generated_at timestamptz;

alter table public.places
  add column if not exists image_url text,
  add column if not exists image_attribution text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists distance_meters integer,
  add column if not exists travel_duration_minutes integer,
  add column if not exists travel_mode text,
  add column if not exists google_maps_url text,
  add column if not exists is_auto_generated boolean not null default false;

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

-- `updated_at` suit désormais chaque modification : une suggestion automatique retouchée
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

-- L'organisateur peut remplacer ou effacer les visuels ; l'horodatage de génération reste serveur.
grant update (hero_image_url, banner_image_url, hero_image_attribution) on public.trips to authenticated;

notify pgrst, 'reload schema';

commit;
