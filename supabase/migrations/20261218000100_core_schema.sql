-- HSE Career Hunter: core schema (Phase 1)
-- All user-owned tables carry user_id and are protected by RLS (see 20261218000200_rls.sql).

create extension if not exists pgcrypto;

-- Shared trigger to keep updated_at current
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  phone text,
  country text,
  city text,
  nationality text,                       -- NULL = not stated (never assumed)
  headline text,
  current_position text,
  organisation text,
  professional_summary text,
  portfolio_url text,
  linkedin_url text,
  total_experience_years numeric(4,1),    -- NULL = not established by CV
  sectors text[] not null default '{}',
  experience_areas text[] not null default '{}',
  education jsonb not null default '[]'::jsonb,
  certifications jsonb not null default '[]'::jsonb,
  skills jsonb not null default '[]'::jsonb,
  experience jsonb not null default '[]'::jsonb,
  work_authorisation jsonb not null default '[]'::jsonb,
  profile_verified boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_education_is_array check (jsonb_typeof(education) = 'array'),
  constraint profiles_certifications_is_array check (jsonb_typeof(certifications) = 'array'),
  constraint profiles_skills_is_array check (jsonb_typeof(skills) = 'array'),
  constraint profiles_experience_is_array check (jsonb_typeof(experience) = 'array'),
  constraint profiles_experience_years_range check (total_experience_years is null or total_experience_years between 0 and 60)
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- candidate_documents: CV versions stored in the private "cv-documents" bucket
-- ---------------------------------------------------------------------------
create table public.candidate_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  file_name text not null,
  storage_path text not null,
  mime_type text,
  file_size integer,
  document_type text not null default 'hse_engineer',
  version_label text,
  parsed_content jsonb,
  parse_status text not null default 'pending',
  parse_error text,
  verified boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint candidate_documents_type_check check (document_type in
    ('hse_engineer','environmental_sustainability','hse_compliance','international_hse','other')),
  constraint candidate_documents_parse_status_check check (parse_status in ('pending','parsed','failed','unsupported')),
  constraint candidate_documents_size_check check (file_size is null or file_size between 1 and 10485760),
  constraint candidate_documents_path_unique unique (storage_path)
);
create index candidate_documents_user_idx on public.candidate_documents (user_id, created_at desc);
create unique index candidate_documents_one_default on public.candidate_documents (user_id) where is_default;
create trigger candidate_documents_updated_at before update on public.candidate_documents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- job_sources
-- configuration must never contain credentials; keys live in server env vars.
-- ---------------------------------------------------------------------------
create table public.job_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider_name text not null,
  display_name text not null,
  source_type text not null,
  enabled boolean not null default true,
  configuration jsonb not null default '{}'::jsonb,
  last_success_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  constraint job_sources_type_check check (source_type in ('api','ats','rss','career_page','manual','saved_search')),
  constraint job_sources_no_secrets check (
    not (configuration ?| array['api_key','app_key','apikey','secret','password','token','access_token','refresh_token'])
  ),
  constraint job_sources_user_provider_unique unique (user_id, provider_name, display_name)
);
create index job_sources_user_idx on public.job_sources (user_id);

-- ---------------------------------------------------------------------------
-- search_queries
-- ---------------------------------------------------------------------------
create table public.search_queries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text,
  keywords text[] not null default '{}',
  countries text[] not null default '{}',
  excluded_keywords text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create index search_queries_user_idx on public.search_queries (user_id);

-- ---------------------------------------------------------------------------
-- jobs
-- job_url is required except for vacancies typed/pasted from a social post
-- with no link (source_kind = 'manual_post').
-- ---------------------------------------------------------------------------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_id uuid references public.job_sources (id) on delete set null,
  source_name text not null,
  source_kind text not null default 'api',
  source_job_id text,
  title text not null,
  company text,
  description text,
  location text,
  country text,
  city text,
  job_url text,
  canonical_url text,
  posted_at timestamptz,
  source_updated_at timestamptz,
  discovered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  deadline_at timestamptz,
  employment_type text,
  salary_min numeric,
  salary_max numeric,
  salary_currency text,
  salary_text text,
  work_arrangement text,
  relocation text,
  accommodation text,
  rotation text,
  visa_sponsorship text,
  nationality_restrictions text,
  application_method text,
  application_email text,
  poster_name text,
  poster_profile_url text,
  required_experience text,
  required_experience_years numeric(4,1),
  required_education text,
  required_certifications text[] not null default '{}',
  required_skills text[] not null default '{}',
  raw_data jsonb,
  content_hash text,
  status text not null default 'active',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  constraint jobs_source_kind_check check (source_kind in ('api','ats','rss','career_page','manual_link','manual_post')),
  constraint jobs_status_check check (status in ('active','closed','expired','archived')),
  constraint jobs_work_arrangement_check check (work_arrangement is null or work_arrangement in ('remote','hybrid','onsite','unknown')),
  constraint jobs_url_required check (job_url is not null or source_kind = 'manual_post'),
  constraint jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max)
);
create unique index jobs_source_job_unique on public.jobs (user_id, source_name, source_job_id) where source_job_id is not null;
create unique index jobs_canonical_url_unique on public.jobs (user_id, canonical_url) where canonical_url is not null;
create unique index jobs_content_hash_unique on public.jobs (user_id, content_hash) where content_hash is not null;
create index jobs_user_discovered_idx on public.jobs (user_id, discovered_at desc);
create index jobs_user_posted_idx on public.jobs (user_id, posted_at desc);
create index jobs_user_country_idx on public.jobs (user_id, country);
create index jobs_user_title_idx on public.jobs (user_id, lower(title));
create index jobs_source_idx on public.jobs (source_id);

