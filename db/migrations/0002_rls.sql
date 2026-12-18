-- HSE Career Hunter: Row Level Security (Phase 1)
-- Every user-owned table is locked to its owner. Cross-table references are
-- checked too, so a user cannot attach their rows to another user's records.

-- Helper: does the referenced row belong to the current user?
create or replace function public.owns_job(p_job_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_job_id is null or exists (select 1 from public.jobs j where j.id = p_job_id and j.user_id = (select app.current_user_id()));
$$;
create or replace function public.owns_source(p_source_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_source_id is null or exists (select 1 from public.job_sources s where s.id = p_source_id and s.user_id = (select app.current_user_id()));
$$;
create or replace function public.owns_document(p_doc_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_doc_id is null or exists (select 1 from public.candidate_documents d where d.id = p_doc_id and d.user_id = (select app.current_user_id()));
$$;
create or replace function public.owns_application(p_app_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_app_id is null or exists (select 1 from public.applications a where a.id = p_app_id and a.user_id = (select app.current_user_id()));
$$;
create or replace function public.owns_contact(p_contact_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_contact_id is null or exists (select 1 from public.recruiter_contacts c where c.id = p_contact_id and c.user_id = (select app.current_user_id()));
$$;

revoke all on function public.owns_job(uuid), public.owns_source(uuid), public.owns_document(uuid),
  public.owns_application(uuid), public.owns_contact(uuid) from public;
grant execute on function public.owns_job(uuid), public.owns_source(uuid), public.owns_document(uuid),
  public.owns_application(uuid), public.owns_contact(uuid) to app_user;

-- Enable RLS everywhere
alter table public.profiles            enable row level security;
alter table public.candidate_documents enable row level security;
alter table public.job_sources         enable row level security;
alter table public.search_queries      enable row level security;
alter table public.jobs                enable row level security;
alter table public.job_matches         enable row level security;
alter table public.recruiter_contacts  enable row level security;
alter table public.applications        enable row level security;
alter table public.email_drafts        enable row level security;
alter table public.monitoring_runs     enable row level security;
alter table public.notifications       enable row level security;
alter table public.user_preferences    enable row level security;

-- profiles (created by the app on first sign-in; no deletes)
create policy profiles_select_own on public.profiles for select to app_user
  using (id = (select app.current_user_id()));
create policy profiles_insert_own on public.profiles for insert to app_user
  with check (id = (select app.current_user_id()));
create policy profiles_update_own on public.profiles for update to app_user
  using (id = (select app.current_user_id())) with check (id = (select app.current_user_id()));

-- user_preferences
create policy prefs_select_own on public.user_preferences for select to app_user
  using (user_id = (select app.current_user_id()));
create policy prefs_insert_own on public.user_preferences for insert to app_user
  with check (user_id = (select app.current_user_id()));
create policy prefs_update_own on public.user_preferences for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()));

-- Simple owner-only tables
do $$
declare t text;
begin
  foreach t in array array['candidate_documents','job_sources','search_queries','monitoring_runs','notifications']
  loop
    execute format('create policy %1$s_select_own on public.%1$s for select to app_user using (user_id = (select app.current_user_id()))', t);
    execute format('create policy %1$s_insert_own on public.%1$s for insert to app_user with check (user_id = (select app.current_user_id()))', t);
    execute format('create policy %1$s_update_own on public.%1$s for update to app_user using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()))', t);
    execute format('create policy %1$s_delete_own on public.%1$s for delete to app_user using (user_id = (select app.current_user_id()))', t);
  end loop;
end $$;

-- jobs (source must be the user's own)
create policy jobs_select_own on public.jobs for select to app_user
  using (user_id = (select app.current_user_id()));
create policy jobs_insert_own on public.jobs for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_source(source_id));
create policy jobs_update_own on public.jobs for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()) and public.owns_source(source_id));
create policy jobs_delete_own on public.jobs for delete to app_user
  using (user_id = (select app.current_user_id()));

-- job_matches
create policy job_matches_select_own on public.job_matches for select to app_user
  using (user_id = (select app.current_user_id()));
create policy job_matches_insert_own on public.job_matches for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_job(job_id));
create policy job_matches_update_own on public.job_matches for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()) and public.owns_job(job_id));
create policy job_matches_delete_own on public.job_matches for delete to app_user
  using (user_id = (select app.current_user_id()));

-- recruiter_contacts
create policy recruiter_contacts_select_own on public.recruiter_contacts for select to app_user
  using (user_id = (select app.current_user_id()));
create policy recruiter_contacts_insert_own on public.recruiter_contacts for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_job(job_id));
create policy recruiter_contacts_update_own on public.recruiter_contacts for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()) and public.owns_job(job_id));
create policy recruiter_contacts_delete_own on public.recruiter_contacts for delete to app_user
  using (user_id = (select app.current_user_id()));

-- applications
create policy applications_select_own on public.applications for select to app_user
  using (user_id = (select app.current_user_id()));
create policy applications_insert_own on public.applications for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_job(job_id)
    and public.owns_document(selected_cv_id) and public.owns_contact(recruiter_contact_id));
create policy applications_update_own on public.applications for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()) and public.owns_job(job_id)
    and public.owns_document(selected_cv_id) and public.owns_contact(recruiter_contact_id));
create policy applications_delete_own on public.applications for delete to app_user
  using (user_id = (select app.current_user_id()));

-- email_drafts
create policy email_drafts_select_own on public.email_drafts for select to app_user
  using (user_id = (select app.current_user_id()));
create policy email_drafts_insert_own on public.email_drafts for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_application(application_id));
create policy email_drafts_update_own on public.email_drafts for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()) and public.owns_application(application_id));
create policy email_drafts_delete_own on public.email_drafts for delete to app_user
  using (user_id = (select app.current_user_id()));

