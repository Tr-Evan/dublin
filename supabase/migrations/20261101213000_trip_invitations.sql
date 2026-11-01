begin;

create extension if not exists pgcrypto;

create table if not exists public.trip_invitations (
  token_hash bytea primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  role text not null check (role in ('traveler', 'relative')),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at),
  check (octet_length(token_hash) = 32)
);

comment on column public.trip_invitations.token_hash is
  'SHA-256 of the random bearer token; the plaintext token is only returned at creation.';

create index if not exists trip_invitations_trip_id_idx
  on public.trip_invitations (trip_id);

alter table public.trip_invitations enable row level security;
revoke all on public.trip_invitations from public, anon, authenticated;

create or replace function public.create_trip_invitation(p_trip_id uuid, p_role text)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_token text;
  v_expires_at timestamptz := now() + interval '30 days';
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
  );

  return query select v_token, v_expires_at;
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
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication is required';
  end if;
  if p_token is null or length(p_token) <> 64 then
    raise exception 'Invitation is invalid or expired';
  end if;

  select invitations.trip_id, invitations.role
    into v_trip_id, v_role
  from public.trip_invitations as invitations
  where invitations.token_hash = digest(p_token, 'sha256')
    and invitations.revoked_at is null
    and invitations.expires_at > now();

  if v_trip_id is null then
    raise exception 'Invitation is invalid or expired';
  end if;

  insert into public.trip_members (trip_id, user_id, role)
  values (v_trip_id, (select auth.uid()), v_role)
  on conflict (trip_id, user_id) do nothing;

  return v_trip_id;
end;
$$;

revoke all on function public.create_trip_invitation(uuid, text) from public, anon;
revoke all on function public.accept_trip_invitation(text) from public, anon;
grant execute on function public.create_trip_invitation(uuid, text) to authenticated;
grant execute on function public.accept_trip_invitation(text) to authenticated;

commit;
