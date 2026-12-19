"""Hand-over note written when a case moves to another department (one Gemini call),
so the receiving team gets the full picture. Falls back to a plain factual note."""

from uuid import UUID

from app.agents import prompts
from app.agents.schemas import HandoverNote
from app.services.llm import LLMUnavailable, get_gateway


async def write_handover(*, incident_id: UUID, facts: str, open_work: list[str], reason: str) -> dict:
    try:
        note = await get_gateway().generate_json(
            purpose="handover", system=prompts.HANDOVER,
            task=f"Case facts:\n{facts}\nOpen work: {'; '.join(open_work) or 'none'}\n\nReason for transfer given by the official:",
            untrusted=reason, schema=HandoverNote, incident_id=incident_id,
        )
        return {
            "summary": note.summary.strip()[:300],
            "key_facts": [f.strip()[:200] for f in note.key_facts if f.strip()][:5],
            "open_work": [w.strip()[:200] for w in note.open_work if w.strip()][:5],
            "cautions": [c.strip()[:200] for c in note.cautions if c.strip()][:3],
            "ai": True,
        }
    except LLMUnavailable:
        return {"summary": facts.splitlines()[0][:300] if facts else "Case transferred.", "key_facts": facts.splitlines()[:5],
                "open_work": open_work[:5], "cautions": [], "ai": False}
