-- Repair invitation RPCs and refresh PostgREST's function schema cache.
-- Run as the project owner in the Supabase SQL Editor.
begin;

create extension if not exists pgcrypto with schema extensions;

alter table public.trip_invitations
  add column if not exists id uuid;
update public.trip_invitations
set id = gen_random_uuid()
where id is null;
alter table public.trip_invitations
  alter column id set default gen_random_uuid(),
  alter column id set not null;
create unique index if not exists trip_invitations_id_key
  on public.trip_invitations (id);

drop function if exists public.create_trip_invitation(uuid, text);
create function public.create_trip_invitation(p_trip_id uuid, p_role text)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_id uuid;
  v_token text;
  v_expires_at timestamptz := pg_catalog.now() + interval '30 days';
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication is required';
  end if;
  if p_role is null or p_role not in ('traveler', 'relative') then
    raise exception 'Invitation role must be traveler or relative';
  end if;
  if not exists (
    select 1
    from public.trip_members as members
    where members.trip_id = p_trip_id
      and members.user_id = (select auth.uid())
      and members.role = 'admin'
  ) then
    raise exception 'Only trip admins can create invitations';
  end if;

  v_token := replace(gen_random_uuid()::text, '-', '')
    || replace(gen_random_uuid()::text, '-', '');

  insert into public.trip_invitations (
    token_hash, trip_id, role, created_by, expires_at
  )
  values (
    digest(v_token, 'sha256'),
    p_trip_id,
    p_role,
    (select auth.uid()),
    v_expires_at
  )
  returning trip_invitations.id into v_id;

  return query select v_id, v_token, v_expires_at;
end;
$$;

drop function if exists public.list_trip_invitations(uuid);
create function public.list_trip_invitations(p_trip_id uuid)
returns table (id uuid, role text, created_at timestamptz, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication is required';
  end if;
  if not exists (
    select 1
    from public.trip_members as members
    where members.trip_id = p_trip_id
      and members.user_id = (select auth.uid())
      and members.role = 'admin'
  ) then
    raise exception 'Only trip admins can view invitations';
  end if;

  return query
  select invitation.id, invitation.role, invitation.created_at, invitation.expires_at
  from public.trip_invitations as invitation
  where invitation.trip_id = p_trip_id
    and invitation.revoked_at is null
    and invitation.expires_at > pg_catalog.now()
  order by invitation.created_at desc;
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
  if (select auth.uid()) is null then
    raise exception 'Authentication is required';
  end if;
  if not exists (
    select 1
    from public.trip_members as members
    where members.trip_id = p_trip_id
      and members.user_id = (select auth.uid())
      and members.role = 'admin'
  ) then
    raise exception 'Only trip admins can revoke invitations';
  end if;

  update public.trip_invitations as invitation
  set revoked_at = pg_catalog.now()
  where invitation.id = p_invitation_id
    and invitation.trip_id = p_trip_id
    and invitation.revoked_at is null
    and invitation.expires_at > pg_catalog.now();
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Invitation is no longer active';
  end if;
  return true;
end;
$$;

revoke all on function public.create_trip_invitation(uuid, text) from public, anon;
revoke all on function public.list_trip_invitations(uuid) from public, anon;
revoke all on function public.revoke_trip_invitation(uuid, uuid) from public, anon;
grant execute on function public.create_trip_invitation(uuid, text) to authenticated;
grant execute on function public.list_trip_invitations(uuid) to authenticated;
grant execute on function public.revoke_trip_invitation(uuid, uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
