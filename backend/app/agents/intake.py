"""Intake workflow (LangGraph):

    intake -> classify --(photo does not show the problem)--> STOP (report refused, nothing saved)
                       \\-> dedupe --(same open incident)--> persist_link
                                  \\--(new problem)-------> route -> ownership -> persist_new

A step that fails stops the workflow: a report whose photo does not show the problem is
returned to the citizen to fix, and no later step (duplicates, routing, case) runs.

Gemini calls per report: 1 (classification + routing together), plus 1 more only
when a similar case exists nearby. Everything else is plain code.
"""

import logging
from typing import TypedDict
from uuid import UUID

from langgraph.graph import END, START, StateGraph

from app.agents import prompts
from app.agents.recorder import add_event, save_steps, step
from app.agents.schemas import DuplicateVerdict, Triage
from app.core.categories import CATEGORIES, SLA_HOURS_BY_SEVERITY
from app.db.pool import get_pool
from app.services.directory import ensure_jurisdiction, schedule_import
from app.services import forensics
from app.services.geo import Place, locate
from app.services.assignment import assign_officer
from app.services.llm import ImageInput, LLMUnavailable, get_gateway
from app.services.media import CleanImage, clean_image, decode_data_url, store_clean
from app.services.notifications import notify_department, notify_reporters, notify_users
from app.services.privacy import redact

logger = logging.getLogger(__name__)

CATEGORY_LABEL = {key: value["label"] for key, value in CATEGORIES.items()}
DUPLICATE_RADIUS_M = 300

_POINT = "extensions.st_setsrid(extensions.st_makepoint(%(lon)s, %(lat)s), 4326)::extensions.geography"

_CANDIDATES_SQL = f"""
select i.id, i.ref, i.title, coalesce(i.summary, '') as summary, i.status::text as status, i.location_text, i.department_id,
       case when i.location is not null and %(lat)s::float8 is not null
            then round(extensions.st_distance(i.location, {_POINT})::numeric) end as distance_m,
       extensions.similarity(lower(i.title || ' ' || coalesce(i.summary, '')), lower(%(text)s)) as sim,
       (select string_agg(s.description || ' [' || s.status::text || ']', '; ' order by s.created_at)
          from public.scope_items s where s.incident_id = i.id) as work
from public.incidents i
where i.category = %(category)s::public.issue_category
  and (i.status <> 'closed' or i.updated_at > now() - interval '60 days')
  and (
    (%(lat)s::float8 is not null and i.location is not null
       and extensions.st_dwithin(i.location, {_POINT}, {DUPLICATE_RADIUS_M}))
    or ((%(lat)s::float8 is null or i.location is null)
       and i.jurisdiction_id is not distinct from %(jurisdiction_id)s::uuid
       and extensions.similarity(lower(i.title || ' ' || coalesce(i.summary, '')), lower(%(text)s)) > 0.25)
  )
order by distance_m nulls last, sim desc
limit 3
"""


class IntakeState(TypedDict, total=False):
    user_id: UUID
    title: str
    description: str
    category_hint: str
    location_text: str
    coords: tuple[float, float] | None
    near: tuple[float, float] | None
    snap_note: str | None
    photo: str | None
    redacted: str
    lat: float | None
    lon: float | None
    jurisdiction: dict | None
    departments: list[dict]
    photo_id: UUID | None
    image: CleanImage | None
    phash: str | None
    photo_bytes: bytes | None
    photo_check: str | None
    photo_note: str | None
    rejected: str | None
    rejected_evidence: str | None
    triage: dict
    match: dict | None
    department: dict | None
    routing_note: str | None
    steps: list[dict]
    result_ref: str
    linked: bool
    start_import: bool


# ------------------------------------------------------------------ nodes

