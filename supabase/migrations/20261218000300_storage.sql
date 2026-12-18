-- HSE Career Hunter: private CV storage (Phase 1)
-- Files live at cv-documents/<user_id>/<uuid>-<file name>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cv-documents', 'cv-documents', false, 10485760,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy cv_documents_select_own on storage.objects for select to authenticated
  using (bucket_id = 'cv-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cv_documents_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'cv-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cv_documents_update_own on storage.objects for update to authenticated
  using (bucket_id = 'cv-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'cv-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cv_documents_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'cv-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
