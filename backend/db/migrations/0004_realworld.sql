-- =====================================================================
-- CivicResolve · 0004_realworld.sql
-- What a real city needs on top of the first version:
--   * more complaint categories (drainage, sanitation, encroachment, animals, other)
--   * department directories imported from official websites with Olostep
--   * response deadlines (SLA) and automatic escalation of late cases
--   * in-app notifications for citizens and staff
--   * location check on repair evidence
--   * account deletion (DPDP Act 2023: right to erasure)
-- =====================================================================

-- ---------- Categories ----------
alter type public.issue_category add value if not exists 'drainage';
alter type public.issue_category add value if not exists 'sanitation';
alter type public.issue_category add value if not exists 'encroachment';
alter type public.issue_category add value if not exists 'animals';
alter type public.issue_category add value if not exists 'other';

-- ---------- Department directories (Olostep) ----------
alter table public.jurisdictions
  add column import_status  text not null default 'manual'
    check (import_status in ('pending', 'running', 'ready', 'failed', 'manual')),
  add column import_error   text check (char_length(import_error) <= 500),
  add column grievance_url  text,                  -- the city's own complaint portal, if any
  add column helpline       text check (char_length(helpline) <= 80),
  add column zones          jsonb not null default '[]'::jsonb,   -- [{name, url}]
  add column import_credits integer,               -- Olostep credits the last import used
  add column requested_by   uuid references public.profiles(id);

alter table public.departments
  add column active     boolean not null default true,
  add column origin     text not null default 'manual' check (origin in ('olostep', 'manual')),
  add column updated_at timestamptz not null default now();

create trigger departments_touch before update on public.departments
  for each row execute function public.touch_updated_at();

-- ---------- Deadlines and escalation ----------
alter table public.incidents
  add column due_at           timestamptz,
  add column escalated_at     timestamptz,
  add column escalation_level integer not null default 0 check (escalation_level between 0 and 3);

create index incidents_due_idx on public.incidents (due_at) where status <> 'closed';

-- ---------- Notifications ----------
create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  incident_id uuid references public.incidents(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  body        text not null check (char_length(body) between 1 and 500),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------- Evidence location check ----------
alter table public.evidence
  add column device_location extensions.geography(Point, 4326),  -- officer's phone GPS when submitting
  add column distance_m      integer;                             -- from the reported location

-- ---------- Account deletion ----------
alter table public.profiles add column deleted_at timestamptz;
alter table public.profiles drop constraint if exists profiles_phone_check;
alter table public.profiles alter column phone drop not null;
alter table public.profiles add constraint profiles_phone_check
  check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$');
alter table public.profiles add constraint deleted_profiles_are_anonymous
  check (deleted_at is null or (phone is null and aadhaar_hash is null and not is_active));

-- ---------- Security: same model as every other table ----------
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, insert, update, delete on public.notifications to civic_api;
create policy civic_api_access on public.notifications for all to civic_api using (true) with check (true);
grant delete on public.departments to civic_api;
