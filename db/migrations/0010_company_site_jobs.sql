-- Jobs from a company's own careers site have no email (you apply on the site),
-- so the "only jobs with an email" filter lets them through unless this is off.
alter table public.user_preferences add column show_company_site_jobs boolean not null default true;
