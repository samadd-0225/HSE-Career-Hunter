-- Only recent vacancies: the app fetches and shows jobs posted within this many days.
alter table public.user_preferences add column max_job_age_days integer not null default 15;
alter table public.user_preferences add constraint user_preferences_max_age_check check (max_job_age_days between 1 and 60);