async def intake(state: IntakeState) -> dict:
    steps = list(state.get("steps", []))
    coords = state.get("coords")
    if coords:
        place = await locate(f"{coords[0]}, {coords[1]}") or Place(coords[0], coords[1], None, None, state["location_text"])
    else:
        place = await locate(state["location_text"], state.get("near"))
    async with get_pool().connection() as conn:
        jurisdiction = None
        if place and place.city:
            cur = await conn.execute(
                "select id, name, city, import_status from public.jurisdictions where lower(city) = lower(%s) limit 1", (place.city,))
            jurisdiction = await cur.fetchone()
        if jurisdiction is None:
            haystack = state["location_text"] + " " + (place.label if place else "")
            cur = await conn.execute(
                """select id, name, city, import_status from public.jurisdictions
                   where %s ilike '%%' || city || '%%' order by length(city) desc limit 1""", (haystack,))
            jurisdiction = await cur.fetchone()
        start_import = False
        if jurisdiction is None and place and place.city:
            # A city we have never seen: its department list is fetched from its official website.
            jurisdiction = await ensure_jurisdiction(conn, place.city, place.state)
            start_import = jurisdiction.pop("start_import")
        departments: list[dict] = []
        if jurisdiction:
            cur = await conn.execute(
                """select id, code, name, categories::text[] as categories, sla_hours, origin
                   from public.departments where jurisdiction_id = %s and active order by name""",
                (jurisdiction["id"],))
            departments = await cur.fetchall()
        # The photo is cleaned now but only SAVED once every check has passed.
        image = clean_image(decode_data_url(state["photo"])) if state.get("photo") else None
        phash, photo_bytes = (image.phash, image.data) if image else (None, None)

    where = f"{place.city or 'unknown city'} ({place.lat:.5f}, {place.lon:.5f})" if place else "address could not be placed on the map"
    authority = jurisdiction["name"] if jurisdiction else "no department directory for this area yet"
    steps.append(step(
        "intake", "Completed" if place else "Uncertain",
        f"Report received from a verified citizen. Location: {where}. Authority: {authority}.",
        tool="OpenStreetMap geocoder",
        evidence=state.get("snap_note") or ("Photo attached" if image else "No photo attached"),
    ))
    return {
        "redacted": redact(state["description"]),
        "lat": place.lat if place else None, "lon": place.lon if place else None,
        "jurisdiction": jurisdiction, "departments": departments, "start_import": start_import,
        "image": image, "phash": phash, "photo_bytes": photo_bytes, "steps": steps,
    }


