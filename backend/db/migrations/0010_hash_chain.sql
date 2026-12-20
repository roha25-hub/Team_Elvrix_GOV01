-- Tamper-evident history: every case event and audit entry carries the SHA-256 of the
-- entry before it. Changing or deleting any past entry (even by someone who can bypass
-- the append-only triggers) breaks the chain, and verify_*_chain() shows where.
--
--   hash = sha256(prev_hash | fields of this entry)     first entry: prev_hash = 64 zeros
--
-- Chains: one per case (case_events) and one global (audit_events). The current head of
-- each chain lives in chain_heads, locked per chain, so concurrent inserts never fork.

alter table public.case_events add column prev_hash text, add column hash text;
alter table public.audit_events add column prev_hash text, add column hash text;

create table public.chain_heads (
  chain  text primary key,   -- 'audit' or 'case:<incident uuid>'
  head   text not null
);
alter table public.chain_heads enable row level security;   -- no grants: only the triggers touch it

create or replace function public.case_event_hash(prev text, incident uuid, at timestamptz, actor text, actor_id uuid, message text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(
    prev || '|' || incident::text || '|' || to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    || '|' || actor || '|' || coalesce(actor_id::text, '') || '|' || message, 'sha256'), 'hex')
$$;

create or replace function public.audit_event_hash(prev text, at timestamptz, kind text, actor_id uuid, incident uuid,
                                                   summary text, client_ip inet, meta jsonb)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(
    prev || '|' || to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || kind
    || '|' || coalesce(actor_id::text, '') || '|' || coalesce(incident::text, '') || '|' || summary
    || '|' || coalesce(host(client_ip), '') || '|' || coalesce(meta::text, ''), 'sha256'), 'hex')
$$;

-- Returns the chain's current head, locked until the transaction ends (so inserts queue up).
create or replace function public.advance_chain(p_chain text, out prev text)
language plpgsql set search_path = '' as $$
begin
  insert into public.chain_heads (chain, head) values (p_chain, repeat('0', 64)) on conflict (chain) do nothing;
  select h.head into prev from public.chain_heads h where h.chain = p_chain for update;
end $$;

create or replace function public.chain_case_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare prev text;
begin
  select a.prev into prev from public.advance_chain('case:' || new.incident_id::text) a;
  new.prev_hash := prev;
  new.hash := public.case_event_hash(prev, new.incident_id, new.at, new.actor::text, new.actor_id, new.message);
  update public.chain_heads set head = new.hash where chain = 'case:' || new.incident_id::text;
  return new;
end $$;

create or replace function public.chain_audit_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare prev text;
begin
  select a.prev into prev from public.advance_chain('audit') a;
  new.prev_hash := prev;
  new.hash := public.audit_event_hash(prev, new.at, new.kind::text, new.actor_id, new.incident_id, new.summary, new.client_ip, new.meta);
  update public.chain_heads set head = new.hash where chain = 'audit';
  return new;
end $$;

-- Backfill existing history in insertion order (append-only triggers paused for this migration only).
alter table public.case_events disable trigger case_events_append_only;
alter table public.audit_events disable trigger audit_events_append_only;
do $$
declare r record; prev text; cur_incident uuid;
begin
  for r in select * from public.case_events order by incident_id, id loop
    if cur_incident is distinct from r.incident_id then
      if cur_incident is not null then
        insert into public.chain_heads values ('case:' || cur_incident::text, prev);
      end if;
      cur_incident := r.incident_id; prev := repeat('0', 64);
    end if;
    update public.case_events set prev_hash = prev,
      hash = public.case_event_hash(prev, r.incident_id, r.at, r.actor::text, r.actor_id, r.message)
    where id = r.id returning hash into prev;
  end loop;
  if cur_incident is not null then
    insert into public.chain_heads values ('case:' || cur_incident::text, prev);
  end if;

  prev := repeat('0', 64);
  for r in select * from public.audit_events order by id loop
    update public.audit_events set prev_hash = prev,
      hash = public.audit_event_hash(prev, r.at, r.kind::text, r.actor_id, r.incident_id, r.summary, r.client_ip, r.meta)
    where id = r.id returning hash into prev;
  end loop;
  insert into public.chain_heads values ('audit', prev);
end $$;
alter table public.case_events enable trigger case_events_append_only;
alter table public.audit_events enable trigger audit_events_append_only;

alter table public.case_events alter column prev_hash set not null, alter column hash set not null;
alter table public.audit_events alter column prev_hash set not null, alter column hash set not null;
create unique index case_events_chain_idx on public.case_events (incident_id, prev_hash);   -- no forks
create unique index audit_events_chain_idx on public.audit_events (prev_hash);

create trigger case_events_chain before insert on public.case_events
  for each row execute function public.chain_case_event();
create trigger audit_events_chain before insert on public.audit_events
  for each row execute function public.chain_audit_event();

-- Walks a chain from the start by its links and recomputes every hash.
create or replace function public.verify_case_chain(p_incident uuid)
returns table (ok boolean, entries int, verified int, broken_at bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r public.case_events; cur text := repeat('0', 64); n int := 0; total int;
begin
  select count(*) into total from public.case_events where incident_id = p_incident;
  loop
    select * into r from public.case_events ce where ce.incident_id = p_incident and ce.prev_hash = cur;
    exit when not found;
    if r.hash <> public.case_event_hash(r.prev_hash, r.incident_id, r.at, r.actor::text, r.actor_id, r.message) then
      return query select false, total, n, r.id; return;
    end if;
    cur := r.hash; n := n + 1;
  end loop;
  if n <> total then   -- an entry was removed or a link was rewritten
    return query select false, total, n,
      (select min(ce.id) from public.case_events ce where ce.incident_id = p_incident and ce.prev_hash <> repeat('0', 64)
         and not exists (select 1 from public.case_events p where p.incident_id = p_incident and p.hash = ce.prev_hash));
    return;
  end if;
  return query select true, total, n, null::bigint;
end $$;

create or replace function public.verify_audit_chain()
returns table (ok boolean, entries int, verified int, broken_at bigint)
language plpgsql stable security definer set search_path = '' as $$
declare r public.audit_events; cur text := repeat('0', 64); n int := 0; total int;
begin
  select count(*) into total from public.audit_events;
  loop
    select * into r from public.audit_events a where a.prev_hash = cur;
    exit when not found;
    if r.hash <> public.audit_event_hash(r.prev_hash, r.at, r.kind::text, r.actor_id, r.incident_id, r.summary, r.client_ip, r.meta) then
      return query select false, total, n, r.id; return;
    end if;
    cur := r.hash; n := n + 1;
  end loop;
  return query select n = total, total, n, null::bigint;
end $$;

revoke all on function public.advance_chain(text) from public, anon, authenticated;
revoke all on function public.chain_case_event() from public, anon, authenticated;
revoke all on function public.chain_audit_event() from public, anon, authenticated;
revoke all on function public.verify_case_chain(uuid) from public, anon, authenticated;
revoke all on function public.verify_audit_chain() from public, anon, authenticated;
grant execute on function public.verify_case_chain(uuid) to civic_api;
grant execute on function public.verify_audit_chain() to civic_api;
