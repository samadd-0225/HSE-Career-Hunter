-- Phase 8: application history.
-- Every status change, detail edit and Gmail draft is recorded automatically
-- by triggers, so the history can't drift from the data.

create table public.application_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  application_id uuid not null references public.applications (id) on delete cascade,
  event_type text not null,
  from_status text,
  to_status text,
  detail text,
  created_at timestamptz not null default now(),
  constraint application_events_type_check check (event_type in ('created','status_changed','follow_up_set','notes_updated','outcome_updated','gmail_draft_created'))
);
create index application_events_app_idx on public.application_events (application_id, created_at desc);

alter table public.application_events enable row level security;
create policy application_events_select_own on public.application_events for select to app_user
  using (user_id = (select app.current_user_id()));
create policy application_events_insert_own on public.application_events for insert to app_user
  with check (user_id = (select app.current_user_id()) and public.owns_application(application_id));
create policy application_events_delete_own on public.application_events for delete to app_user
  using (user_id = (select app.current_user_id()));

create or replace function public.log_application_change() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into public.application_events (user_id, application_id, event_type, to_status)
    values (new.user_id, new.id, 'created', new.status);
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.application_events (user_id, application_id, event_type, from_status, to_status, detail)
    values (new.user_id, new.id, 'status_changed', old.status, new.status,
            case when new.status = 'applied' and new.applied_at is not null then 'Applied on ' || to_char(new.applied_at at time zone 'UTC', 'YYYY-MM-DD') end);
  end if;
  if new.follow_up_at is distinct from old.follow_up_at then
    insert into public.application_events (user_id, application_id, event_type, detail)
    values (new.user_id, new.id, 'follow_up_set',
            case when new.follow_up_at is null then 'Follow-up date removed' else 'Follow up on ' || to_char(new.follow_up_at at time zone 'UTC', 'YYYY-MM-DD') end);
  end if;
  if new.notes is distinct from old.notes then
    insert into public.application_events (user_id, application_id, event_type) values (new.user_id, new.id, 'notes_updated');
  end if;
  if new.outcome is distinct from old.outcome then
    insert into public.application_events (user_id, application_id, event_type, detail) values (new.user_id, new.id, 'outcome_updated', left(new.outcome, 200));
  end if;
  return new;
end $$;

create trigger applications_log_insert after insert on public.applications
  for each row execute function public.log_application_change();
create trigger applications_log_update after update on public.applications
  for each row execute function public.log_application_change();

create or replace function public.log_draft_created() returns trigger
language plpgsql as $$
begin
  if new.draft_status = 'created' and (tg_op = 'INSERT' or old.draft_status is distinct from 'created') then
    insert into public.application_events (user_id, application_id, event_type, detail)
    values (new.user_id, new.application_id, 'gmail_draft_created', coalesce('To ' || new.recipient, 'No recipient'));
  end if;
  return new;
end $$;

create trigger email_drafts_log after insert or update on public.email_drafts
  for each row execute function public.log_draft_created();

-- Fast lookups for reminders.
create index applications_follow_up_idx on public.applications (user_id, follow_up_at) where follow_up_at is not null;