async def classify(state: IntakeState) -> dict:
    steps = list(state["steps"])
    departments = "\n".join(
        f"{d['code']}: {d['name']} (handles: {', '.join(d['categories']) or 'unspecified'})" for d in state["departments"]
    ) or "(no departments known for this area)"
    task = (f"Citizen-selected category: {state['category_hint']}\nDepartments:\n{departments}\n\n"
            "Analyse this citizen report:")
    untrusted = f"Title: {state['title']}\nLocation: {state['location_text']}\nDescription: {state['redacted']}"
    photo = state.get("photo_bytes")
    if photo:
        task = "A photo from the citizen is attached.\n" + task
    photo_check = photo_note = None
    try:
        # One call does text triage AND checks the photo (no extra quota for the photo check).
        result = await get_gateway().generate_json(
            purpose="triage", system=prompts.TRIAGE, task=task, untrusted=untrusted, schema=Triage,
            images=[ImageInput(photo, "image/jpeg")] if photo else ())
        work = [w.strip()[:120] for w in result.work_items if w and w.strip()][:4] or [state["title"][:120]]
        triage = {
            "category": result.category, "sub_issue": result.sub_issue.strip()[:80] or state["title"][:80],
            "severity": result.severity, "summary": result.summary.strip()[:400], "work_items": work,
            "department_code": result.department_code.strip().upper(),
            "confidence": max(0.0, min(1.0, result.routing_confidence)),
            "reason": result.routing_reason.strip()[:300], "ok": True,
        }
        changed = "" if result.category == state["category_hint"] else \
            f" (citizen chose {CATEGORY_LABEL[state['category_hint']]})"
        steps.append(step(
            "classification", "Completed",
            f"{CATEGORY_LABEL[triage['category']]}{changed} · {triage['sub_issue']} · {triage['severity']} priority. "
            f"{len(work)} work item(s): {'; '.join(work)}.",
            tool="Gemini",
        ))
        if photo:
            shows = result.photo_shows.strip()[:120] or "something else"
            visual = forensics.visual_verdict(result.image_kind, result.image_quality)
            if visual.blocked:
                # STOP before anything is saved: AI-made, edited, blurry, dark or cropped photo.
                return {"triage": triage, "steps": steps, "photo_check": "blocked", "rejected": visual.reason,
                        "rejected_evidence": f"{visual.kind}: {visual.evidence}; photo shows {shows}"}
            if result.photo_matches == "no":
                # STOP: no duplicate check, no routing, no case. The citizen fixes the photo first.
                return {"triage": triage, "steps": steps, "photo_check": "mismatch",
                        "rejected": f"Your photo doesn't show the problem you described (it shows {shows}). "
                                    "Attach a photo of the actual problem, or remove the photo to submit without one."}
            elif result.photo_matches == "unclear":
                photo_check, photo_note = "unclear", f"Photo is unclear ({shows}); an officer should confirm on site."
                steps.append(step("intake", "Uncertain", photo_note, tool="Gemini vision", evidence="Photo check: unclear"))
            else:
                photo_check, photo_note = "matches", f"Photo matches the report: {shows}."
                steps.append(step("intake", "Completed", photo_note, tool="Gemini vision", evidence="Photo check: matches"))
    except LLMUnavailable as exc:
        triage = {
            "category": state["category_hint"], "sub_issue": state["title"][:80], "severity": "medium",
            "summary": state["title"][:400], "work_items": [state["title"][:120]], "department_code": "NONE",
            "confidence": 0.0, "reason": "AI classification unavailable", "ok": False,
        }
        steps.append(step(
            "classification", "Failed",
            "AI classification unavailable; kept the citizen's category. An officer should check the priority.",
            tool="Gemini", retry=str(exc)[:200],
        ))
    return {"triage": triage, "steps": steps, "photo_check": photo_check, "photo_note": photo_note, "rejected": None}


async def dedupe(state: IntakeState) -> dict:
    steps = list(state["steps"])
    triage = state["triage"]
    params = {
        "lat": state.get("lat"), "lon": state.get("lon"), "category": triage["category"],
        "text": f"{state['title']} {triage['summary']}",
        "jurisdiction_id": state["jurisdiction"]["id"] if state.get("jurisdiction") else None,
    }
    async with get_pool().connection() as conn:
        cur = await conn.execute(_CANDIDATES_SQL, params)
        candidates = await cur.fetchall()

    if not candidates:
        steps.append(step("duplicate", "Completed", f"No similar case within {DUPLICATE_RADIUS_M} m. Opening a new case.",
                          tool="PostGIS distance + text similarity"))
        return {"match": None, "steps": steps}

    refs = ", ".join(c["ref"] for c in candidates)
    def describe(c: dict) -> str:
        distance = f" ({c['distance_m']} m away)" if c["distance_m"] is not None else ""
        return f"{c['ref']} [{c['status']}] {c['title']} at {c['location_text']}{distance}. Work items: {c['work'] or 'none'}"

    lines = "\n".join(describe(c) for c in candidates)
    try:
        verdict = await get_gateway().generate_json(
            purpose="duplicate", system=prompts.DUPLICATE,
            task=f"Existing cases nearby:\n{lines}\n\nNew report:",
            untrusted=f"Title: {state['title']}\nLocation: {state['location_text']}\nDescription: {state['redacted']}",
            schema=DuplicateVerdict,
        )
    except LLMUnavailable as exc:
        steps.append(step("duplicate", "Uncertain",
                          f"Possibly related case(s) nearby: {refs}. AI check unavailable, so this stays a new case; an officer should compare them.",
                          tool="PostGIS distance + Gemini", retry=str(exc)[:200]))
        return {"match": None, "steps": steps}

    chosen = next((c for c in candidates if c["ref"] == verdict.match_ref.strip().upper()), None)
    if verdict.relation == "different" or chosen is None:
        steps.append(step("duplicate", "Completed", f"Compared with {refs}: a different problem. {verdict.reason[:200]}",
                          tool="PostGIS distance + Gemini"))
        return {"match": None, "steps": steps}

    match = {"id": chosen["id"], "ref": chosen["ref"], "status": chosen["status"], "relation": verdict.relation,
             "department_id": chosen["department_id"],
             "reason": verdict.reason.strip()[:300], "new_work_item": verdict.new_work_item.strip()[:120]}
    if chosen["status"] == "closed":
        steps.append(step("duplicate", "Uncertain",
                          f"Matches closed case {chosen['ref']} ({verdict.relation.replace('_', ' ')}). "
                          f"Opening a new case and recommending {chosen['ref']} be reopened. {match['reason']}",
                          tool="PostGIS distance + Gemini"))
    else:
        kind = "the same issue" if verdict.relation == "same_issue" else "a new part of the same incident"
        steps.append(step("duplicate", "Completed", f"Linked to {chosen['ref']} as {kind}. {match['reason']}",
                          tool="PostGIS distance + Gemini"))
    return {"match": match, "steps": steps}


