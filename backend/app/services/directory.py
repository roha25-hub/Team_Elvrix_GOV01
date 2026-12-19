"""Department directory import: reads a city's OFFICIAL website with Olostep and stores its
departments, so complaints from any Indian city can be routed to the right office.

    find website  -> Olostep answer ("which site is this city's municipal body?"),  (20 credits, cached)
                     falling back to Olostep search; only .gov.in / .nic.in accepted
    find index    -> Olostep map of the site, looking for its site map page   (1 credit)
    read index    -> Olostep scrape of the site map (or home page)            (1-2 credits)
    understand    -> Gemini lists departments and the complaint types each handles (1 AI call)
    contacts      -> Olostep scrape of each citizen-facing department page;   (1 credit each, max 12)
                     phone numbers and e-mails are picked out by plain code
    save          -> departments upserted with their source URL; unrouted cases re-routed

Typical cost: about 20-30 Olostep credits per city, once. Everything is cached for a week.
Runs in the background: an admin starts it, or it starts automatically the first time
someone reports a problem from a city we do not know yet.
"""

import asyncio
import json
import logging
import re
from collections import Counter
from urllib.parse import urljoin, urlsplit
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel

from app.agents.recorder import add_event, save_steps, step
from app.core.categories import CATEGORIES, Category, category_guide, guess_categories
from app.core.config import get_settings
from app.db.pool import get_pool
from app.services.llm import LLMUnavailable, get_gateway
from app.services.assignment import assign_officer
from app.services.notifications import notify_department, notify_users
from app.services.olostep import DisallowedUrl, OlostepError, ensure_allowed_url, get_olostep
from app.services.olostep.client import credit_meter

logger = logging.getLogger(__name__)

MAX_DEPARTMENTS = 40
MAX_CONTACT_PAGES = 12
_LINK = re.compile(r"\[([^\]\n]{2,120})\]\(([^)\s]+)\)")
_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+\s*(?:@|\[at\]|\(at\))\s*[A-Za-z0-9-]+(?:\s*(?:\.|\[dot\]|\(dot\))\s*[A-Za-z0-9-]+)+", re.I)
_LANDLINE = re.compile(r"(?<![\d-])(?:\+91[\s-]?)?\(?0\d{2,4}\)?[\s-]?\d{6,8}(?![\d-])")
_TOLL_FREE = re.compile(r"(?<!\d)1800[\s-]?\d{3}[\s-]?\d{3,4}(?!\d)")
_MOBILE = re.compile(r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)")

_running: set[UUID] = set()
_tasks: set[asyncio.Task] = set()


class ImportFailed(RuntimeError):
    pass


# ------------------------------------------------------------------ what Gemini returns

class FoundDepartment(BaseModel):
    link: int
    name: str
    categories: list[Category]
    responsibilities: str


class FoundZone(BaseModel):
    link: int
    name: str


class DirectoryExtract(BaseModel):
    authority_name: str
    departments: list[FoundDepartment]
    zones: list[FoundZone]
    grievance_link: int


EXTRACT_PROMPT = """You read the site map or home page of an Indian city government's official website.
Links are shown as [number] text, grouped under the headings that appear on the page.
Return:
- authority_name: the body's full official name, e.g. "Nagpur Municipal Corporation"
- departments: every link that is a DEPARTMENT of this body (max 40). For each:
  link (its number), name (in English, as written), responsibilities (one short sentence), and
  categories: the citizen complaint types it handles, chosen ONLY from these keys ([] if none,
  e.g. finance, elections, legal, records):
""" + category_guide() + """
- zones: links to zone or ward offices (max 20), with link number and name
- grievance_link: the number of the city's own online complaint / grievance page, or 0
Use only what is on the page. Never invent departments or link numbers."""


# ------------------------------------------------------------------ public entry points

def schedule_import(jurisdiction_id: UUID) -> None:
    if jurisdiction_id in _running:
        return
    task = asyncio.get_running_loop().create_task(run_import(jurisdiction_id))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def resume_pending() -> None:
    """At startup: imports interrupted by a restart are started again."""
    async with get_pool().connection() as conn:
        await conn.execute("update public.jurisdictions set import_status = 'pending' where import_status = 'running'")
        cur = await conn.execute("select id from public.jurisdictions where import_status = 'pending' order by created_at limit 5")
        ids = [r["id"] for r in await cur.fetchall()]
    for jurisdiction_id in ids:
        schedule_import(jurisdiction_id)


