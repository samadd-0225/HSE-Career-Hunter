-- HSE Career Hunter on Neon: roles and the per-request user context.
-- The app connects as the database owner. For every signed-in request it runs
--   begin; set local role app_user; select set_config('app.user_id', '<uuid>', true); ...; commit;
-- so the Row Level Security policies below apply exactly as before.
-- Users themselves live in Neon Auth's neon_auth."user" table.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end $$;
-- The owner must be able to SET ROLE app_user. Postgres 16+ needs SET TRUE
-- spelled out because a CREATEROLE user's automatic grant has SET FALSE.
do $$ begin
  if current_setting('server_version_num')::int >= 160000 then
    execute format('grant app_user to %I with set true, inherit false', current_user);
  else
    execute format('grant app_user to %I', current_user);
  end if;
end $$;

create schema if not exists app;
grant usage on schema app to app_user;

create or replace function app.current_user_id() returns uuid
language sql stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;
grant execute on function app.current_user_id() to app_user;

grant usage on schema public to app_user;
alter default privileges in schema public grant select, insert, update, delete on tables to app_user;
alter default privileges in schema public grant usage, select on sequences to app_user;