async def route(state: IntakeState) -> dict:
    steps = list(state["steps"])
    triage, departments = state["triage"], state["departments"]
    by_code = {d["code"].upper(): d for d in departments}
    suggested = by_code.get(triage["department_code"])
    for_category = [d for d in departments if triage["category"] in d["categories"]]
    note = None

    jurisdiction = state.get("jurisdiction") or {}
    if not departments and jurisdiction.get("import_status") in ("pending", "running"):
        chosen = None
        outcome = ("Pending", f"Reading {jurisdiction['city']}'s official website for its department list (Olostep). "
                              "The case will be routed automatically when the import finishes.")
        note = "Department list is being imported from the city's official website; routing will follow automatically."
    elif not departments:
        chosen, outcome = None, ("Uncertain", "No department directory for this area yet. Needs manual routing by an official.")
        note = "Assign a department manually: this area's department list has not been imported yet."
    elif suggested and triage["confidence"] >= 0.6:
        chosen, outcome = suggested, ("Completed", f"Routed to {suggested['name']} ({triage['confidence']:.0%} confidence). {triage['reason']}")
    elif len(for_category) == 1:
        chosen, outcome = for_category[0], ("Completed", f"Routed to {for_category[0]['name']}, the only department handling this category.")
    elif suggested:
        chosen, outcome = suggested, ("Uncertain", f"Suggested {suggested['name']} with low confidence ({triage['confidence']:.0%}). {triage['reason']}")
        note = f"Confirm that {suggested['name']} owns this case before accepting it."
    elif for_category:
        chosen = for_category[0]
        names = ", ".join(d["name"] for d in for_category)
        outcome = ("Uncertain", f"Several departments handle this category ({names}); suggested {chosen['name']}.")
        note = f"Check which of {names} owns this location."
    else:
        chosen, outcome = None, ("Uncertain", "No department matches this category. Needs manual routing.")
        note = "Assign a department manually."
    official = any(d.get("origin") == "olostep" for d in departments)
    source = " (from the city's official website, read with Olostep)" if official else ""
    steps.append(step("routing", outcome[0], outcome[1] + source if chosen else outcome[1],
                      tool=("Gemini + " if triage["ok"] else "") + ("official directory via Olostep" if official else "routing rules")))
    return {"department": chosen, "routing_note": note, "steps": steps}


async def ownership(state: IntakeState) -> dict:
    steps = list(state["steps"])
    department = state.get("department")
    if department:
        steps.append(step("ownership", "Completed",
                          f"Ownership confirmed automatically: {department['name']} handles this type of complaint "
                          "according to the city's official department directory. An officer is assigned next.",
                          tool="Official directory (Olostep) + routing rules"))
    else:
        steps.append(step("ownership", "Blocked", "Waiting for an official to assign a department."))
    return {"steps": steps}