async def ensure_jurisdiction(conn, city: str, state: str | None) -> dict:
    """Called by the intake agent for a city we have never seen. Creates the record and says
    whether to import its departments (within the daily limit). The caller starts the import
    with schedule_import() AFTER its transaction commits."""
    settings = get_settings()
    cur = await conn.execute(
        """insert into public.jurisdictions (name, city, state, import_status)
           values (%s, %s, %s, 'pending')
           on conflict (city, state) do update set city = excluded.city
           returning id, name, city, import_status, (xmax = 0) as created""",
        (city, city, state or ""))
    row = await cur.fetchone()
    start = False
    if row["created"]:
        cur = await conn.execute(
            """select count(*) as n from public.jurisdictions
               where requested_by is null and import_status <> 'manual' and created_at > now() - interval '1 day'""")
        recent = (await cur.fetchone())["n"]
        if settings.directory_auto_import and settings.olostep_api_key and recent <= settings.directory_auto_import_daily_limit:
            start = True
        else:
            await conn.execute("update public.jurisdictions set import_status = 'manual', import_error = %s where id = %s",
                               ("Automatic import is off or its daily limit was reached; an admin can start the import.", row["id"]))
    return {"id": row["id"], "name": row["name"], "city": row["city"],
            "import_status": "manual" if row["created"] and not start else row["import_status"], "start_import": start}


# ------------------------------------------------------------------ the import

async def run_import(jurisdiction_id: UUID) -> None:
    _running.add(jurisdiction_id)
    meter: list[int] = []
    credit_meter.set(meter)
    try:
        async with get_pool().connection() as conn:
            cur = await conn.execute(
                """update public.jurisdictions set import_status = 'running', import_error = null,
                          import_stage = 'website', import_log = '[]'::jsonb
                   where id = %s returning id, city, state, website, requested_by""", (jurisdiction_id,))
            j = await cur.fetchone()
        if j is None:
            return
        try:
            result = await _collect(j)
        except (ImportFailed, OlostepError, DisallowedUrl) as exc:
            await _fail(j, str(exc), sum(meter))
            return
        await _save(j, result, sum(meter))
    except Exception:
        logger.exception("Directory import crashed for %s", jurisdiction_id)
        try:
            await _fail({"id": jurisdiction_id, "requested_by": None, "city": "this city"},
                        "Unexpected error during import. Try again later.", sum(meter))
        except Exception:
            logger.exception("Could not record the failed import")
    finally:
        _running.discard(jurisdiction_id)


async def progress(jurisdiction_id: UUID, stage: str | None, message: str) -> None:
    """Live progress for the admin console: current stage + a log line. Never fails the import."""
    try:
        async with get_pool().connection() as conn:
            await conn.execute(
                """update public.jurisdictions set import_stage = coalesce(%s, import_stage),
                          import_log = import_log || jsonb_build_array(jsonb_build_object('stage', %s::text, 'message', %s::text, 'at', now()))
                   where id = %s""", (stage, stage, message[:300], jurisdiction_id))
    except Exception:
        logger.debug("Could not record import progress", exc_info=True)


