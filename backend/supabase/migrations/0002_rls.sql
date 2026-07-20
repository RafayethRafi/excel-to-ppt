-- ============================================================================
-- Row Level Security — every row is owned by a user (owner_id = auth.uid()).
-- The backend uses the service_role key for privileged writes (which bypasses
-- RLS); these policies protect any direct client access with the anon key.
-- ============================================================================

alter table profiles       enable row level security;
alter table projects       enable row level security;
alter table source_files   enable row level security;
alter table file_versions  enable row level security;
alter table file_changes   enable row level security;
alter table templates       enable row level security;
alter table conversions    enable row level security;
alter table presentations  enable row level security;
alter table slides         enable row level security;
alter table activity_log   enable row level security;

-- profiles: a user sees and edits only their own profile ---------------------
create policy profiles_select_own on profiles
  for select using (auth.uid() = id);
create policy profiles_update_own on profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Generic owner-only policy applied to every owned table --------------------
-- (SELECT / INSERT / UPDATE / DELETE gated on owner_id = auth.uid())
do $$
declare t text;
begin
  foreach t in array array[
    'projects', 'source_files', 'file_versions', 'file_changes',
    'conversions', 'presentations', 'slides', 'activity_log'
  ]
  loop
    execute format(
      'create policy %1$s_owner_all on %1$s for all
         using (owner_id = auth.uid())
         with check (owner_id = auth.uid());', t);
  end loop;
end $$;

-- templates: own templates full access; system templates readable by all -----
create policy templates_owner_all on templates
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy templates_system_read on templates
  for select using (is_system = true);
