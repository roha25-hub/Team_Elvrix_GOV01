-- =====================================================================
-- CivicResolve · 0001_init.sql
-- Core schema: who owns what, what was reported, what was fixed,
-- what the agent did, and an audit trail of every important action.
--
-- Key idea (solves the "two gates of the same road" problem):
--   incident     = the real-world problem (one place + affected radius)
--   report       = one citizen's message; many reports can point to one incident
--   scope_item   = one piece of work the incident needs ("drain at north gate")
--   evidence     = proof a department submits for a scope item
--   An incident can only close when every scope item is verified AND an
--   authorised official approves it.
-- =====================================================================

create extension if not exists postgis with schema extensions;
create extension if not exists vector  with schema extensions;

-- ---------- Enumerations (values match the frontend contract) ----------
create type public.app_role         as enum ('citizen', 'officer', 'approver', 'admin');
create type public.issue_category   as enum ('road', 'water', 'light', 'waste', 'park');
create type public.severity         as enum ('high', 'medium', 'low');
create type public.incident_status  as enum ('new', 'in_progress', 'under_review', 'awaiting_approval', 'closed', 'reopened');
create type public.scope_status     as enum ('open', 'proposed', 'verified', 'rejected');
create type public.event_actor      as enum ('Citizen', 'Agent', 'Department', 'Official');
create type public.agent_stage      as enum ('intake', 'classification', 'duplicate', 'routing', 'ownership', 'evidence', 'approval');
create type public.step_state       as enum ('Completed', 'Pending', 'Uncertain', 'Failed', 'Running', 'Blocked');
create type public.audit_kind       as enum ('Authorization denied', 'Invalid input', 'Transition rejected', 'Execution failed');
create type public.evidence_verdict as enum ('pending', 'verified', 'partial', 'not_verified', 'insufficient');
create type public.dispute_status   as enum ('open', 'under_review', 'upheld', 'dismissed');

-- ---------- Shared helpers ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Used on history/audit tables: rows can be added, never edited or deleted.
create or replace function public.forbid_modification() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;

-- ---------- Government bodies & departments (filled via Olostep) ----------
create table public.jurisdictions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,                       -- e.g. Nagpur Municipal Corporation
  city        text not null,
  state       text not null,
  website     text,
  ingested_at timestamptz,                         -- when Olostep last refreshed it
  created_at  timestamptz not null default now(),
  unique (city, state)
);

create table public.departments (
  id               uuid primary key default gen_random_uuid(),
  jurisdiction_id  uuid not null references public.jurisdictions(id) on delete cascade,
  code             text not null,
  name             text not null,
  categories       public.issue_category[] not null default '{}',
  responsibilities text,
  contact_email    text,
  contact_phone    text,
  sla_hours        integer check (sla_hours > 0),
  source_url       text,                           -- official page it was read from
  created_at       timestamptz not null default now(),
  unique (jurisdiction_id, code)
);

-- ---------- People ----------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text check (char_length(full_name) <= 120),
  role          public.app_role not null default 'citizen',
  department_id uuid references public.departments(id),
  created_at    timestamptz not null default now(),
  constraint officer_needs_department check (role <> 'officer' or department_id is not null)
);

-- Every new sign-up becomes a citizen. Staff roles are granted only by an admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Incidents (the real-world problem) ----------
create sequence public.incident_ref_seq start 1001;

create table public.incidents (
  id                   uuid primary key default gen_random_uuid(),
  ref                  text not null unique default ('CR-' || nextval('public.incident_ref_seq')),
  title                text not null check (char_length(title) between 3 and 160),
  summary              text check (char_length(summary) <= 2000),
  category             public.issue_category not null,
  sub_issue            text check (char_length(sub_issue) <= 120),
  severity             public.severity,
  status               public.incident_status not null default 'new',
  jurisdiction_id      uuid references public.jurisdictions(id),
  department_id        uuid references public.departments(id),
  ownership_confirmed  boolean not null default false,
  assignee_id          uuid references public.profiles(id),
  location_text        text not null check (char_length(location_text) <= 300),
  location             extensions.geography(Point, 4326),
  affected_radius_m    integer not null default 50 check (affected_radius_m between 5 and 2000),
  embedding            extensions.vector(384),     -- for duplicate detection
  agent_recommendation text check (char_length(agent_recommendation) <= 1000),
  approved_by          uuid references public.profiles(id),
  approved_at          timestamptz,
  version              integer not null default 1, -- optimistic locking: stale actions are rejected
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint closure_requires_approval
    check (status <> 'closed' or (approved_by is not null and approved_at is not null and ownership_confirmed))
);

create trigger incidents_touch before update on public.incidents
  for each row execute function public.touch_updated_at();

create index incidents_location_idx  on public.incidents using gist (location);
create index incidents_status_idx    on public.incidents (status, updated_at desc);
create index incidents_department_idx on public.incidents (department_id);
create index incidents_embedding_idx on public.incidents
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------- Citizen reports ----------
create table public.reports (
  id                   uuid primary key default gen_random_uuid(),
  incident_id          uuid references public.incidents(id) on delete set null,
  reporter_id          uuid references public.profiles(id) on delete set null,
  title                text not null check (char_length(title) between 3 and 160),
  description          text not null check (char_length(description) <= 4000),
  description_redacted text check (char_length(description_redacted) <= 4000), -- phone/email removed; used for AI + public views
  category_hint        public.issue_category,
  location_text        text not null check (char_length(location_text) <= 300),
  location             extensions.geography(Point, 4326),
  photo_path           text,                       -- private storage path, never public
  photo_phash          text,                       -- perceptual hash: detects reused photos
  link_reason          text,                       -- why the agent linked it to an incident
  created_at           timestamptz not null default now()
);

