-- RLS checks: two users, each must only see and change their own rows.
\set ON_ERROR_STOP 1
insert into neon_auth."user" (id, email, name) values
  ('11111111-1111-1111-1111-111111111111','a@example.test','User A'),
  ('22222222-2222-2222-2222-222222222222','b@example.test','User B');

-- The app creates profile + preferences on first sign-in, as the user (RLS applies).
set role app_user;
select set_config('app.user_id','11111111-1111-1111-1111-111111111111', false);
insert into public.profiles (id, email, full_name) values ('11111111-1111-1111-1111-111111111111','a@example.test','User A');
insert into public.user_preferences (user_id) values ('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin
    insert into public.profiles (id, email) values ('22222222-2222-2222-2222-222222222222','b@example.test');
    raise exception 'A must not create B''s profile';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('app.user_id','22222222-2222-2222-2222-222222222222', false);
insert into public.profiles (id, email) values ('22222222-2222-2222-2222-222222222222','b@example.test');
insert into public.user_preferences (user_id) values ('22222222-2222-2222-2222-222222222222');
reset role;

do $$ begin
  assert (select count(*) from public.profiles) = 2, 'two profiles';
  assert (select minimum_match_score from public.user_preferences where user_id='11111111-1111-1111-1111-111111111111') = 70, 'default min score 70';
end $$;

set role app_user;
select set_config('app.user_id','11111111-1111-1111-1111-111111111111', false);
insert into public.job_sources (user_id, provider_name, display_name, source_type)
  values ('11111111-1111-1111-1111-111111111111','linkedin_post','LinkedIn post (pasted)','manual');
insert into public.jobs (user_id, source_name, source_kind, title, content_hash)
  values ('11111111-1111-1111-1111-111111111111','linkedin_post','manual_post','HSE Engineer','h1');
insert into public.job_matches (user_id, job_id, score, classification, eligibility_status, scoring_version)
  select user_id, id, 82, 'good', 'eligible', 'test' from public.jobs;

-- switch to user B
select set_config('app.user_id','22222222-2222-2222-2222-222222222222', false);
do $$ begin
  assert (select count(*) from public.jobs) = 0, 'B must not see A jobs';
  assert (select count(*) from public.job_matches) = 0, 'B must not see A matches';
  assert (select count(*) from public.profiles) = 1, 'B sees only own profile';
end $$;

-- B cannot attach a match to A's job
do $$ declare a_job uuid; begin
  reset role;
  select id into a_job from public.jobs limit 1;
  set role app_user;
  begin
    insert into public.job_matches (user_id, job_id, score, classification, eligibility_status, scoring_version)
      values ('22222222-2222-2222-2222-222222222222', a_job, 90, 'strong', 'eligible', 'test');
    raise exception 'cross-user insert should have failed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- B cannot insert rows as A
do $$ begin
  begin
    insert into public.jobs (user_id, source_name, source_kind, title)
      values ('11111111-1111-1111-1111-111111111111','x','manual_post','Fake');
    raise exception 'insert as another user should have failed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- B's update of A's profile affects nothing
update public.profiles set full_name = 'hacked' where id = '11111111-1111-1111-1111-111111111111';
reset role;
do $$ begin
  assert (select full_name from public.profiles where id='11111111-1111-1111-1111-111111111111') = 'User A', 'A profile must be unchanged';
end $$;

-- constraints
do $$ begin
  begin
    insert into public.job_sources (user_id, provider_name, display_name, source_type, configuration)
      values ('11111111-1111-1111-1111-111111111111','jooble','Jooble','api','{"api_key":"x"}');
    raise exception 'secret in configuration should be rejected';
  exception when check_violation then null;
  end;
  begin
    insert into public.jobs (user_id, source_name, source_kind, title)
      values ('11111111-1111-1111-1111-111111111111','jooble','api','No URL');
    raise exception 'api job without url should be rejected';
  exception when check_violation then null;
  end;
  begin
    insert into public.jobs (user_id, source_name, source_kind, title, content_hash)
      values ('11111111-1111-1111-1111-111111111111','linkedin_post','manual_post','HSE Engineer','h1');
    raise exception 'duplicate content hash should be rejected';
  exception when unique_violation then null;
  end;
end $$;

-- No user id set: the app role sees nothing
set role app_user;
select set_config('app.user_id','', false);
do $$ begin
  assert (select count(*) from public.jobs) = 0, 'no user -> no jobs';
  assert (select count(*) from public.profiles) = 0, 'no user -> no profiles';
end $$;
reset role;

-- Phase 2: daily request accounting is atomic, capped and per user
set role app_user;
select set_config('app.user_id','11111111-1111-1111-1111-111111111111', false);
do $$ begin
  assert public.reserve_provider_request('jooble:ae', 2) = true, 'first request allowed';
  assert public.reserve_provider_request('jooble:ae', 2) = true, 'second request allowed';
  assert public.reserve_provider_request('jooble:ae', 2) = false, 'third request refused at limit 2';
  assert (select requests from public.provider_usage where bucket = 'jooble:ae') = 2, 'refused request not counted';
end $$;
select set_config('app.user_id','22222222-2222-2222-2222-222222222222', false);
do $$ begin
  assert (select count(*) from public.provider_usage) = 0, 'B must not see A usage';
  assert public.reserve_provider_request('jooble:ae', 2) = true, 'B has its own counter';
end $$;
select set_config('app.user_id','11111111-1111-1111-1111-111111111111', false);
insert into public.jobs (user_id, source_name, source_kind, title, job_url, sources)
  values ('11111111-1111-1111-1111-111111111111','Greenhouse','ats','HSE Manager','https://example.test/1',
          '[{"source_name":"Greenhouse","source_job_id":"acme:1"}]');
do $$ begin
  begin
    insert into public.jobs (user_id, source_name, source_kind, title, job_url, sources)
      values ('11111111-1111-1111-1111-111111111111','Greenhouse','ats','Bad','https://example.test/2','{}');
    raise exception 'non-array provenance should be rejected';
  exception when check_violation then null;
  end;
end $$;
reset role;
set role app_user;
select set_config('app.user_id','', false);
do $$ begin
  begin
    perform public.reserve_provider_request('jooble:ae', 100);
    raise exception 'no user must not reserve requests';
  exception when raise_exception then
    if sqlerrm not like '%not signed in%' then raise; end if;
  end;
end $$;
reset role;

-- Phase 3: the service-role-only quota function
set role app_user;
select set_config('app.user_id','11111111-1111-1111-1111-111111111111', false);
do $$ begin
  begin
    perform public.reserve_provider_request_for('22222222-2222-2222-2222-222222222222', 'jooble:ae', 100);
    raise exception 'a user must not reserve requests for another user';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
-- the owner (scheduled collector) may reserve for a user
do $$ begin
  assert public.reserve_provider_request_for('22222222-2222-2222-2222-222222222222', 'adzuna', 1) = true, 'service role reserves for a user';
  assert public.reserve_provider_request_for('22222222-2222-2222-2222-222222222222', 'adzuna', 1) = false, 'service role respects the limit';
end $$;
reset role;
do $$ begin
  assert (select monitoring_enabled from public.user_preferences limit 1) = true, 'monitoring on by default';
  insert into public.monitoring_runs (user_id, trigger, idempotency_key, scheduled_for)
    values ('11111111-1111-1111-1111-111111111111','scheduled','scheduled:2026-12-18T10:30:00.000Z','2026-12-18T10:30:00Z');
  begin
    insert into public.monitoring_runs (user_id, trigger, idempotency_key)
      values ('11111111-1111-1111-1111-111111111111','scheduled','scheduled:2026-12-18T10:30:00.000Z');
    raise exception 'the same slot must not run twice';
  exception when unique_violation then null;
  end;
end $$;
select 'ALL RLS TESTS PASSED' as result;
