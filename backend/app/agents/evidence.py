"""Evidence workflow (LangGraph), run when a department submits a resolution:

    checks -> compare -> conclude

checks:  plain code - is there a photo? was this photo used before (fake/recycled proof)?
         where was it taken (officer's phone GPS or the photo's own GPS) and when?
compare: Gemini looks at the complaint photo and the repair photo against the numbered
         work items (skipped - saving quota - when there is no photo or it is reused).
conclude: stores the verdict and a recommendation. The case then WAITS for a human
         official; the agent never approves anything.
"""

from typing import TypedDict
from uuid import UUID

from langgraph.graph import END, START, StateGraph
from psycopg.types.json import Jsonb

from app.agents import prompts
from app.agents.recorder import add_event, save_steps, step
from app.agents.schemas import EvidenceVerdict
from app.db.pool import get_pool
from app.services.llm import ImageInput, LLMUnavailable, get_gateway
from app.services.media import hamming, load_bytes

REUSE_THRESHOLD = 5  # bits different out of 64
NEAR_M, FAR_M = 150, 500  # repair evidence should be taken at the reported spot

RECOMMENDATION = {
    "verified": "Evidence supports closure. Review it and approve if you are satisfied.",
    "partial": "Evidence covers only part of the work. Consider returning the case for the remaining work.",
    "not_verified": "Evidence does not show the problem fixed. Return the case for corrective work.",
    "insufficient": "Evidence is not enough to judge. Request a clear, dated photo or a site inspection.",
}
STEP_STATE = {"verified": "Completed", "partial": "Uncertain", "insufficient": "Uncertain", "not_verified": "Failed"}
LABEL = {"verified": "Verified", "partial": "Partially verified", "not_verified": "Not verified", "insufficient": "Insufficient evidence"}


class EvidenceState(TypedDict, total=False):
    incident_id: UUID
    ref: str
    location_text: str
    work_items: list[str]
    note: str
    evidence_id: UUID
    before_id: UUID | None
    after_id: UUID | None
    after_phash: str | None
    distance_m: int | None
    location_source: str | None
    taken_at: object
    reuse: str | None
    place: dict
    verdict: dict
    steps: list[dict]


async def checks(state: EvidenceState) -> dict:
    reuse = None
    if state.get("after_phash"):
        async with get_pool().connection() as conn:
            cur = await conn.execute(
                """select m.id, m.phash,
                          (select i.ref from public.reports r join public.incidents i on i.id = r.incident_id
                             where r.photo_id = m.id limit 1) as report_ref,
                          (select i.ref from public.evidence e join public.incidents i on i.id = e.incident_id
                             where e.photo_id = m.id limit 1) as evidence_ref
                   from public.media m where m.id <> %s""",
                (state["after_id"],),
            )
            for row in await cur.fetchall():
                if hamming(row["phash"], state["after_phash"]) <= REUSE_THRESHOLD:
                    if row["id"] == state.get("before_id"):
                        reuse = "The repair photo is the same picture as the citizen's complaint photo."
                    else:
                        where = row["report_ref"] or row["evidence_ref"] or "another upload"
                        reuse = f"The repair photo matches a photo already used in {where}."
                    break
    return {"reuse": reuse, "place": await _place_check(state)}


async def _place_check(state: EvidenceState) -> dict:
    """Where and when the evidence was captured, compared with the complaint."""
    distance, source = state.get("distance_m"), state.get("location_source")
    if distance is None:
        result = {"flag": False, "note": "No location attached to the evidence (no phone or photo GPS)."}
    elif distance <= NEAR_M:
        result = {"flag": False, "note": f"Captured {distance} m from the reported spot ({source})."}
    elif distance <= FAR_M:
        result = {"flag": False, "note": f"Captured {distance} m from the reported spot ({source}); confirm it is the same site."}
    else:
        far = f"{distance / 1000:.1f} km" if distance >= 1000 else f"{distance} m"
        result = {"flag": True, "note": f"Captured {far} from the reported location ({source}), so it may not show this site."}
    taken = state.get("taken_at")
    if taken is not None:
        async with get_pool().connection() as conn:
            cur = await conn.execute("select created_at from public.incidents where id = %s", (state["incident_id"],))
            reported = (await cur.fetchone())["created_at"]
        if taken < reported:
            result = {"flag": True, "note": result["note"] + " The photo was taken BEFORE the complaint was filed."}
    return result


