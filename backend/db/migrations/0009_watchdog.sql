-- Watchdog agent: scans open cases for deadline risk and department ping-pong,
-- checks official notices with Olostep, and writes escalation briefs.

alter type public.agent_stage add value if not exists 'watchdog';

create table public.watchdog_runs (
  id            uuid primary key default gen_random_uuid(),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  trigger       text not null check (trigger in ('scheduled', 'manual')),
  triggered_by  uuid references public.profiles(id),
  scanned       int not null default 0,
  flagged       int not null default 0,
  briefs        int not null default 0,
  credits       int not null default 0,
  context       jsonb not null default '{}'::jsonb,   -- per-city official notices read with Olostep
  error         text
);
create index watchdog_runs_started_idx on public.watchdog_runs (started_at desc);
create index watchdog_runs_triggered_by_idx on public.watchdog_runs (triggered_by);

-- One row per problem found. Append-only: a finding is evidence of what the agent saw.
create table public.watchdog_findings (
  id                         bigint generated always as identity primary key,
  run_id                     uuid not null references public.watchdog_runs(id) on delete cascade,
  incident_id                uuid not null references public.incidents(id) on delete cascade,
  kind                       text not null check (kind in ('sla_risk', 'overdue', 'ping_pong')),
  detail                     text not null check (char_length(detail) between 1 and 500),
  brief                      jsonb,
  recommended_department_id  uuid references public.departments(id),
  created_at                 timestamptz not null default now()
);
create index watchdog_findings_case_idx on public.watchdog_findings (incident_id, kind, created_at desc);
create index watchdog_findings_run_idx on public.watchdog_findings (run_id);
create index watchdog_findings_dept_idx on public.watchdog_findings (recommended_department_id);
create trigger watchdog_findings_append_only before update or delete on public.watchdog_findings
  for each row execute function public.forbid_modification();

alter table public.watchdog_runs enable row level security;
alter table public.watchdog_findings enable row level security;
grant select, insert, update on public.watchdog_runs to civic_api;
grant select, insert on public.watchdog_findings to civic_api;
create policy civic_api_access on public.watchdog_runs for all to civic_api using (true) with check (true);
create policy civic_api_access on public.watchdog_findings for all to civic_api using (true) with check (true);
