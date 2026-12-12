-- Read-only inspection for trip creation/RLS failures.
-- auth.uid() and JWT claims are normally NULL in the SQL Editor because it
-- does not execute with the browser user's access token.
select
  current_user as database_role,
  auth.uid() as auth_uid,
  current_setting('request.jwt.claim.sub', true) as jwt_subject,
  current_setting('request.jwt.claim.role', true) as jwt_role;

select
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('trips', 'trip_members')
order by tablename, cmd, policyname;

select
  table_name,
  privilege_type,
  grantee
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('trips', 'trip_members')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

select
  table_name,
  column_name,
  privilege_type,
  grantee
from information_schema.column_privileges
where table_schema = 'public'
  and table_name in ('trips', 'trip_members')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, column_name, grantee, privilege_type;

select
  relation.relname as table_name,
  relation.relrowsecurity as rls_enabled,
  relation.relforcerowsecurity as rls_forced,
  trg.tgname as trigger_name,
  pg_get_triggerdef(trg.oid) as trigger_definition,
  fn.proname as trigger_function,
  pg_get_functiondef(fn.oid) as function_definition
from pg_class as relation
join pg_namespace as ns on ns.oid = relation.relnamespace
left join pg_trigger as trg
  on trg.tgrelid = relation.oid
  and not trg.tgisinternal
left join pg_proc as fn on fn.oid = trg.tgfoid
where ns.nspname = 'public'
  and relation.relname in ('trips', 'trip_members')
order by relation.relname, trg.tgname;

select
  fn.oid::regprocedure as function_name,
  fn.prosecdef as security_definer,
  pg_get_functiondef(fn.oid) as function_definition
from pg_proc as fn
join pg_namespace as ns on ns.oid = fn.pronamespace
where ns.nspname = 'public'
  and fn.proname in (
    'is_trip_member',
    'can_write_trip',
    'is_trip_owner',
    'add_trip_creator_as_admin',
    'set_trip_creator'
  )
order by fn.proname;
