-- =====================================================================
-- CivicResolve · 0002_api_role_and_llm_cache.sql
-- 1. llm_cache: identical AI requests are answered from here (saves free quota)
-- 2. civic_api: least-privilege login role used by the backend
--    (instead of the all-powerful `postgres` superuser account).
--    Its password is set separately and only stored in backend/.env.
-- =====================================================================

create table public.llm_cache (
  cache_key  text primary key,
  purpose    text not null,
  model      text not null,
  response   jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index llm_cache_expires_idx on public.llm_cache (expires_at);
alter table public.llm_cache enable row level security;
revoke all on public.llm_cache from anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'civic_api') then
    create role civic_api login noinherit;
  end if;
end $$;

grant usage on schema public, extensions to civic_api;

-- Read + write, but no DELETE on case data (history must be preserved).
grant select, insert, update on all tables in schema public to civic_api;
grant delete on public.olostep_cache, public.llm_cache to civic_api;
grant usage, select on all sequences in schema public to civic_api;

-- civic_api is not the table owner, so Row Level Security applies to it.
-- Give it (and only it) a policy on every table.
do $$
declare t text;
begin
  foreach t in array array[
    'jurisdictions','departments','profiles','incidents','reports','scope_items',
    'evidence','disputes','ownership_transfers','case_events','agent_steps',
    'audit_events','llm_calls','olostep_cache','llm_cache'
  ] loop
    execute format('create policy civic_api_access on public.%I for all to civic_api using (true) with check (true)', t);
  end loop;
end $$;
