-- ============================================================================
-- Storage buckets + policies.
-- Objects are namespaced by user id as the first path segment
-- (e.g. "{owner_id}/{file_id}/v1.xlsx"), so a per-user policy checks the
-- leading folder. Buckets are private; the backend mints signed URLs.
-- ============================================================================

insert into storage.buckets (id, name, public)
values
  ('source-files',  'source-files',  false),
  ('presentations', 'presentations', false),
  ('templates',     'templates',     false)
on conflict (id) do nothing;

-- Owner-only access to source-files + presentations (first folder = user id).
do $$
declare b text;
begin
  foreach b in array array['source-files', 'presentations'] loop
    execute format($f$
      create policy "%1$s_owner_rw" on storage.objects
        for all to authenticated
        using (bucket_id = '%1$s' and (storage.foldername(name))[1] = auth.uid()::text)
        with check (bucket_id = '%1$s' and (storage.foldername(name))[1] = auth.uid()::text);
    $f$, b);
  end loop;
end $$;

-- templates: authenticated users can read (system + shared); write is
-- performed server-side with the service_role key (bypasses RLS).
create policy "templates_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'templates');