-- ---------------------------------------------------------------------------
-- job_matches
-- ---------------------------------------------------------------------------
create table public.job_matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  score integer not null,
  manual_score integer,
  classification text not null,
  eligibility_status text not null,
  matched_skills text[] not null default '{}',
  missing_skills text[] not null default '{}',
  mandatory_requirements jsonb not null default '[]'::jsonb,
  scoring_breakdown jsonb not null default '{}'::jsonb,
  explanation text,
  suggested_cv_type text,
  recommended_action text,
  scoring_version text not null,
  feedback text,
  reviewed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_matches_score_range check (score between 0 and 100),
  constraint job_matches_manual_score_range check (manual_score is null or manual_score between 0 and 100),
  constraint job_matches_classification_check check (classification in ('strong','good','possible','low')),
  constraint job_matches_eligibility_check check (eligibility_status in ('eligible','needs_verification','not_eligible')),
  constraint job_matches_user_job_unique unique (user_id, job_id)
);
create index job_matches_user_score_idx on public.job_matches (user_id, score desc);
create index job_matches_job_idx on public.job_matches (job_id);
create trigger job_matches_updated_at before update on public.job_matches
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- recruiter_contacts
-- Only details that are publicly available and have a source reference.
-- ---------------------------------------------------------------------------
create table public.recruiter_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete cascade,
  recruiter_name text,
  designation text,
  company text,
  email text,
  phone text,
  profile_url text,
  source_url text,
  source_description text not null,
  verification_status text not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint recruiter_contacts_status_check check (verification_status in ('from_job_advert','verified','unverified','invalid')),
  constraint recruiter_contacts_has_detail check (coalesce(recruiter_name, email, phone, profile_url) is not null)
);
create index recruiter_contacts_user_idx on public.recruiter_contacts (user_id, created_at desc);
create index recruiter_contacts_job_idx on public.recruiter_contacts (job_id);
create unique index recruiter_contacts_job_email_unique on public.recruiter_contacts (job_id, lower(email)) where email is not null;

-- ---------------------------------------------------------------------------
-- applications
-- ---------------------------------------------------------------------------
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  status text not null default 'discovered',
  selected_cv_id uuid references public.candidate_documents (id) on delete set null,
  recruiter_contact_id uuid references public.recruiter_contacts (id) on delete set null,
  cover_letter text,
  email_subject text,
  email_body text,
  recruiter_message text,
  applied_at timestamptz,
  follow_up_at timestamptz,
  outcome text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_status_check check (status in ('discovered','under_review','shortlisted','draft_prepared',
    'awaiting_approval','applied','interview','assessment','rejected','offer','withdrawn','expired')),
  constraint applications_applied_needs_date check (status <> 'applied' or applied_at is not null),
  constraint applications_user_job_unique unique (user_id, job_id)
);
create index applications_user_status_idx on public.applications (user_id, status);
create trigger applications_updated_at before update on public.applications
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- email_drafts (Gmail drafts only; the app never sends email)
-- ---------------------------------------------------------------------------
create table public.email_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  application_id uuid not null references public.applications (id) on delete cascade,
  gmail_draft_id text,
  recipient text,
  subject text,
  draft_status text not null default 'pending',
  error text,
  created_at timestamptz not null default now(),
  constraint email_drafts_status_check check (draft_status in ('pending','created','failed','deleted')),
  constraint email_drafts_gmail_unique unique (user_id, gmail_draft_id)
);
create index email_drafts_application_idx on public.email_drafts (application_id);

-- ---------------------------------------------------------------------------
-- monitoring_runs
-- ---------------------------------------------------------------------------
create table public.monitoring_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  trigger text not null default 'scheduled',
  idempotency_key text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null default 'running',
  jobs_found integer not null default 0,
  new_jobs integer not null default 0,
  duplicates integer not null default 0,
  errors jsonb not null default '[]'::jsonb,
  source_results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint monitoring_runs_status_check check (status in ('running','succeeded','partial','failed','skipped')),
  constraint monitoring_runs_trigger_check check (trigger in ('scheduled','manual')),
  constraint monitoring_runs_idempotency_unique unique (user_id, idempotency_key)
);
create index monitoring_runs_user_started_idx on public.monitoring_runs (user_id, started_at desc);

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  message text,
  notification_type text not null,
  related_job_id uuid references public.jobs (id) on delete cascade,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_dedupe_unique unique (user_id, dedupe_key)
);
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;

-- ---------------------------------------------------------------------------
-- user_preferences
-- ---------------------------------------------------------------------------
create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  monitoring_interval_minutes integer not null default 30,
  preferred_countries text[] not null default array[
    'Saudi Arabia','United Arab Emirates','Qatar','Oman','Bahrain','Kuwait','Pakistan',
    'United Kingdom','Australia','New Zealand'],
  excluded_countries text[] not null default '{}',
  minimum_match_score integer not null default 70,
  show_below_minimum boolean not null default false,
  email_notifications boolean not null default false,
  gmail_connected boolean not null default false,
  automation_mode text not null default 'draft_only',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_preferences_min_score_range check (minimum_match_score between 0 and 100),
  constraint user_preferences_interval_check check (monitoring_interval_minutes between 15 and 1440),
  constraint user_preferences_mode_check check (automation_mode in ('draft_only'))
);
create trigger user_preferences_updated_at before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- New auth user -> profile + preferences rows
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