async def _collect(j: dict) -> dict:
    olostep = get_olostep()
    jid = j["id"]
    if j["website"]:
        website = j["website"]
        await progress(jid, "website", f"Using the official website given by the admin: {website}")
    else:
        await progress(jid, "website", f"Asking Olostep which website belongs to {j['city']}'s municipal body…")
        website = await find_website(j["city"], j["state"])
        await progress(jid, "website", f"Olostep found the official website: {website}")
    website = ensure_allowed_url(website, olostep.allowed_domains)
    root = f"{urlsplit(website).scheme}://{urlsplit(website).netloc}/"

    # 1. Find the page that lists departments: the site map if there is one.
    await progress(jid, "map", f"Olostep is mapping {urlsplit(root).hostname}…")
    try:
        urls = await olostep.map(root, search_query="site map departments", top_n=40)
    except OlostepError:
        urls = []
    index = next((u for u in urls if re.search(r"site-?map(?!\.xml)", u.lower()) and not u.lower().endswith((".xml", ".pdf"))), None)
    pages = [index, root] if index else [root]
    await progress(jid, "map", f"Olostep mapped {len(urls)} pages; "
                               + (f"site map found: {index}" if index else "no site map, reading the home page"))

    links: list[tuple[str, str]] = []
    lines: list[str] = []
    helpline = None
    for page in pages:
        try:
            markdown = await _markdown(page)
        except OlostepError:
            if page == pages[-1] and not links:
                raise
            continue
        page_links, page_lines = compact_page(markdown, page, start=len(links))
        await progress(jid, "read", f"Olostep read {page}: {len(page_links)} official links")
        links += page_links
        lines += page_lines
        helpline = helpline or _first(_TOLL_FREE, markdown)
        if len(links) >= 25:
            break
    if len(links) < 15:
        # Sites built with JavaScript (or that block robots) give almost nothing to read.
        # Ask Olostep's web-answer engine instead, and keep only official URLs.
        await progress(jid, "read", "The site is built with JavaScript and cannot be read directly; "
                                    "searching inside the official site with Olostep…")
        links, lines = await _discover_departments(j["city"], j["state"], root)
        await progress(jid, "read", f"Olostep search and web answer found {len(links)} department pages")
    if not links:
        raise ImportFailed("The official website could not be read (no departments found).")

    await progress(jid, "match", "Gemini is matching each department to the complaint types it handles…")
    extract = await _understand(lines, links, j["city"])
    departments, seen = [], set()
    for d in extract["departments"]:
        if not (1 <= d["link"] <= len(links)) or d["name"].lower() in seen:
            continue
        seen.add(d["name"].lower())
        departments.append({**d, "url": links[d["link"] - 1][1]})
    departments = departments[:MAX_DEPARTMENTS]
    if sum(1 for d in departments if d["categories"]) < 4 and len(links) >= 15:
        # The page was readable but is not a department list (e.g. a news-heavy home page):
        # look deeper with Olostep and merge what it finds.
        await progress(jid, "read", f"Only {len(departments)} department(s) on that page; "
                                    "searching inside the official site with Olostep…")
        more_links, more_lines = await _discover_departments(j["city"], j["state"], root)
        if more_links:
            await progress(jid, "match", "Gemini is matching the departments Olostep found…")
            more = await _understand(more_lines, more_links, j["city"])
            for d in more["departments"]:
                if 1 <= d["link"] <= len(more_links) and d["name"].lower() not in seen:
                    seen.add(d["name"].lower())
                    departments.append({**d, "url": more_links[d["link"] - 1][1]})
            departments = departments[:MAX_DEPARTMENTS]
    if not departments:
        raise ImportFailed("No departments were found on the official website.")

    fill_category_gaps(departments)
    handles = sum(1 for d in departments if d["categories"])
    await progress(jid, "match", f"{len(departments)} departments found; {handles} handle citizen complaints")
    await progress(jid, "contacts", "Olostep is reading department pages for phone numbers and e-mails…")
    head_office = await _add_contacts(departments)
    found = sum(1 for d in departments if d.get("phone") or d.get("email"))
    await progress(jid, "contacts", f"Contacts found for {found} department(s)")
    await progress(jid, "save", "Saving the directory and routing any waiting cases…")
    helpline = helpline or head_office
    zones = [{"name": z["name"][:80], "url": links[z["link"] - 1][1]}
             for z in extract["zones"] if 1 <= z["link"] <= len(links)][:20]
    grievance = links[extract["grievance_link"] - 1][1] if 1 <= extract["grievance_link"] <= len(links) else None
    authority = extract["authority_name"][:160]
    if j["city"].lower() not in authority.lower():
        authority = f"{j['city']} {authority or 'Municipal Corporation'}".strip()
    return {"website": root, "authority": authority, "departments": departments,
            "zones": zones, "grievance_url": grievance, "helpline": helpline, "ai": extract["ai"]}


_AGGREGATORS = ("data.gov.in", "mybharat.gov.in", "india.gov.in", "services.india.gov.in", "egazette.gov.in", "mahatenders.gov.in")
_LOCAL_BODY = re.compile(r"municipal corporation|municipal council|nagar nigam|mahanagar ?palika|nagar palika|"
                         r"nagar parishad|municipality|corporation", re.I)


