-- HeyHans : voyages multi-étapes / multi-logements (road trips).
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
-- Peut être relancé sans risque : aucune adresse n'est supprimée, aucune étape n'est réécrite.
--
--   trip_stages      : étapes chronologiques d'un voyage (destination, dates, hébergement, coordonnées).
--                      `position` = ordre ; la première étape (position 0) est l'étape principale,
--                      dont l'hébergement reste recopié dans `trips.accommodation_*` (compatibilité).
--   places.stage_id  : étape d'une adresse. `null` = adresse commune à tout le voyage.
--   Rétro-compatibilité : chaque voyage sans étape reçoit une étape initiale (position 0) reprenant
--   ses champs `trips`, et ses adresses existantes y sont rattachées (elles ont été trouvées autour
--   de cet hébergement).
--   Un voyage est « multi-étapes » dès qu'il compte plus d'une ligne dans trip_stages (pas de drapeau
--   à synchroniser sur `trips`).

begin;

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

alter table public.places add column if not exists stage_id uuid;

do $$
begin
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

create index if not exists trip_stages_trip_position_idx on public.trip_stages (trip_id, position, created_at);
create index if not exists places_trip_stage_idx on public.places (trip_id, stage_id);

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

drop trigger if exists places_check_stage_trip on public.places;
create trigger places_check_stage_trip before insert or update of stage_id, trip_id on public.places
for each row execute function public.check_place_stage_trip();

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

drop trigger if exists trip_stages_guard_trip on public.trip_stages;
create trigger trip_stages_guard_trip before update of trip_id on public.trip_stages
for each row execute function public.guard_trip_stage_trip();

-- Étape supprimée : ses suggestions automatiques encore « libres » (ni programmées, ni annotées,
-- ni photographiées, ni réservées) disparaissent avec elle ; les autres adresses sont conservées
-- et deviennent communes au voyage (stage_id → null).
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

drop trigger if exists trip_stages_cleanup_places on public.trip_stages;
create trigger trip_stages_cleanup_places before delete on public.trip_stages
for each row execute function public.cleanup_trip_stage_places();

-- `updated_at` des adresses : rattacher une adresse à une étape (ou la détacher d'une étape
-- supprimée) n'est pas une retouche. Une suggestion automatique reste alors remplaçable par une
-- actualisation ; toute autre modification la protège comme avant.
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

drop trigger if exists places_set_updated_at on public.places;
create trigger places_set_updated_at before update on public.places
for each row execute function public.set_place_updated_at();

-- Étape initiale des voyages existants (une par voyage sans étape) et rattachement de leurs adresses.
-- Une instruction par voyage : l'étape insérée est visible du contrôle `places_check_stage_trip`.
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

-- RLS : lecture par les membres du voyage (proches approuvés compris, comme `trips`) ;
-- écriture réservée à l'organisateur, comme l'hébergement dans les paramètres du voyage.
alter table public.trip_stages enable row level security;

do $$
declare
  policy_name text;
begin
  for policy_name in
    select p.policyname from pg_policies as p
    where p.schemaname = 'public' and p.tablename = 'trip_stages'
  loop
    execute format('drop policy %I on public.trip_stages', policy_name);
  end loop;
end;
$$;

create policy "Trip members can read trip stages" on public.trip_stages
for select to authenticated using ((select public.is_trip_member(trip_id)));
create policy "Trip admins can create trip stages" on public.trip_stages
for insert to authenticated with check ((select public.is_trip_owner(trip_id)));
create policy "Trip admins can update trip stages" on public.trip_stages
for update to authenticated using ((select public.is_trip_owner(trip_id)))
with check ((select public.is_trip_owner(trip_id)));
create policy "Trip admins can delete trip stages" on public.trip_stages
for delete to authenticated using ((select public.is_trip_owner(trip_id)));

-- Le verrou de génération (`auto_plan_generated_at`) reste écrit côté serveur uniquement.
revoke all on public.trip_stages from public, anon, authenticated;
grant select, delete on public.trip_stages to authenticated;
grant insert (id, trip_id, position, title, destination, destination_lat, destination_lng, start_date, end_date,
  accommodation_name, accommodation_address, accommodation_lat, accommodation_lng)
  on public.trip_stages to authenticated;
grant update (id, trip_id, position, title, destination, destination_lat, destination_lng, start_date, end_date,
  accommodation_name, accommodation_address, accommodation_lat, accommodation_lng)
  on public.trip_stages to authenticated;
grant select, insert, update, delete on public.places to authenticated;

-- Realtime : Explorer et l'accueil suivent l'ajout ou la modification d'une étape.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_stages') then
    alter publication supabase_realtime add table public.trip_stages;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