create index reports_incident_idx on public.reports (incident_id);
create index reports_location_idx on public.reports using gist (location);

-- ---------- Scope of work ----------
create table public.scope_items (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  description text not null check (char_length(description) <= 300),
  location    extensions.geography(Point, 4326),
  status      public.scope_status not null default 'open',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger scope_items_touch before update on public.scope_items
  for each row execute function public.touch_updated_at();
create index scope_items_incident_idx on public.scope_items (incident_id);

-- ---------- Resolution evidence ----------
create table public.evidence (
  id            uuid primary key default gen_random_uuid(),
  incident_id   uuid not null references public.incidents(id) on delete cascade,
  scope_item_id uuid references public.scope_items(id) on delete set null,
  department_id uuid references public.departments(id),
  submitted_by  uuid references public.profiles(id),
  note          text check (char_length(note) <= 2000),
  location_text text check (char_length(location_text) <= 300),
  photo_path    text,
  photo_phash   text,
  exif_location extensions.geography(Point, 4326),  -- where the photo says it was taken
  exif_taken_at timestamptz,                         -- when the photo says it was taken
  submitted_at  timestamptz not null default now(),
  verdict       public.evidence_verdict not null default 'pending',
  verification  jsonb,                               -- every check the agent ran, with results
  summary       text check (char_length(summary) <= 1000)
);

create index evidence_incident_idx on public.evidence (incident_id, submitted_at desc);

-- ---------- Citizen disputes ----------
create table public.disputes (
  id          uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  citizen_id  uuid references public.profiles(id) on delete set null,
  reason      text not null check (char_length(reason) between 1 and 2000),
  photo_path  text,
  status      public.dispute_status not null default 'open',
  created_at  timestamptz not null default now()
);

create index disputes_incident_idx on public.disputes (incident_id, created_at desc);

-- ---------- Ownership hand-overs (nothing gets lost between departments) ----------
create table public.ownership_transfers (
  id                 uuid primary key default gen_random_uuid(),
  incident_id        uuid not null references public.incidents(id),
  from_department_id uuid references public.departments(id),
  to_department_id   uuid not null references public.departments(id),
  reason             text not null check (char_length(reason) <= 1000),
  handover_note      jsonb,                         -- AI-written structured summary for the next team
  transferred_by     uuid references public.profiles(id),
  transferred_at     timestamptz not null default now(),
  accepted_at        timestamptz
);

create index ownership_transfers_incident_idx on public.ownership_transfers (incident_id);

-- ---------- Case history shown to citizens (append-only) ----------
create table public.case_events (
  id          bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents(id),
  at          timestamptz not null default now(),
  actor       public.event_actor not null,
  actor_id    uuid references public.profiles(id),
  message     text not null check (char_length(message) between 1 and 1000)
);

create index case_events_incident_idx on public.case_events (incident_id, at);
create trigger case_events_append_only before update or delete on public.case_events
  for each row execute function public.forbid_modification();

-- ---------- Agent execution log (append-only, drives the Command Center) ----------
create table public.agent_steps (
  id          bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents(id),
  run_id      uuid not null,
  step        public.agent_stage not null,
  state       public.step_state not null,
  summary     text not null check (char_length(summary) between 1 and 1000),
  tool        text,
  evidence    text,
  retry       text,
  at          timestamptz not null default now()
);

create index agent_steps_incident_idx on public.agent_steps (incident_id, at);
create trigger agent_steps_append_only before update or delete on public.agent_steps
  for each row execute function public.forbid_modification();

-- ---------- Security audit log (append-only) ----------
create table public.audit_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  kind        public.audit_kind not null,
  actor_id    uuid,
  incident_id uuid references public.incidents(id),
  summary     text not null check (char_length(summary) between 1 and 1000),
  client_ip   inet,
  meta        jsonb
);

create index audit_events_at_idx on public.audit_events (at desc);
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function public.forbid_modification();

-- ---------- AI usage ledger (every LLM call, for cost/limit tracking) ----------
create table public.llm_calls (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  provider      text not null,
  model         text not null,
  purpose       text not null,
  incident_id   uuid references public.incidents(id),
  input_tokens  integer,
  output_tokens integer,
  latency_ms    integer,
  ok            boolean not null,
  error         text
);

create index llm_calls_at_idx on public.llm_calls (at desc);

-- ---------- Olostep response cache (never pay twice for the same page) ----------
create table public.olostep_cache (
  cache_key  text primary key,
  endpoint   text not null,
  request    jsonb not null,
  response   jsonb not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- =====================================================================
-- Row Level Security: ON for every table with NO policies.
-- Result: the public Supabase Data API (anon / authenticated keys) can read
-- or write nothing. All access goes through our FastAPI backend, which
-- checks identity, role and department on every request.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'jurisdictions','departments','profiles','incidents','reports','scope_items',
    'evidence','disputes','ownership_transfers','case_events','agent_steps',
    'audit_events','llm_calls','olostep_cache'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

revoke all on sequence public.incident_ref_seq from anon, authenticated;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