async def _discover_departments(city: str, state: str | None, root: str) -> tuple[list[tuple[str, str]], list[str]]:
    """For sites that cannot be read directly: search INSIDE the official site for department
    pages, then ask Olostep's web-answer engine for any department the search missed."""
    olostep = get_olostep()
    host = (urlsplit(root).hostname or "").removeprefix("www.")
    links: list[tuple[str, str]] = []
    names: set[str] = set()
    lines = ["## Department pages found on the official website"]

    def add(name: str, url: str, note: str = "") -> None:
        key = re.sub(r"[^a-z]", "", name.lower().replace("department", ""))
        if not name or not key or key in names:
            return
        names.add(key)
        links.append((name[:120], url))
        lines.append(f"[{len(links)}] {name[:120]}" + (f" - {note}" if note else ""))

    try:
        data = await olostep.search(f"{city} municipal corporation department", limit=25, include_domains=[host])
        for link in (data.get("result") or {}).get("links") or []:
            url, title = link.get("url") or "", (link.get("title") or "").split("|")[0].strip()
            if url.lower().endswith((".pdf", ".doc", ".docx", ".xls")) or "login" in url.lower():
                continue
            try:
                url = ensure_allowed_url(url, olostep.allowed_domains)
            except DisallowedUrl:
                continue
            add(title, url)
    except OlostepError:
        logger.info("Site search failed for %s", city)

    where = f"{city}, {state}" if state else city
    try:
        data = await olostep.answer(
            f"List the departments of the municipal corporation or council of {where}, India (official website {root}) "
            "that handle citizen complaints and civic services (roads, water supply, drainage, street lights, solid waste, "
            "gardens, health, encroachment, stray animals and others). For each give its name, what it handles, and its "
            "official web page URL if one exists.",
            json_format={"departments": [{"name": "", "handles": "", "page_url": ""}]})
        found = json.loads((data.get("result") or {}).get("json_content") or "{}")
    except (OlostepError, ValueError):
        found = {}
    lines.append("## Departments named by Olostep's web answer (own page unknown unless given)")
    for d in (found.get("departments") or [])[:MAX_DEPARTMENTS]:
        name = str(d.get("name") or "").strip()
        if name.upper() == "NOT_FOUND":
            continue
        try:
            url = ensure_allowed_url(str(d.get("page_url") or ""), olostep.allowed_domains)
        except DisallowedUrl:
            url = root
        handles = str(d.get("handles") or "").strip()[:200]
        add(name, url, "" if handles.upper() == "NOT_FOUND" else handles)
    return links, lines


_AGGREGATORS = ("data.gov.in", "mybharat.gov.in", "india.gov.in", "services.india.gov.in", "egazette.gov.in", "mahatenders.gov.in")
_LOCAL_BODY = re.compile(r"municipal corporation|municipal council|nagar nigam|mahanagar ?palika|nagar palika|"
                         r"nagar parishad|municipality|corporation", re.I)


async def _answer_departments(city: str, state: str | None, root: str) -> tuple[list[tuple[str, str]], list[str]]:
    olostep = get_olostep()
    where = f"{city}, {state}" if state else city
    try:
        data = await olostep.answer(
            f"List the departments of the municipal corporation or council of {where}, India (official website {root}) "
            "that handle citizen complaints and civic services (roads, water supply, drainage, street lights, solid waste, "
            "gardens, health, encroachment, stray animals and others). For each give its name, what it handles, and its "
            "official web page URL if one exists.",
            json_format={"departments": [{"name": "", "handles": "", "page_url": ""}]})
        found = json.loads((data.get("result") or {}).get("json_content") or "{}")
    except (OlostepError, ValueError):
        return [], []
    links: list[tuple[str, str]] = []
    lines = ["## Departments (from Olostep web answer; links only from the official website)"]
    for d in (found.get("departments") or [])[:MAX_DEPARTMENTS]:
        name = str(d.get("name") or "").strip()[:120]
        if not name or name.upper() == "NOT_FOUND":
            continue
        try:
            url = ensure_allowed_url(str(d.get("page_url") or ""), olostep.allowed_domains)
        except DisallowedUrl:
            url = root  # department confirmed by the web answer; its own page is unknown
        handles = str(d.get("handles") or "").strip()[:200]
        links.append((name, url))
        lines.append(f"[{len(links)}] {name}" + (f" - {handles}" if handles and handles.upper() != "NOT_FOUND" else ""))
    return links, lines


