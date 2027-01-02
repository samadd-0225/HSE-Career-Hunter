-- Owner's request (2027-01-02): add Indonesia, Malaysia and Singapore as target countries.
-- They go after the first three (the focus countries); the rest keep their order.
update public.user_preferences
set preferred_countries = (
  select coalesce(array_agg(c order by n), '{}')
  from (
    select c, n::numeric as n from unnest(preferred_countries) with ordinality as t(c, n)
    union all
    select c, 3 + n * 0.1 from unnest(array['Indonesia', 'Malaysia', 'Singapore']) with ordinality as a(c, n)
    where c <> all (preferred_countries)
  ) as merged
);
alter table public.user_preferences alter column preferred_countries set default
  array['Saudi Arabia','United Arab Emirates','Qatar','Oman','Bahrain','Kuwait','Pakistan','Indonesia','Malaysia','Singapore','United Kingdom','Australia','New Zealand'];

-- Worldwide employers and agencies already in the list keep jobs from the new countries too.
-- Their pages are read again: jobs there were skipped before.
update public.job_sources
set configuration = jsonb_set(configuration, '{countries}', (configuration->'countries') || '["Indonesia", "Malaysia", "Singapore"]'::jsonb),
    last_result = case when provider_name = 'career_site' then last_result - 'state' else last_result end
where configuration->'countries' @> '["Saudi Arabia", "Pakistan", "Australia"]'::jsonb
  and not configuration->'countries' ? 'Indonesia';
