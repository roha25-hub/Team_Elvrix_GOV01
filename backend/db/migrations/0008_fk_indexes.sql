-- =====================================================================
-- CivicResolve · 0008_fk_indexes.sql
-- Indexes on every foreign key (Supabase performance advisor), so lookups such as
-- "cases assigned to this officer" and deletes stay fast as data grows.
-- The vector index for an embedding feature that was never built is removed.
-- =====================================================================
create index if not exists audit_events_incident_idx on public.audit_events (incident_id);
create index if not exists case_events_actor_idx on public.case_events (actor_id);
create index if not exists disputes_citizen_idx on public.disputes (citizen_id);
create index if not exists disputes_photo_idx on public.disputes (photo_id);
create index if not exists evidence_department_idx on public.evidence (department_id);
create index if not exists evidence_photo_idx on public.evidence (photo_id);
create index if not exists evidence_scope_item_idx on public.evidence (scope_item_id);
create index if not exists evidence_submitted_by_idx on public.evidence (submitted_by);
create index if not exists incidents_approved_by_idx on public.incidents (approved_by);
create index if not exists incidents_assignee_idx on public.incidents (assignee_id);
create index if not exists incidents_jurisdiction_idx on public.incidents (jurisdiction_id);
create index if not exists jurisdictions_requested_by_idx on public.jurisdictions (requested_by);
create index if not exists llm_calls_incident_idx on public.llm_calls (incident_id);
create index if not exists media_uploaded_by_idx on public.media (uploaded_by);
create index if not exists notifications_incident_idx on public.notifications (incident_id);
create index if not exists ownership_transfers_from_idx on public.ownership_transfers (from_department_id);
create index if not exists ownership_transfers_to_idx on public.ownership_transfers (to_department_id);
create index if not exists ownership_transfers_by_idx on public.ownership_transfers (transferred_by);
create index if not exists profiles_department_idx on public.profiles (department_id);
create index if not exists reports_photo_idx on public.reports (photo_id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
drop index if exists public.incidents_embedding_idx;