async def find_website(city: str, state: str | None) -> str:
    """The city's urban local body (municipal corporation / council), not the district office."""
    olostep = get_olostep()
    where = f"{city}, {state}, India" if state else f"{city}, India"
    try:
        data = await olostep.answer(
            f"What is the official website of the municipal corporation or municipal council (the urban local body) "
            f"that governs {where}? Not the district collector's website.",
            json_format={"body_name": "", "website": ""})
        found = json.loads((data.get("result") or {}).get("json_content") or "{}")
        website = ensure_allowed_url(str(found.get("website") or ""), olostep.allowed_domains)
        return f"https://{urlsplit(website).hostname}/"
    except (OlostepError, DisallowedUrl, ValueError):
        logger.info("Olostep answer did not give an official website for %s; trying search", city)

    data = await olostep.search(f"{city} municipal corporation official website {state or ''}".strip(), limit=8)
    scores: Counter = Counter()
    key = re.sub(r"[^a-z]", "", city.lower())[:5]
    for link in (data.get("result") or {}).get("links") or []:
        parts = urlsplit(link.get("url") or "")
        host = (parts.hostname or "").lower().removeprefix("www.")
        if not host or host.endswith(_AGGREGATORS):
            continue
        text = f"{link.get('title') or ''} {link.get('description') or ''}"
        scores[host] += 1
        if _LOCAL_BODY.search(link.get("title") or ""):
            scores[host] += 2
        if parts.path.strip("/") in ("", "en", "hi", "mr", "index.php", "home"):
            scores[host] += 3   # the body's own home page, not a page about it on another site
        if re.search(r"\bdistrict\b|collector", text, re.I) and not _LOCAL_BODY.search(host):
            scores[host] -= 2
        if key and key in host.replace(".", ""):
            scores[host] += 1
    if not scores:
        raise ImportFailed(f"No official .gov.in / .nic.in website was found for {city}. Add the website address manually.")
    host = scores.most_common(1)[0][0]
    return f"https://{host}/"


def compact_page(markdown: str, page_url: str, *, start: int = 0) -> tuple[list[tuple[str, str]], list[str]]:
    """Shrinks a scraped page to headings + numbered links (fewer AI tokens, and the AI picks
    link numbers instead of retyping URLs, so it cannot invent or mangle an address)."""
    allowed = get_settings().olostep_domain_list
    links: list[tuple[str, str]] = []
    lines: list[str] = []
    seen_urls: set[str] = set()
    seen_text: set[str] = set()
    for raw in markdown.splitlines():
        line = raw.strip().lstrip("*-# ").strip()
        if not line or set(line) <= set("=-"):
            continue
        found = list(_LINK.finditer(line))
        if not found:
            if len(line) <= 60 and line not in seen_text and not line.startswith("!["):
                seen_text.add(line)
                lines.append(f"## {line}")
            continue
        for match in found:
            text, href = match.group(1).strip(), match.group(2).strip()
            if href.startswith(("#", "mailto:", "tel:", "javascript:")) or text.startswith("!"):
                continue
            url = urljoin(page_url, href)
            try:
                url = ensure_allowed_url(url, allowed)
            except DisallowedUrl:
                continue  # only official pages may become department sources
            if url in seen_urls:
                continue
            seen_urls.add(url)
            links.append((text, url))
            lines.append(f"[{start + len(links)}] {text}")
    return links[:400], lines[:900]


async def _understand(lines: list[str], links: list[tuple[str, str]], city: str) -> dict:
    page = "\n".join(lines)[:24000]
    try:
        result = await get_gateway().generate_json(
            purpose="directory", system=EXTRACT_PROMPT, task=f"City: {city}\nOfficial website page:", untrusted=page,
            schema=DirectoryExtract)
        return {"authority_name": result.authority_name.strip(), "ai": True,
                "departments": [{"link": d.link, "name": d.name.strip()[:120], "categories": list(dict.fromkeys(d.categories)),
                                 "responsibilities": d.responsibilities.strip()[:300]} for d in result.departments],
                "zones": [{"link": z.link, "name": z.name.strip()} for z in result.zones],
                "grievance_link": result.grievance_link}
    except LLMUnavailable:
        logger.warning("Gemini unavailable for directory import; using keyword matching")
        departments = [{"link": i, "name": text[:120], "categories": guess_categories(text), "responsibilities": ""}
                       for i, (text, _) in enumerate(links, 1) if "department" in text.lower() or "dept" in text.lower()]
        zones = [{"link": i, "name": text} for i, (text, _) in enumerate(links, 1) if re.search(r"\bzone\b", text.lower())]
        return {"authority_name": "", "departments": departments, "zones": zones, "grievance_link": 0, "ai": False}