async def persist_new(state: IntakeState) -> dict:
    triage, department, match = state["triage"], state.get("department"), state.get("match")
    point = {"lat": state.get("lat"), "lon": state.get("lon")}
    async with get_pool().connection() as conn:
        async with conn.transaction():
            cur = await conn.execute(
                f"""insert into public.incidents
                      (title, summary, category, sub_issue, severity, status, jurisdiction_id, department_id,
                       location_text, location, agent_recommendation, due_at, ownership_confirmed)
                    values (%(title)s, %(summary)s, %(category)s::public.issue_category, %(sub_issue)s,
                            %(severity)s::public.severity, %(status)s::public.incident_status, %(jurisdiction_id)s, %(department_id)s,
                            %(location_text)s, {_POINT}, %(note)s, now() + make_interval(hours => %(sla)s), %(owned)s)
                    returning id, ref""",
                {**point, "title": state["title"][:160], "summary": triage["summary"], "category": triage["category"],
                 "sub_issue": triage["sub_issue"], "severity": triage["severity"],
                 "jurisdiction_id": state["jurisdiction"]["id"] if state.get("jurisdiction") else None,
                 "department_id": department["id"] if department else None,
                 "location_text": state["location_text"][:300], "note": state.get("routing_note"),
                 "sla": (department or {}).get("sla_hours") or SLA_HOURS_BY_SEVERITY[triage["severity"]],
                 # Routed from the official directory: the department owns it at once (no manual "accept").
                 "status": "in_progress" if department else "under_review", "owned": bool(department)},
            )
            incident = await cur.fetchone()
            await _insert_report(conn, state, incident["id"], link_reason=None)
            for item in triage["work_items"]:
                await conn.execute("insert into public.scope_items (incident_id, description) values (%s, %s)", (incident["id"], item))

            await add_event(conn, incident["id"], "Citizen", "Issue reported.", state["user_id"])
            routed = f"routed to {department['name']}" if department else "awaiting manual routing"
            await add_event(conn, incident["id"], "Agent",
                            f"Classified as {triage['sub_issue']} ({triage['severity']} priority) and {routed}.")
            if department:
                await add_event(conn, incident["id"], "Agent",
                                f"{department['name']} confirmed as responsible from the official department directory.")
            if match and match["status"] == "closed":
                await conn.execute("update public.incidents set reopening_requested = true, version = version + 1 where id = %s", (match["id"],))
                await add_event(conn, match["id"], "Agent",
                                f"New report {incident['ref']} suggests this issue persists. Reopening recommended for official review.")
            assignee = await assign_officer(conn, incident["id"], department["id"]) if department else None
            await save_steps(conn, incident["id"], state["steps"])
            await notify_reporters(conn, incident["id"], f"Report received: {incident['ref']}",
                                   f"Your report \"{state['title'][:60]}\" was {routed}.", sms=True)
            if assignee is None:  # the assigned officer already got "assigned to you"
                await notify_department(conn, department["id"] if department else None, incident["id"],
                                        f"New case {incident['ref']}" if department else f"Case {incident['ref']} needs routing",
                                        f"{triage['sub_issue']} at {state['location_text'][:80]} ({triage['severity']} priority).")
    return {"result_ref": incident["ref"], "linked": False}


async def persist_link(state: IntakeState) -> dict:
    match = state["match"]
    async with get_pool().connection() as conn:
        async with conn.transaction():
            await _insert_report(conn, state, match["id"], link_reason=match["reason"])
            added = ""
            if match["relation"] == "new_part_of_same_incident" and match["new_work_item"]:
                await conn.execute("insert into public.scope_items (incident_id, description) values (%s, %s)",
                                   (match["id"], match["new_work_item"]))
                added = f" Added new work: {match['new_work_item']}."
            await conn.execute("update public.incidents set version = version + 1 where id = %s", (match["id"],))
            await add_event(conn, match["id"], "Citizen", "Another citizen reported this issue.", state["user_id"])
            await add_event(conn, match["id"], "Agent", f"Linked the new report to this case. {match['reason']}{added}")
            await save_steps(conn, match["id"], state["steps"])
            await notify_users(conn, [state["user_id"]], match["id"], f"Added to existing case {match['ref']}",
                               "Someone already reported this problem, so your report was joined to that case. "
                               "You will see its progress in My grievances.")
            if added:
                await notify_department(conn, match["department_id"], match["id"], f"New work on {match['ref']}", added.strip())
    return {"result_ref": match["ref"], "linked": True}


