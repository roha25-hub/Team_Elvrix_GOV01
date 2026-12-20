"""Officer "Snap the fix": one photo of the finished repair -> the agent writes and submits
the resolution report. No typing.

    photo -> photo gate (AI-made / edited / cropped / blurry are refused, same as citizens)
          -> Gemini compares the complaint photo with the repair photo and the work items
             -> photo doesn't show a repair: refused, nothing submitted
          -> report written by the agent -> submitted as the department's resolution
          -> the normal evidence check runs (place, time, before/after) -> approving official

The agent never closes the case: an authorised official still approves the closure.
Gemini calls: 1 forensic check + 1 report (+ the usual evidence check after submission).
"""

from typing import Literal

from pydantic import BaseModel

from app.agents.snap import SnapRejected, gate, recognise
from app.core.security import CurrentUser
from app.db.pool import get_pool
from app.services.case_actions import ActionError, OfficerActionIn, perform
from app.services.llm import ImageInput, LLMUnavailable, get_gateway
from app.services.media import clean_image, to_data_url


class RepairReport(BaseModel):
    shows_repair: Literal["yes", "no", "unclear"]
    same_place: Literal["yes", "no", "unclear"]
    covered_work_items: list[int]
    photo_shows: str
    report: str


PROMPT = """You write the repair report for a municipal officer, from the officer's photo.
You may get two images: image 1 = the citizen's complaint photo (before), image 2 = the officer's
photo after the repair. If only one image is given, it is the repair photo.
- shows_repair: yes if the repair photo shows the problem fixed (e.g. pit covered, pothole filled,
  light working, garbage cleared); no if it shows the problem still there or something unrelated;
  unclear if it cannot be judged
- same_place: does the repair photo show the same spot as the complaint photo? yes | no | unclear
- covered_work_items: numbers of the listed work items the repair photo shows as done
- photo_shows: what the repair photo shows, max 15 words
- report: 2-3 factual sentences for the case file: what was done and what the photo shows.
  Write in the past tense, as the department. No guesses beyond what is visible."""


async def resolve_with_photo(user: CurrentUser, ref: str, raw: bytes, device: tuple[float, float] | None,
                             client_ip: str | None) -> dict:
    if user.id is None:
        raise ActionError("Sign in with a staff account.", 401)
    gate(raw)                                   # file data: AI labels, editor exports, crops, tiny images
    image = clean_image(raw)
    await recognise(raw, image)                 # forensic look: AI watermark, AI-made, edited, blurry...

    async with get_pool().connection() as conn:
        cur = await conn.execute(
            """select i.id, i.ref, i.title, i.department_id, d.name as department,
                      (select count(*) from public.case_events ce where ce.incident_id = i.id) as revision,
                      (select m.bytes from public.reports r join public.media m on m.id = r.photo_id
                        where r.incident_id = i.id and r.photo_check is distinct from 'mismatch'
                        order by r.created_at limit 1) as before_photo,
                      coalesce((select array_agg(s.description order by s.created_at) from public.scope_items s
                                 where s.incident_id = i.id and s.status in ('open', 'rejected')), '{}') as work
               from public.incidents i left join public.departments d on d.id = i.department_id
               where i.ref = %s""", (ref,))
        case = await cur.fetchone()
    if case is None:
        raise ActionError("Case not found.", 404)
    if user.role == "officer" and case["department_id"] != user.department_id:
        raise ActionError("This case belongs to another department.", 403)

    work = list(case["work"] or [])
    numbered = "\n".join(f"{n}. {w}" for n, w in enumerate(work, 1)) or "(no open work items)"
    images = ([ImageInput(bytes(case["before_photo"]), "image/jpeg")] if case["before_photo"] else []) \
        + [ImageInput(image.data, "image/jpeg")]
    try:
        report = await get_gateway().generate_json(
            purpose="repair-report", system=PROMPT, schema=RepairReport, images=images, incident_id=case["id"],
            task=f"Case {case['ref']}: {case['title']}\nOpen work items:\n{numbered}\n"
                 f"{'Image 1 is the complaint photo, image 2 the repair photo.' if len(images) == 2 else 'The image is the repair photo.'}")
    except LLMUnavailable as exc:
        raise SnapRejected("The AI is busy right now. Try again in a minute.", 503) from exc

    shows = report.photo_shows.strip()[:160] or "something else"
    if report.shows_repair != "yes":
        raise SnapRejected(
            f"This photo doesn't show the repair as finished (it shows {shows}). "
            "Take the photo after the work is complete, at the same spot as the complaint.",
            422, f"repair-report: shows_repair={report.shows_repair}; {shows}")
    if report.same_place == "no":
        raise SnapRejected("This photo doesn't seem to be the same place as the complaint. "
                           "Take it at the reported spot.", 422, f"repair-report: same_place=no; {shows}")

    covered = [work[n - 1] for n in report.covered_work_items if 1 <= n <= len(work)]
    note = (report.report.strip()[:600]
            + (f" Work shown as done: {'; '.join(covered)}." if covered else "")
            + " (Report written by the CivicResolve agent from the officer's photo.)")[:800]
    point = device or image.gps
    await perform(user, ref, OfficerActionIn(
        id=ref, revision=case["revision"], type="propose", note=note, photo=to_data_url(image.data), verified=True,
        latitude=point[0] if point else None, longitude=point[1] if point else None), client_ip)
    return {"ref": ref, "report": note, "photoShows": shows, "covered": covered,
            "samePlace": report.same_place, "locationSource": "phone" if device else ("photo" if image.gps else "none")}