async def _markdown(url: str) -> str:
    data = await get_olostep().scrape(url)
    return ((data.get("result") or {}).get("markdown_content") or "")


async def _add_contacts(departments: list[dict]) -> str | None:
    """Fills each department's phone / e-mail. Returns the head-office number (site footer), if any."""
    targets, seen = [], set()
    for d in departments:
        if d["categories"] and d["url"] not in seen and urlsplit(d["url"]).path.strip("/"):
            seen.add(d["url"])
            targets.append(d)
    targets = targets[:MAX_CONTACT_PAGES]
    gate = asyncio.Semaphore(3)

    async def one(d: dict) -> None:
        async with gate:
            try:
                markdown = await _markdown(d["url"])
            except (OlostepError, DisallowedUrl):
                return
        d["email"] = pick_email(markdown)
        d["phone"] = pick_phone(markdown)

    await asyncio.gather(*(one(d) for d in targets))

    # A number or e-mail on most department pages is the site footer (the head office),
    # not that department's own contact: drop it from the departments.
    head_office = None
    for key in ("phone", "email"):
        counts = Counter(d.get(key) for d in targets if d.get(key))
        common = {value for value, n in counts.items() if n >= 3}
        if key == "phone" and common:
            head_office = counts.most_common(1)[0][0]
        for d in targets:
            if d.get(key) in common:
                d[key] = None
    return head_office


def pick_email(text: str) -> str | None:
    found = []
    for m in _EMAIL.finditer(text):
        email = re.sub(r"\s*(\[at\]|\(at\))\s*", "@", m.group(0), flags=re.I)
        email = re.sub(r"\s*(\[dot\]|\(dot\))\s*", ".", email, flags=re.I).replace(" ", "").lower()
        if re.fullmatch(r"[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+", email):
            found.append(email)
    official = [e for e in found if e.endswith((".gov.in", ".nic.in"))]
    return (official or found or [None])[0]


def pick_phone(text: str) -> str | None:
    for pattern in (_TOLL_FREE, _LANDLINE, _MOBILE):
        for match in pattern.finditer(text):
            value = re.sub(r"\s+", " ", match.group(0)).strip()
            digits = re.sub(r"\D", "", value).removeprefix("91")
            if 10 <= len(digits) <= 11:
                return value[:40]
    return None


def fill_category_gaps(departments: list[dict]) -> None:
    """Every complaint type should have somewhere to go: a category no department claimed
    is given to the department whose name matches its keywords (e.g. stray animals -> Health)."""
    claimed = {c for d in departments for c in d["categories"]}
    for key in CATEGORIES:
        if key in claimed:
            continue
        # most specialised match first; "engineering" departments build things, they don't handle animals or hygiene
        candidates = sorted(
            (d for d in departments
             if (key in guess_categories(d["name"]) or (key == "other" and "general administration" in d["name"].lower()))
             and not (key in ("animals", "sanitation") and "engineering" in d["name"].lower())),
            key=lambda d: len(d["categories"]))
        if candidates:
            candidates[0]["categories"] = [*candidates[0]["categories"], key]


def _first(pattern: re.Pattern, text: str) -> str | None:
    match = pattern.search(text)
    return re.sub(r"\s+", " ", match.group(0)).strip()[:40] if match else None