async def _insert_report(conn, state: IntakeState, incident_id: UUID, link_reason: str | None) -> None:
    photo_id = await store_clean(conn, state["image"], state["user_id"]) if state.get("image") else None
    await conn.execute(
        f"""insert into public.reports (incident_id, reporter_id, title, description, description_redacted,
                                        category_hint, location_text, location, photo_id, photo_phash, link_reason,
                                        photo_check, photo_note)
            values (%(incident_id)s, %(user_id)s, %(title)s, %(description)s, %(redacted)s,
                    %(hint)s::public.issue_category, %(location_text)s, {_POINT}, %(photo_id)s, %(phash)s, %(reason)s,
                    %(photo_check)s, %(photo_note)s)""",
        {"lat": state.get("lat"), "lon": state.get("lon"), "incident_id": incident_id, "user_id": state["user_id"],
         "title": state["title"][:160], "description": state["description"][:4000], "redacted": state["redacted"][:4000],
         "hint": state["category_hint"], "location_text": state["location_text"][:300],
         "photo_id": photo_id, "phash": state.get("phash"), "reason": link_reason,
         "photo_check": state.get("photo_check"), "photo_note": state.get("photo_note")},
    )


# ------------------------------------------------------------------ graph

def _after_classify(state: IntakeState) -> str:
    return "stop" if state.get("rejected") else "continue"


def _after_dedupe(state: IntakeState) -> str:
    match = state.get("match")
    return "link" if match and match["status"] != "closed" else "new"


def _build():
    graph = StateGraph(IntakeState)
    graph.add_node("intake", intake)
    graph.add_node("classify", classify)
    graph.add_node("dedupe", dedupe)
    graph.add_node("route", route)
    graph.add_node("ownership", ownership)
    graph.add_node("persist_new", persist_new)
    graph.add_node("persist_link", persist_link)
    graph.add_edge(START, "intake")
    graph.add_edge("intake", "classify")
    graph.add_conditional_edges("classify", _after_classify, {"stop": END, "continue": "dedupe"})
    graph.add_conditional_edges("dedupe", _after_dedupe, {"link": "persist_link", "new": "route"})
    graph.add_edge("route", "ownership")
    graph.add_edge("ownership", "persist_new")
    graph.add_edge("persist_new", END)
    graph.add_edge("persist_link", END)
    return graph.compile()


intake_graph = _build()


class ReportRejected(Exception):
    """The intake agent stopped the report (e.g. the photo does not show the problem)."""

    def __init__(self, message: str, evidence: str | None = None) -> None:
        super().__init__(message)
        self.evidence = evidence


async def run_intake(*, user_id: UUID, title: str, description: str, category: str, location: str, photo: str | None,
                     coords: tuple[float, float] | None = None, snap_note: str | None = None,
                     near: tuple[float, float] | None = None) -> dict:
    final = await intake_graph.ainvoke({
        "user_id": user_id, "title": title, "description": description, "category_hint": category,
        "location_text": location, "photo": photo, "steps": [], "coords": coords, "snap_note": snap_note, "near": near,
    })
    if final.get("rejected"):
        raise ReportRejected(final["rejected"], final.get("rejected_evidence"))
    if final.get("start_import") and final.get("jurisdiction"):
        schedule_import(final["jurisdiction"]["id"])  # after the case is saved; runs in the background
    return {"ref": final["result_ref"], "linked": final.get("linked", False)}