async def compare(state: EvidenceState) -> dict:
    if not state.get("after_id"):
        return {"verdict": {"verdict": "insufficient", "same_place": "unclear", "covered": [], "missing": state["work_items"],
                            "observations": "No repair photo was submitted; only the written inspection note is available.",
                            "confidence": 0.0, "ai": False}}
    if state.get("reuse"):
        return {"verdict": {"verdict": "not_verified", "same_place": "unclear", "covered": [], "missing": state["work_items"],
                            "observations": state["reuse"] + " Recycled photos cannot prove a new repair.",
                            "confidence": 0.95, "ai": False}}

    images = []
    async with get_pool().connection() as conn:
        before = await load_bytes(conn, state.get("before_id"))
        after = await load_bytes(conn, state["after_id"])
    if before:
        images.append(ImageInput(before, "image/jpeg"))
    images.append(ImageInput(after, "image/jpeg"))
    numbered = "\n".join(f"{i}. {w}" for i, w in enumerate(state["work_items"], 1)) or "1. Fix the reported problem"
    task = (f"Case location: {state['location_text']}\n"
            f"{'Image 1 is the complaint photo, image 2 the repair photo.' if before else 'Only the repair photo is available.'}\n"
            f"Work items:\n{numbered}\n\nDepartment's inspection note:")
    try:
        result = await get_gateway().generate_json(
            purpose="evidence", system=prompts.EVIDENCE, task=task, untrusted=state["note"],
            schema=EvidenceVerdict, images=images, incident_id=state["incident_id"],
        )
    except LLMUnavailable as exc:
        return {"verdict": {"verdict": "insufficient", "same_place": "unclear", "covered": [], "missing": [],
                            "observations": "Automatic photo check unavailable; the official must review the photo personally.",
                            "confidence": 0.0, "ai": False, "error": str(exc)[:200]}}
    covered = sorted({i for i in result.covered_work_items if 1 <= i <= len(state["work_items"])})
    return {"verdict": {"verdict": result.verdict, "same_place": result.same_place, "covered": covered,
                        "missing": [m.strip()[:120] for m in result.missing if m.strip()][:5],
                        "observations": result.observations.strip()[:400],
                        "confidence": max(0.0, min(1.0, result.confidence)), "ai": True}}


async def conclude(state: EvidenceState) -> dict:
    v = dict(state["verdict"])
    place = state.get("place") or {"flag": False, "note": ""}
    if place["flag"] and v["verdict"] in ("verified", "partial"):
        v["verdict"] = "not_verified"   # a photo of the wrong place or time cannot prove this repair
        v["observations"] = f"{v['observations']} Overridden: {place['note']}"
    v["location"] = place["note"]
    label = LABEL[v["verdict"]]
    missing = f" Missing: {'; '.join(v['missing'])}." if v["missing"] and v["verdict"] != "verified" else ""
    recommendation = RECOMMENDATION[v["verdict"]] + missing
    summary = f"{state['note'][:500]} · Agent check: {label}. {v['observations']}"[:1000]
    steps = [
        step("evidence", STEP_STATE[v["verdict"]], f"{label}. {v['observations']}{missing}",
             tool="Gemini vision + duplicate-photo check" if v["ai"] else "Duplicate-photo check",
             evidence=f"Same place: {v['same_place']}; covered items: {v['covered'] or 'none'}. {place['note']}".strip(),
             retry=v.get("error")),
        step("approval", "Pending", "Waiting for an authorised official to approve or return the case."),
    ]
    async with get_pool().connection() as conn:
        async with conn.transaction():
            await conn.execute(
                """update public.evidence set verdict = %s::public.evidence_verdict, verification = %s, summary = %s
                   where id = %s""",
                (v["verdict"], Jsonb({**v, "reuse": state.get("reuse")}), summary, state["evidence_id"]),
            )
            await conn.execute("update public.incidents set agent_recommendation = %s where id = %s",
                               (recommendation[:1000], state["incident_id"]))
            await add_event(conn, state["incident_id"], "Agent", f"Evidence check: {label}. {recommendation}")
            await save_steps(conn, state["incident_id"], steps)
    return {}


def _build():
    graph = StateGraph(EvidenceState)
    graph.add_node("checks", checks)
    graph.add_node("compare", compare)
    graph.add_node("conclude", conclude)
    graph.add_edge(START, "checks")
    graph.add_edge("checks", "compare")
    graph.add_edge("compare", "conclude")
    graph.add_edge("conclude", END)
    return graph.compile()


evidence_graph = _build()


async def run_evidence(**state) -> None:
    await evidence_graph.ainvoke({**state, "steps": []})
