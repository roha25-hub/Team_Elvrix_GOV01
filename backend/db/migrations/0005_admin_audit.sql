-- =====================================================================
-- CivicResolve · 0005_admin_audit.sql
-- Audit categories for administrator actions (staff, departments, imports)
-- and for citizens deleting their accounts.
-- =====================================================================
alter type public.audit_kind add value if not exists 'Administrative change';
alter type public.audit_kind add value if not exists 'Account deleted';
