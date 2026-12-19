-- =====================================================================
-- CivicResolve · 0006_photo_check.sql
-- The intake agent checks whether the citizen's photo actually shows the
-- reported problem. A mismatching photo is flagged and never used as the
-- "before" image when repair evidence is verified.
-- =====================================================================
alter table public.reports
  add column photo_check text check (photo_check in ('matches', 'mismatch', 'unclear')),
  add column photo_note text check (char_length(photo_note) <= 200);
