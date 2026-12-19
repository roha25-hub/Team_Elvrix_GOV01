-- =====================================================================
-- CivicResolve · 0007_import_stage.sql
-- Live progress of an Olostep department import, shown in the admin console:
-- the current stage and a short log of what Olostep and Gemini did.
-- =====================================================================
alter table public.jurisdictions
  add column import_stage text check (import_stage in ('website', 'map', 'read', 'match', 'contacts', 'save')),
  add column import_log jsonb not null default '[]'::jsonb;
