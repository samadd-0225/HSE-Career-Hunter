-- Owner's job filters: hide jobs not open to their nationality/region, and
-- (optionally) jobs that give no email address to apply to.
alter table public.user_preferences add column hide_restricted_jobs boolean not null default true;
alter table public.user_preferences add column only_jobs_with_email boolean not null default true;

-- Job titles the owner never wants to see (case-insensitive "contains").
alter table public.user_preferences add column excluded_title_terms text[] not null default '{}';

-- Owner's request (2026-12-18): no HSE manager roles, and nothing in the UK (London/England).
update public.user_preferences
set excluded_title_terms = array['HSE Manager','EHS Manager','QHSE Manager','HSSE Manager','HSEQ Manager','SHE Manager','Safety Manager','Health and Safety Manager','Health & Safety Manager','Manager - HSE','Manager, HSE'],
    preferred_countries = array_remove(preferred_countries, 'United Kingdom'),
    excluded_countries = case when 'United Kingdom' = any(excluded_countries) then excluded_countries else array_append(excluded_countries, 'United Kingdom') end;

-- Stop searching UK job boards for them.
update public.job_sources set enabled = false
where provider_name = 'adzuna' and lower(configuration->>'country') = 'gb';
