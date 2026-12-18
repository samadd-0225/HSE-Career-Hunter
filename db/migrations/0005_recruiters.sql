-- Phase 5: recruiter and employer contact discovery.

-- The employer's own recruitment page for a job (its ATS board or career
-- page), and when the job's text was last scanned for contact details.
alter table public.jobs add column employer_careers_url text;
alter table public.jobs add column contacts_checked_at timestamptz;

-- What kind of contact this is, so the page can tell a named recruiter from
-- an employer's general recruitment address.
alter table public.recruiter_contacts add column contact_kind text not null default 'recruiter';
alter table public.recruiter_contacts add constraint recruiter_contacts_kind_check
  check (contact_kind in ('recruiter', 'job_poster', 'employer_recruitment'));

-- One row per distinct detail set for a job (phone-only and profile-only rows included).
create unique index recruiter_contacts_job_detail_unique on public.recruiter_contacts (
  job_id,
  coalesce(lower(email), ''),
  coalesce(regexp_replace(phone, '\D', '', 'g'), ''),
  coalesce(profile_url, '')
);

create index jobs_contacts_unchecked_idx on public.jobs (user_id) where contacts_checked_at is null;
