-- Owner's request (2026-12-28): focus on Saudi Arabia, Pakistan and Australia.
update public.user_preferences
set preferred_countries = array['Saudi Arabia', 'Pakistan', 'Australia'] || coalesce(
  (select array_agg(c order by n) from unnest(preferred_countries) with ordinality as t(c, n) where c not in ('Saudi Arabia', 'Pakistan', 'Australia')),
  '{}'
);

-- Most genuine adverts give no email (you apply on the website), so jobs
-- without one are shown again, each marked with how to apply.
-- The switch stays in Settings.
update public.user_preferences set only_jobs_with_email = false;
alter table public.user_preferences alter column only_jobs_with_email set default false;

-- Career sites whose pages were opened before the app could read their format
-- (SAP SuccessFactors) are read again from the start.
update public.job_sources set last_result = last_result - 'state' where provider_name = 'career_site' and last_result ? 'state';

-- Jobs known only by their title were scored as if the rest matched.
update public.job_matches m
set score = 70, classification = 'good', updated_at = now()
from public.jobs j
where j.id = m.job_id and m.score > 70 and length(btrim(coalesce(j.description, ''))) < 80;

-- "New South Wales" was read as Wales (United Kingdom) and hidden.
update public.jobs set country = 'Australia' where country = 'United Kingdom' and location ilike '%new south wales%';