def department_code(name: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", name.upper())
    words = [w for w in words if w not in {"DEPARTMENT", "DEPT", "OF", "AND", "THE"}] or words
    return "-".join(words)[:40] or "DEPT"


# ------------------------------------------------------------------ saving

async def _save(j: dict, result: dict, credits: int) -> None:
    async with get_pool().connection() as conn:
        async with conn.transaction():
            for d in result["departments"]:
                await conn.execute(
                    """insert into public.departments
                         (jurisdiction_id, code, name, categories, responsibilities, contact_email, contact_phone,
                          source_url, origin, active)
                       values (%s, %s, %s, %s::public.issue_category[], %s, %s, %s, %s, 'olostep', true)
                       on conflict (jurisdiction_id, code) do update set
                         name = excluded.name, categories = excluded.categories,
                         responsibilities = coalesce(nullif(excluded.responsibilities, ''), public.departments.responsibilities),
                         contact_email = excluded.contact_email, contact_phone = excluded.contact_phone,
                         source_url = excluded.source_url, origin = 'olostep'""",
                    (j["id"], department_code(d["name"]), d["name"], d["categories"], d["responsibilities"] or None,
                     d.get("email"), d.get("phone"), d["url"]))
            await conn.execute(
                """update public.jurisdictions set name = %s, website = %s, zones = %s, grievance_url = %s,
                          helpline = coalesce(%s, helpline), import_status = 'ready', import_error = null, import_stage = null,
                          ingested_at = now(), import_credits = coalesce(import_credits, 0) + %s
                   where id = %s""",
                (result["authority"], result["website"], Jsonb(result["zones"]), result["grievance_url"],
                 result["helpline"], credits, j["id"]))
            routed = await reroute_unassigned(conn, j["id"])
            await conn.execute(
                """update public.jurisdictions set import_log = import_log || jsonb_build_array(jsonb_build_object(
                     'stage', 'save', 'message', %s::text, 'at', now())) where id = %s""",
                (f"Done: {len(result['departments'])} departments saved, {routed} waiting case(s) routed, "
                 f"{credits} Olostep credits used.", j["id"]))
            handled = sum(1 for d in result["departments"] if d["categories"])
            if j.get("requested_by"):
                await notify_users(conn, [j["requested_by"]], None, f"{j['city']} directory imported",
                                   f"{len(result['departments'])} departments found ({handled} handle citizen complaints)"
                                   f" using {credits} Olostep credits. {routed} waiting case(s) routed.")
    logger.info("Imported %s departments for %s (%s credits)", len(result["departments"]), j["city"], credits)


async def _fail(j: dict, message: str, credits: int) -> None:
    async with get_pool().connection() as conn:
        await conn.execute(
            """update public.jurisdictions set import_status = 'failed', import_error = %s, import_stage = null,
                      import_credits = coalesce(import_credits, 0) + %s where id = %s""",
            (message[:500], credits, j["id"]))
        if j.get("requested_by"):
            await notify_users(conn, [j["requested_by"]], None, f"{j['city']} import failed", message[:500])
    logger.warning("Directory import failed for %s: %s", j.get("city"), message)


async def reroute_unassigned(conn, jurisdiction_id: UUID) -> int:
    """Cases that arrived before the directory existed get a department now."""
    cur = await conn.execute(
        """select id, ref, category::text as category from public.incidents
           where jurisdiction_id = %s and department_id is null and status <> 'closed'""", (jurisdiction_id,))
    cases = await cur.fetchall()
    if not cases:
        return 0
    cur = await conn.execute(
        """select id, name, categories::text[] as categories from public.departments
           where jurisdiction_id = %s and active order by cardinality(categories), name""", (jurisdiction_id,))
    departments = await cur.fetchall()
    routed = 0
    for case in cases:
        match = next((d for d in departments if case["category"] in d["categories"]), None)
        if match is None:
            continue
        await conn.execute(
            "update public.incidents set department_id = %s, agent_recommendation = null, version = version + 1 where id = %s",
            (match["id"], case["id"]))
        label = CATEGORIES[case["category"]]["label"]
        await add_event(conn, case["id"], "Agent", f"Routed to {match['name']} after the city's department list was imported.")
        await save_steps(conn, case["id"], [
            step("routing", "Completed", f"Routed to {match['name']}, which handles {label.lower()} (from the official website).",
                 tool="Olostep directory"),
            step("ownership", "Pending", f"Waiting for {match['name']} to accept ownership."),
        ])
        if await assign_officer(conn, case["id"], match["id"]) is None:
            await notify_department(conn, match["id"], case["id"], f"New case {case['ref']}",
                                    f"A {label.lower()} case was routed to your department.")
        routed += 1
    return routed
