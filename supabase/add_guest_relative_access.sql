-- HeyHans : proches invités sans compte (pseudonyme + validation par l'organisateur)
-- et gestion des membres (accepter / refuser / retirer).
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
-- ⚠ Redéfinit accept_trip_invitation et remove_trip_member : relancer ensuite
--   supabase/security_hardening.sql, sinon un membre retiré peut revenir avec son ancien lien.
--
-- Prérequis côté Supabase : Authentication → Sign In / Providers → activer « Allow anonymous sign-ins ».
-- Le proche reçoit une session anonyme (rôle Postgres `authenticated`, claim JWT `is_anonymous = true`) :
-- tant que sa demande n'est pas acceptée, il n'est pas dans `trip_members` et toutes les règles RLS
-- existantes (is_trip_member / can_write_trip) lui refusent l'accès aux données du voyage.

begin;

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
create index if not exists trip_access_requests_trip_status_idx
  on public.trip_access_requests (trip_id, status, created_at);

-- Session anonyme Supabase (proche sans compte).
create or replace function public.is_anonymous_session()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false);
$$;

-- Un compte anonyme ne crée pas de voyage.
drop policy if exists "Authenticated users can create trips" on public.trips;
create policy "Authenticated users can create trips" on public.trips
for insert to authenticated with check (
  (select auth.uid()) is not null
  and created_by = (select auth.uid())
  and not (select public.is_anonymous_session())
);

-- Un compte anonyme ne rejoint jamais directement : il passe par request_trip_access.
create or replace function public.accept_trip_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_trip_id uuid;
  v_role text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication is required'; end if;
  if public.is_anonymous_session() then raise exception 'An account is required to accept this invitation'; end if;
  if p_token is null or length(p_token) <> 64 then raise exception 'Invitation is invalid or expired'; end if;

  select i.trip_id, i.role into v_trip_id, v_role
  from public.trip_invitations as i
  where i.token_hash = digest(p_token, 'sha256')
    and i.revoked_at is null
    and i.expires_at > now();
  if v_trip_id is null then raise exception 'Invitation is invalid or expired'; end if;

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
  return true;
end;
$$;

revoke all on function public.is_anonymous_session() from public, anon;
revoke all on function public.accept_trip_invitation(text) from public, anon;
revoke all on function public.get_trip_invitation_preview(text) from public;
revoke all on function public.request_trip_access(text, text) from public, anon;
revoke all on function public.get_my_trip_access_request(text) from public, anon;
revoke all on function public.review_trip_access_request(uuid, uuid, boolean) from public, anon;
revoke all on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_anonymous_session() to authenticated;
grant execute on function public.accept_trip_invitation(text) to authenticated;
grant execute on function public.get_trip_invitation_preview(text) to anon, authenticated;
grant execute on function public.request_trip_access(text, text) to authenticated;
grant execute on function public.get_my_trip_access_request(text) to authenticated;
grant execute on function public.review_trip_access_request(uuid, uuid, boolean) to authenticated;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;

-- Lecture seule côté client : le demandeur voit sa demande, l'organisateur celles de son voyage.
-- Toute écriture passe par les fonctions ci-dessus.
alter table public.trip_access_requests enable row level security;
drop policy if exists "Requesters and trip admins read access requests" on public.trip_access_requests;
create policy "Requesters and trip admins read access requests" on public.trip_access_requests
for select to authenticated using (
  user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id))
);
revoke all on public.trip_access_requests from public, anon, authenticated;
grant select on public.trip_access_requests to authenticated;

-- Temps réel : nouvelles demandes (organisateur) et décision (proche en attente).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_access_requests'
     ) then
    alter publication supabase_realtime add table public.trip_access_requests;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
