"""Reads incidents with everything the frontend needs in one round-trip.

Filters (all optional, combined with AND):
  department_id - officers only see their own department
  reporter_id   - citizens only see cases they reported
  ref           - a single case
"""

from uuid import UUID

_SQL = """
select
  i.id, i.ref, i.title, i.summary, i.category::text as category, i.severity::text as severity,
  i.status::text as status, i.ownership_confirmed, i.location_text, i.agent_recommendation,
  i.reopening_requested, i.created_at, i.updated_at, i.assignee_id, i.approved_by, i.department_id,
  i.due_at, i.escalation_level, coalesce(d.contact_phone, j.helpline) as contact_phone,
  d.origin as department_origin, d.source_url as department_source, j.ingested_at as directory_read_at,
  extensions.st_y(i.location::extensions.geometry) as lat,
  extensions.st_x(i.location::extensions.geometry) as lon,
  d.name as department_name,
  coalesce(nullif(a.full_name, ''), 'Assigned officer') as assignee_name,
  coalesce(nullif(ap.full_name, ''), 'Authorised official') as approver_name,
  (select r.description_redacted from public.reports r
     where r.incident_id = i.id order by r.created_at limit 1) as description,
  (select r.photo_id from public.reports r
     where r.incident_id = i.id and r.photo_id is not null order by r.created_at limit 1) as report_photo_id,
  (select json_build_object('status', r.photo_check, 'note', r.photo_note) from public.reports r
     where r.incident_id = i.id and r.photo_id is not null order by r.created_at limit 1) as photo_check,
  coalesce((select json_agg(json_build_object('d', s.description, 's', s.status) order by s.created_at)
     from public.scope_items s where s.incident_id = i.id), '[]'::json) as scope,
  coalesce((select json_agg(json_build_object('from', fd.name, 'to', td.name, 'at', t.transferred_at,
                                              'accepted', t.accepted_at) order by t.transferred_at)
     from public.ownership_transfers t
     left join public.departments fd on fd.id = t.from_department_id
     left join public.departments td on td.id = t.to_department_id
     where t.incident_id = i.id), '[]'::json) as transfers,
  i.approved_at,
  (select row_to_json(e) from (
     select ev.summary, ev.location_text, ev.submitted_at, ev.photo_id, ev.verdict
     from public.evidence ev where ev.incident_id = i.id order by ev.submitted_at desc limit 1) e) as latest_evidence,
  (select row_to_json(x) from (
     select dp.reason, dp.photo_id from public.disputes dp
     where dp.incident_id = i.id and dp.status in ('open', 'under_review')
     order by dp.created_at desc limit 1) x) as open_dispute,
  coalesce((select json_agg(json_build_object('at', ce.at, 'actor', ce.actor, 'message', ce.message)
              order by ce.at, ce.id)
     from public.case_events ce where ce.incident_id = i.id), '[]'::json) as history,
  (select json_build_object('ok', v.ok, 'entries', v.entries, 'head',
            (select h.hash from public.case_events h where h.incident_id = i.id order by h.id desc limit 1))
     from public.verify_case_chain(i.id) v) as chain,
  coalesce((select json_agg(json_build_object('step', st.step, 'at', st.at, 'state', st.state,
              'summary', st.summary, 'tool', st.tool, 'evidence', st.evidence, 'retry', st.retry)
              order by st.at, st.id)
     from public.agent_steps st where st.incident_id = i.id), '[]'::json) as steps,
  case when %(include_audit)s then
    coalesce((select json_agg(json_build_object('at', au.at, 'kind', au.kind, 'summary', au.summary)
                order by au.at)
       from public.audit_events au where au.incident_id = i.id
         and au.kind in ('Authorization denied', 'Invalid input', 'Transition rejected', 'Execution failed')), '[]'::json)
  else '[]'::json end as audit
from public.incidents i
left join public.departments d on d.id = i.department_id
left join public.jurisdictions j on j.id = i.jurisdiction_id
left join public.profiles a on a.id = i.assignee_id
left join public.profiles ap on ap.id = i.approved_by
where (%(department_id)s::uuid is null or i.department_id = %(department_id)s::uuid)
  and (%(reporter_id)s::uuid is null or exists (
         select 1 from public.reports r where r.incident_id = i.id and r.reporter_id = %(reporter_id)s::uuid))
  and (%(ref)s::text is null or i.ref = %(ref)s::text)
order by i.updated_at desc, i.created_at desc
limit %(limit)s
"""


async def fetch(conn, *, department_id: UUID | None = None, reporter_id: UUID | None = None,
                ref: str | None = None, include_audit: bool = False, limit: int = 200) -> list[dict]:
    cur = await conn.execute(_SQL, {"department_id": department_id, "reporter_id": reporter_id, "ref": ref,
                                    "include_audit": include_audit, "limit": limit})
    return await cur.fetchall()
