-- Phase 3: scheduled monitoring.

alter table public.user_preferences add column monitoring_enabled boolean not null default true;

-- The 30-minute slot a scheduled run was planned for. GitHub can start runs
-- late, so the Monitoring Centre shows planned and actual times side by side.
alter table public.monitoring_runs add column scheduled_for timestamptz;

-- Request accounting for the scheduled collector, which runs with the
-- service role (no signed-in user) and passes the user explicitly.
create or replace function public.reserve_provider_request_for(p_user uuid, p_bucket text, p_limit integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_user is null then
    raise exception 'user required';
  end if;
  if p_limit is null or p_limit < 1 then
    return false;
  end if;
  insert into public.provider_usage (user_id, bucket, usage_date, requests)
  values (p_user, p_bucket, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, bucket, usage_date) do update
    set requests = public.provider_usage.requests + 1, updated_at = now()
    where public.provider_usage.requests < p_limit
  returning requests into v_count;
  return v_count is not null;
end;
$$;

revoke all on function public.reserve_provider_request_for(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_provider_request_for(uuid, text, integer) to service_role;
