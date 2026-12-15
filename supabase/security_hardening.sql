-- HeyHans : durcissement de la sécurité (audit du 14/12/2026).
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
-- À relancer après tout ancien script qui redéfinit ces règles (add_guest_relative_access.sql,
-- repair_trip_creation_rls.sql).
--
--  1. Profils : un compte, même anonyme (proche sans compte), ne lit plus que son profil et ceux
--     des membres de ses voyages. Avant : toute la table `profiles` était lisible par n'importe qui
--     ayant ouvert une session anonyme.
--  2. Membres : plus aucune écriture directe dans `trip_members`. Tout passe par les fonctions
--     sécurisées (création du voyage, invitation, validation d'un proche, retrait). Avant : un
--     organisateur pouvait ajouter n'importe quel compte à son voyage, et voir ensuite sa photo.
--  3. Journal, dépenses, documents : modification réservée à l'auteur ; suppression d'un souvenir ou
--     d'un document réservée à son auteur ou à l'organisateur (comme dans l'interface).
--  4. Retrait d'un membre : il ne peut plus revenir avec un lien d'invitation créé avant son retrait.
--     Un nouveau lien, créé ensuite par l'organisateur, reste utilisable (réinvitation volontaire).

begin;

-- 1. Profils ------------------------------------------------------------------------------------

-- Vrai pour soi-même et pour toute personne avec qui l'on partage au moins un voyage.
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
revoke all on function public.is_trip_co_member(uuid) from public, anon;
grant execute on function public.is_trip_co_member(uuid) to authenticated;

drop policy if exists "Profiles are readable by authenticated users" on public.profiles;
drop policy if exists "Profiles are readable by trip co-members" on public.profiles;
create policy "Profiles are readable by trip co-members" on public.profiles
for select to authenticated using (
  id = (select auth.uid()) or public.is_trip_co_member(id)
);

-- 2. Membres ------------------------------------------------------------------------------------

drop policy if exists "Trip admins can add members" on public.trip_members;
drop policy if exists "Trip admins can add trip members" on public.trip_members;
drop policy if exists "Trip admins can update members" on public.trip_members;
drop policy if exists "Trip admins can update trip members" on public.trip_members;
drop policy if exists "Trip admins can remove members" on public.trip_members;
drop policy if exists "Trip admins can remove trip members" on public.trip_members;
revoke insert, update, delete on public.trip_members from public, anon, authenticated;
grant select on public.trip_members to authenticated;

-- 3. Journal, dépenses, documents ---------------------------------------------------------------

drop policy if exists "Writers can update journal posts" on public.journal_posts;
create policy "Writers can update journal posts" on public.journal_posts
for update to authenticated using (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
) with check (
  (select public.can_write_trip(trip_id)) and user_id = (select auth.uid())
);
drop policy if exists "Writers can delete journal posts" on public.journal_posts;
create policy "Writers can delete journal posts" on public.journal_posts
for delete to authenticated using (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);

drop policy if exists "Writers can update expenses" on public.expenses;
create policy "Writers can update expenses" on public.expenses
for update to authenticated using (
  (select public.can_write_trip(trip_id)) and payer_id = (select auth.uid())
) with check (
  (select public.can_write_trip(trip_id)) and payer_id = (select auth.uid())
  and (reimbursed_to is null or (select public.is_trip_member(trip_id)))
);

drop policy if exists "Writers can delete documents" on public.documents;
create policy "Writers can delete documents" on public.documents
for delete to authenticated using (
  (select public.can_write_trip(trip_id))
  and (user_id = (select auth.uid()) or (select public.is_trip_owner(trip_id)))
);

-- 4. Retrait définitif d'un membre --------------------------------------------------------------

-- Journal des retraits : lu et écrit uniquement par les fonctions ci-dessous (aucun accès client).
create table if not exists public.trip_member_removals (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  removed_at timestamptz not null default now(),
  removed_by uuid references public.profiles (id) on delete set null,
  primary key (trip_id, user_id)
);
alter table public.trip_member_removals enable row level security;
revoke all on public.trip_member_removals from public, anon, authenticated;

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

revoke all on function public.accept_trip_invitation(text) from public, anon;
revoke all on function public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.accept_trip_invitation(text) to authenticated;
grant execute on function public.remove_trip_member(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
