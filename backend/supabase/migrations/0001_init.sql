-- ============================================================================
-- xl2pptx — initial schema (Excel/CSV → PowerPoint + change tracking)
-- Postgres / Supabase. Source of truth for the data model; the SQLAlchemy
-- models under src/xl2pptx/db/models mirror these tables.
-- ============================================================================

-- Extensions --------------------------------------------------------------
create extension if not exists "pgcrypto";      -- gen_random_uuid()

-- Enums -------------------------------------------------------------------
do $$ begin
  create type file_type as enum ('xlsx', 'xls', 'csv');
exception when duplicate_object then null; end $$;

do $$ begin
  create type conversion_status as enum ('pending', 'processing', 'completed', 'failed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type change_type as enum ('initial', 'modified', 'structural', 'no_change');
exception when duplicate_object then null; end $$;

do $$ begin
  create type slide_type as enum ('title', 'table', 'chart', 'summary', 'text');
exception when duplicate_object then null; end $$;

-- updated_at trigger helper ----------------------------------------------
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end $$ language plpgsql;

-- ============================================================================
-- profiles — 1:1 with auth.users
-- ============================================================================
create table if not exists profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_profiles_updated before update on profiles
  for each row execute function set_updated_at();

-- Auto-create a profile row whenever a new auth user signs up.
create or replace function handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$ language plpgsql security definer set search_path = public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ============================================================================
-- projects — optional grouping of files
-- ============================================================================
create table if not exists projects (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references profiles (id) on delete cascade,
  name        text not null,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_projects_owner on projects (owner_id);
create trigger trg_projects_updated before update on projects
  for each row execute function set_updated_at();

-- ============================================================================
-- source_files — a logical uploaded spreadsheet (points at its latest version)
-- ============================================================================
create table if not exists source_files (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null references profiles (id) on delete cascade,
  project_id            uuid references projects (id) on delete set null,
  name                  text not null,
  original_filename     text,
  file_type             file_type not null,
  current_version_id    uuid,                       -- FK added after file_versions exists
  latest_version_number int  not null default 0,
  status                text not null default 'active'
                        check (status in ('active', 'archived', 'deleted')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists idx_source_files_owner   on source_files (owner_id);
create index if not exists idx_source_files_project on source_files (project_id);
create trigger trg_source_files_updated before update on source_files
  for each row execute function set_updated_at();

-- ============================================================================
-- file_versions — one physical upload; the change-tracking spine
-- ============================================================================
create table if not exists file_versions (
  id             uuid primary key default gen_random_uuid(),
  file_id        uuid not null references source_files (id) on delete cascade,
  owner_id       uuid not null references profiles (id) on delete cascade,
  version_number int  not null,
  storage_path   text not null,                     -- Supabase Storage object key
  checksum       text,                              -- sha256 of the raw bytes
  size_bytes     bigint,
  sheet_count    int,
  row_count      int,
  column_count   int,
  columns        jsonb,                             -- {sheet: [{name, dtype}, ...]}
  snapshot       jsonb,                             -- bounded parsed snapshot / stats
  created_at     timestamptz not null default now(),
  unique (file_id, version_number)
);
create index if not exists idx_file_versions_file     on file_versions (file_id);
create index if not exists idx_file_versions_checksum on file_versions (checksum);

-- Now wire source_files.current_version_id -> file_versions.id
alter table source_files
  add constraint fk_source_files_current_version
  foreign key (current_version_id) references file_versions (id) on delete set null;

-- Keep source_files.current_version_id + latest_version_number in sync on insert.
create or replace function bump_source_file_on_version() returns trigger as $$
begin
  update source_files
     set current_version_id    = new.id,
         latest_version_number  = greatest(latest_version_number, new.version_number),
         updated_at             = now()
   where id = new.file_id;
  return new;
end $$ language plpgsql;

create trigger trg_bump_source_file after insert on file_versions
  for each row execute function bump_source_file_on_version();

-- ============================================================================
-- file_changes — computed diff between two versions (+ AI summary)
-- ============================================================================
create table if not exists file_changes (
  id               uuid primary key default gen_random_uuid(),
  file_id          uuid not null references source_files (id) on delete cascade,
  owner_id         uuid not null references profiles (id) on delete cascade,
  from_version_id  uuid references file_versions (id) on delete cascade,  -- null = first version
  to_version_id    uuid not null references file_versions (id) on delete cascade,
  change_type      change_type not null,
  rows_added       int not null default 0,
  rows_removed     int not null default 0,
  rows_modified    int not null default 0,
  cells_changed    int not null default 0,
  columns_added    text[],
  columns_removed  text[],
  diff             jsonb,                            -- full structured diff (bounded)
  ai_summary       text,                             -- Claude-written summary
  created_at       timestamptz not null default now(),
  unique (from_version_id, to_version_id)
);
create index if not exists idx_file_changes_file       on file_changes (file_id);
create index if not exists idx_file_changes_to_version on file_changes (to_version_id);

-- ============================================================================
-- templates — system or user PowerPoint templates
-- ============================================================================
create table if not exists templates (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid references profiles (id) on delete cascade,  -- null = system template
  name           text not null,
  description    text,
  storage_path   text,
  thumbnail_path text,
  is_system      boolean not null default false,
  config         jsonb,                              -- {colors, fonts, slide_size, layout_map}
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists idx_templates_owner on templates (owner_id);
create trigger trg_templates_updated before update on templates
  for each row execute function set_updated_at();

-- ============================================================================
-- conversions — one Excel/CSV version → one PowerPoint deck (job)
-- ============================================================================
create table if not exists conversions (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references profiles (id) on delete cascade,
  file_id            uuid not null references source_files (id) on delete cascade,
  source_version_id  uuid not null references file_versions (id) on delete cascade,
  template_id        uuid references templates (id) on delete set null,
  status             conversion_status not null default 'pending',
  options            jsonb,
  use_ai             boolean not null default true,
  progress           int not null default 0 check (progress between 0 and 100),
  error_message      text,
  started_at         timestamptz,
  completed_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists idx_conversions_owner  on conversions (owner_id);
create index if not exists idx_conversions_file   on conversions (file_id);
create index if not exists idx_conversions_status on conversions (status);
create trigger trg_conversions_updated before update on conversions
  for each row execute function set_updated_at();

-- ============================================================================
-- presentations — generated PPTX output
-- ============================================================================
create table if not exists presentations (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references profiles (id) on delete cascade,
  conversion_id      uuid not null references conversions (id) on delete cascade,
  file_id            uuid not null references source_files (id) on delete cascade,
  source_version_id  uuid not null references file_versions (id) on delete cascade,
  title              text,
  storage_path       text not null,
  thumbnail_path     text,
  slide_count        int not null default 0,
  size_bytes         bigint,
  metadata           jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists idx_presentations_owner      on presentations (owner_id);
create index if not exists idx_presentations_conversion on presentations (conversion_id);
create index if not exists idx_presentations_file       on presentations (file_id);
create trigger trg_presentations_updated before update on presentations
  for each row execute function set_updated_at();

-- ============================================================================
-- slides — per-slide manifest (source → slide mapping for change tracking)
-- ============================================================================
create table if not exists slides (
  id               uuid primary key default gen_random_uuid(),
  presentation_id  uuid not null references presentations (id) on delete cascade,
  owner_id         uuid not null references profiles (id) on delete cascade,
  position         int not null,
  title            text,
  slide_type       slide_type not null,
  source_ref       jsonb,                            -- {sheet, range, columns}
  content          jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists idx_slides_presentation on slides (presentation_id);

-- ============================================================================
-- activity_log — lightweight audit trail
-- ============================================================================
create table if not exists activity_log (
  id           bigint generated always as identity primary key,
  owner_id     uuid not null references profiles (id) on delete cascade,
  entity_type  text not null,                        -- file | version | conversion | presentation | template
  entity_id    uuid,
  action       text not null,                        -- uploaded | version_added | change_detected | converted | downloaded | deleted
  metadata     jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists idx_activity_owner  on activity_log (owner_id);
create index if not exists idx_activity_entity on activity_log (entity_type, entity_id);
