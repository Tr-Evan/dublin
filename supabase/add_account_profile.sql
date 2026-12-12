-- HeyHans : page « Mon compte » (photo de profil, nom affiché, préférences).
-- Bloc idempotent, à coller tel quel dans le SQL Editor Supabase (déjà intégré à schema.sql).
-- L'e-mail et le mot de passe sont gérés par Supabase Auth : aucune colonne nécessaire.

begin;

alter table public.profiles
  add column if not exists avatar_path text,
  add column if not exists preferences jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_account_check' and conrelid = 'public.profiles'::regclass) then
    -- `not valid` : s'applique aux nouvelles écritures sans bloquer sur d'anciens profils.
    alter table public.profiles add constraint profiles_account_check check (
      (display_name is null or char_length(btrim(display_name)) between 1 and 80)
      and (avatar_path is null or (avatar_path like id::text || '/%' and char_length(avatar_path) <= 300))
      and jsonb_typeof(preferences) = 'object'
    ) not valid;
  end if;
end;
$$;

-- Chacun ne modifie que son propre profil (policy « Users can update their own profile »).
grant update (display_name, avatar_path, preferences) on public.profiles to authenticated;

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
revoke all on function public.can_view_avatar(text) from public, anon;
grant execute on function public.can_view_avatar(text) to authenticated;

-- Bucket privé : lecture par URL signée uniquement. 2 Mo, images seulement.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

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

notify pgrst, 'reload schema';

commit;
