-- Phase 7: Gmail drafts (gmail.compose scope only; the app never sends email).

-- One Gmail connection per user. Tokens are encrypted by the app
-- (AES-256-GCM) before they reach the database.
create table public.gmail_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  google_email text,
  refresh_token_enc text not null,
  access_token_enc text,
  access_token_expires_at timestamptz,
  scope text not null,
  connected_at timestamptz not null default now(),
  last_error text,
  updated_at timestamptz not null default now()
);
create trigger gmail_connections_updated_at before update on public.gmail_connections
  for each row execute function public.set_updated_at();

alter table public.gmail_connections enable row level security;
create policy gmail_connections_select_own on public.gmail_connections for select to app_user
  using (user_id = (select app.current_user_id()));
create policy gmail_connections_insert_own on public.gmail_connections for insert to app_user
  with check (user_id = (select app.current_user_id()));
create policy gmail_connections_update_own on public.gmail_connections for update to app_user
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()));
create policy gmail_connections_delete_own on public.gmail_connections for delete to app_user
  using (user_id = (select app.current_user_id()));

-- At most one Gmail draft in progress or created per application, so a
-- double click or a retry can never create two drafts.
create unique index email_drafts_one_live_per_application on public.email_drafts (application_id) where draft_status in ('pending', 'created');

-- Which CV was attached to the draft.
alter table public.email_drafts add column attached_document_id uuid references public.candidate_documents (id) on delete set null;
