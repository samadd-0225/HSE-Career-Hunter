-- Phase 2: job sources, provenance and daily request accounting.

-- Where a job has been seen. One vacancy found on Jooble and on the
-- company's Greenhouse board keeps both entries.
alter table public.jobs add column sources jsonb not null default '[]'::jsonb;
alter table public.jobs add constraint jobs_sources_is_array check (jsonb_typeof(sources) = 'array');

alter table public.job_sources add column last_checked_at timestamptz;
alter table public.job_sources add column last_result jsonb;

-- Daily request accounting per provider bucket (e.g. 'jooble:ae', 'adzuna').
-- Days are UTC because Jooble resets its free quota at midnight UTC.
create table public.provider_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  bucket text not null,
  usage_date date not null,
  requests integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket, usage_date),
  constraint provider_usage_requests_check check (requests >= 0),
  constraint provider_usage_bucket_check check (bucket ~ '^[a-z_]+(:[a-z0-9_-]+)?$')
);

alter table public.provider_usage enable row level security;
revoke all on public.provider_usage from anon;
create policy provider_usage_select on public.provider_usage for select to authenticated
  using (user_id = (select auth.uid()));
create policy provider_usage_insert on public.provider_usage for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy provider_usage_update on public.provider_usage for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Atomically counts one request if the bucket is under its daily limit.
-- Returns false (and counts nothing) once the limit is reached.
create or replace function public.reserve_provider_request(p_bucket text, p_limit integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if p_limit is null or p_limit < 1 then
    return false;
  end if;
  insert into public.provider_usage (user_id, bucket, usage_date, requests)
  values (v_uid, p_bucket, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, bucket, usage_date) do update
    set requests = public.provider_usage.requests + 1, updated_at = now()
    where public.provider_usage.requests < p_limit
  returning requests into v_count;
  return v_count is not null;
end;
$$;

revoke all on function public.reserve_provider_request(text, integer) from public, anon;
grant execute on function public.reserve_provider_request(text, integer) to authenticated;
