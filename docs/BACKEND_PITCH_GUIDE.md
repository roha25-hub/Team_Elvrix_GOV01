# CivicResolve: backend, agents and security (pitch guide)

Every feature below comes with **what it does**, **one line to say to the judges** and **the files that prove it** (click a file to open it).

---

## 0. The 30-second pitch

> "A citizen takes **one photo**. Our agent checks the photo is **real**: not AI-made, not edited, not cropped. Then it writes the report, finds the **responsible department from official government websites using Olostep**, and assigns an officer. Nobody has to accept the case by hand.
> The officer fixes the problem and takes **one photo of the fix**. The agent checks it is the **same place** and that the work is really done, and a **human official gives the final approval**.
> A **Watchdog agent** catches cases that are stuck or bouncing between departments. The whole history is **tamper-proof**, using a SHA-256 hash chain like a blockchain.
> All of it runs on **free tiers**, behind **OWASP-based security**."

---

## 1. How it fits together

```
 Citizen phone / laptop                     Government side
 (React website)                            (officer, approver, admin dashboards)
        |                                          |
        +------------------ HTTPS -----------------+
                              |
                    FastAPI backend (Python)
   +------------------------------------------------------------------+
   | Security layer: headers, CSP, rate limits, sessions, roles       |
   |                                                                  |
   | AGENTS (LangGraph + Gemini)        SERVICES                      |
   |  - AI Snap + photo gate             - Olostep directory import   |
   |  - Intake (classify/route/own)      - Deadlines (SLA) + escalate |
   |  - Evidence check (fix proof)       - Auto officer assignment    |
   |  - Officer "Snap the fix"           - Live case tracker          |
   |  - Watchdog (stuck cases)           - Notifications, email OTP   |
   |  - Hand-over notes                  - Audit log                  |
   +------------------------------------------------------------------+
         |                     |                        |
   Supabase PostgreSQL    Gemini (free tier)     Olostep (official
   (+ PostGIS, RLS,       - reads photos         gov.in / nic.in
    hash chains)          - writes reports       websites only)
```

**Main entry points**
- [backend/app/main.py](../backend/app/main.py): wires the security middleware, error handlers and routes; starts the background agents (deadline check and Watchdog).
- [backend/app/api/v1/](../backend/app/api/v1/): all the HTTP routes, one file per area.
- [backend/app/agents/](../backend/app/agents/): the AI agents.
- [backend/app/services/](../backend/app/services/): business logic and connections to outside services.
- [backend/db/migrations/](../backend/db/migrations/): the database design, 12 migrations.

---

## 2. Backend features

### 2.1 AI Snap: one photo becomes a full report
- **What:** The citizen sends only a photo. The agent checks it, reads the place from the photo's GPS or the phone's location, and drafts the title, description and category. The citizen just reviews it and submits.
- **Say:** *"Filing a complaint takes one photo, not a form."*
- **Order matters:** the photo is checked **first**. A report is drafted **only** for a real photo, so no report and no AI cost for fakes.
- **Files:** [agents/snap.py](../backend/app/agents/snap.py) (`analyse`, `check_only`), route `POST /reports/snap` in [api/v1/cases.py](../backend/app/api/v1/cases.py), prompt in [agents/prompts.py](../backend/app/agents/prompts.py).

### 2.2 Photo authenticity gate: blocks AI-made, edited, cropped and blurry photos
- **Layer 1, free and instant, no AI:** reads the original file's hidden data.
  - AI labels (IPTC/C2PA "trainedAlgorithmicMedia")
  - AI tool names (Gemini, ChatGPT, Stable Diffusion settings…)
  - editor exports with no camera data
  - **cropping** (the camera recorded 4:3, but the file has a different shape)
  - tiny images

  File: [services/forensics.py](../backend/app/services/forensics.py) (`inspect`, `camera_data`).
- **Layer 2, a dedicated Gemini forensic check:** looks at the whole photo **plus 4 zoomed-in corners** to catch watermarks such as Gemini's sparkle logo. It also catches photorealistic AI images, screenshots, edits, blur and darkness. Photos with no camera data get the strictest rule. Files: [agents/authenticity.py](../backend/app/agents/authenticity.py) (`check_photo`), `corner_views` in [forensics.py](../backend/app/services/forensics.py).
- **Signed photo pass:** a photo that passes gets a signed token tied to the photo's **SHA-256 fingerprint**. The server refuses any report whose photo has no valid pass, so the check can't be skipped by calling the API directly. Files: `verify_token` in [agents/snap.py](../backend/app/agents/snap.py), [services/citizen_actions.py](../backend/app/services/citizen_actions.py).
- **If the AI is down:** photos with real camera data pass; anything else is refused as "unverified". The system never lets a photo through just because it couldn't check it.
- **Say:** *"A fake photo is stopped before a single word of the report is written."*

### 2.3 Intake agent (LangGraph): classify, de-duplicate, route, assign owner
- **Flow:** `intake → classify → (photo doesn't show the problem? STOP) → dedupe → route → ownership → save`
- A failed step **stops** the workflow. Nothing is saved for a bad report.
- **Duplicates:** the same problem nearby is linked to the existing case instead of creating a new one (PostGIS distance plus AI comparison).
- **Ownership is automatic:** the department comes from the **official directory**, and an officer is auto-assigned (the one with the fewest open cases).
- **Cost:** 1 Gemini call per report, +1 only if a similar case exists nearby.
- **Files:** [agents/intake.py](../backend/app/agents/intake.py), [services/assignment.py](../backend/app/services/assignment.py), [core/categories.py](../backend/app/core/categories.py) (14 complaint types: road, highway, water, drainage, street light, electricity, traffic, garbage, park, sanitation, health, encroachment, animals, other).

### 2.4 Olostep: official department directory for any Indian city
- **What:** For a new city, the agent:
  1. finds the city's **official** municipal website (Olostep answer/search; only .gov.in / .nic.in accepted)
  2. maps the site (Olostep map) and reads its site map (Olostep scrape)
  3. asks Gemini to list the departments and the complaints each one handles
  4. scrapes each department's page for its contacts
- It starts automatically the first time someone reports from an unknown city, or an admin can start it.
- **Cost:** about 20–30 Olostep credits per city, **once**; everything is cached for a week.
- **Say:** *"Routing isn't hard-coded: the agent learns any Indian city's departments from its official website."*
- **Files:** [services/directory.py](../backend/app/services/directory.py), [services/olostep/client.py](../backend/app/services/olostep/client.py), [services/olostep/urls.py](../backend/app/services/olostep/urls.py) (gov-only allowlist).

### 2.5 Officer "Snap the fix" + Evidence agent
- **What:** The officer takes one photo of the finished repair, and the agent writes and submits the resolution report.
- **Refusals:** the agent refuses if the photo doesn't show a repair, or shows a **different place** (compared with the citizen's photo).
- **Evidence agent (LangGraph `checks → compare → conclude`):**
  - Is this photo **recycled** from an older case? (difference hash)
  - Where and when was it taken? (GPS, time)
  - Does it match the complaint photo and every work item?
- **Say:** *"No case closes on a fake 'done' photo, and the AI never approves anything itself."*
- **Files:** [agents/resolve_snap.py](../backend/app/agents/resolve_snap.py), [agents/evidence.py](../backend/app/agents/evidence.py), route `POST /cases/{ref}/resolve-snap` in [api/v1/cases.py](../backend/app/api/v1/cases.py).

### 2.6 Human in control: approval, rejection and citizen dispute
- **What:**
  - Only an **approving official** can close a case.
  - Rejected proof goes back to the department.
  - A citizen can **dispute** a resolution, which reopens the case and restarts the deadline.
  - Each decision is checked for role, department, current state and **freshness**: if two officers act at once, the second one is stopped.
- **Say:** *"Agents do the work; a human makes the final decision. That's the OWASP agentic principle."*
- **Files:** [services/case_actions.py](../backend/app/services/case_actions.py) (the state machine), [services/citizen_actions.py](../backend/app/services/citizen_actions.py) (dispute).

### 2.7 Transfers with AI hand-over notes
- **What:** When a case moves to another department, the agent writes a hand-over note so the new team gets the full picture. The new department becomes responsible straight away.
- **Files:** [agents/handover.py](../backend/app/agents/handover.py), `_transfer` in [services/case_actions.py](../backend/app/services/case_actions.py).

### 2.8 Deadlines (SLA) and automatic escalation
- **Deadlines:** set by priority (high 2 days, medium 5, low 10) or by the department's own SLA. Checked every 10 minutes.
- **Escalation:**
  - Level 1 (late): the department, the approvers and the citizen are told.
  - Level 2 (twice the allowed time): admins are told too.
- **File:** [services/sla.py](../backend/app/services/sla.py).

### 2.9 Watchdog agent: nothing quietly stalls
- **What:** Runs **every hour**, or from the **"Run Watchdog Cycle"** button. It flags:
  - cases that have used 75% or more of their time
  - overdue cases
  - **ping-pong** cases transferred 2 or more times between departments
- **For flagged cases:**
  - Checks official city notices with Olostep (for example, roadworks), once per city per day.
  - Writes an **escalation brief** with Gemini, including a **recommended owning department** (at most 8 per run, to save quota).
  - Only one Watchdog can run at a time (database lock), and a case is re-flagged only after 24 hours.
- **Say:** *"A second agent watches the first one's cases, so nothing falls through the cracks."*
- **Files:** [agents/watchdog.py](../backend/app/agents/watchdog.py), [api/v1/watchdog.py](../backend/app/api/v1/watchdog.py), [db/migrations/0009_watchdog.sql](../backend/db/migrations/0009_watchdog.sql).

### 2.10 Tamper-proof history (SHA-256 hash chain)
- **What:**
  - Every case event and audit entry stores the hash of the entry before it, like a blockchain.
  - Editing or deleting any old entry breaks the chain, and the check shows **exactly where**.
  - There is one chain per case, plus one for the security audit log.
  - The case screen shows **"verified, SHA-256 chain"**.
- **Say:** *"Nobody, not even someone with database access, can quietly rewrite a case's history."*
- **Files:** [db/migrations/0010_hash_chain.sql](../backend/db/migrations/0010_hash_chain.sql) (triggers and `verify_case_chain`, `verify_audit_chain`), [api/v1/integrity.py](../backend/app/api/v1/integrity.py), [repositories/grievances.py](../backend/app/repositories/grievances.py).

### 2.11 Live case tracker (citizen dashboard)
- **What:**
  - 7 stages: Reported → Checked → Routed → Department responsible → Work → Proof → Closed.
  - Shows **who holds the case now**, the work items, every transfer and the deadline.
  - Warnings: overdue, at risk, ping-pong, reopened, proof rejected.
- **File:** [services/tracker.py](../backend/app/services/tracker.py) (`build_tracker`).

### 2.12 Department logins, dashboards and admin console
- **What:**
  - **One login per department** (Roads, Drainage, Health, Highways, Power, Traffic, …), each seeing only its own cases.
  - An approving official and an admin.
  - The admin adds cities (Olostep import), departments and staff, and sees AI and Olostep usage.
  - **Staff can't self-register**; only an admin creates them.
- **Files:** [services/admin.py](../backend/app/services/admin.py), [api/v1/admin.py](../backend/app/api/v1/admin.py), [scripts/create_staff.py](../backend/scripts/create_staff.py), [db/migrations/0012_department_logins.sql](../backend/db/migrations/0012_department_logins.sql).

### 2.13 Command Center: watch the agents think
- **What:** Every agent step (stage, result, timing) is stored in an append-only log and shown live to officials.
- **Files:** [agents/recorder.py](../backend/app/agents/recorder.py), `agent_steps` table in [db/migrations/0001_init.sql](../backend/db/migrations/0001_init.sql).

### 2.14 Notifications and email sign-in codes
- **Notifications:** saved in the **same database transaction** as the action, so a notification exists only if the action really happened.
- **Sign-in codes:** emailed through Gmail, using a Google Apps Script relay on the live server, because Render's free plan blocks email ports.
- **Files:** [services/notifications.py](../backend/app/services/notifications.py), [services/mailer.py](../backend/app/services/mailer.py), [scripts/gmail_relay.gs](../backend/scripts/gmail_relay.gs).

### 2.15 Citizen data rights (DPDP Act 2023)
- **What:**
  - A citizen can **download all their data** or **delete their account**.
  - On deletion, personal data is erased, but the case itself stays (without the name) so the department's work remains accountable.
- **Files:** [services/account.py](../backend/app/services/account.py), [api/v1/account.py](../backend/app/api/v1/account.py).

### 2.16 Windows desktop app (.exe)
- **What:** Double-click `CivicResolve.exe`: it starts the backend, serves the website and opens the browser. The keys are **not built into** the .exe; they're read from a `.env` file next to it.
- **Files:** [backend/desktop.py](../backend/desktop.py), [backend/scripts/build_exe.py](../backend/scripts/build_exe.py).

---

## 3. Security layers (based on the OWASP Top 10, ASVS, LLM Top 10 and Agentic Top 10)

| # | Layer | What we do | Files |
|---|---|---|---|
| 1 | **HTTP hardening** | Security headers on every response: strict Content-Security-Policy, no framing, no sniffing, no referrer. HSTS in production. Camera/location allowed only on website pages, never on the API. | [core/middleware.py](../backend/app/core/middleware.py) |
| 2 | **Request size cap** | Bodies over 6 MB are rejected **before** they reach our code. | [core/middleware.py](../backend/app/core/middleware.py) (`BodySizeLimitMiddleware`) |
| 3 | **CORS + CSRF defence** | Only exact listed websites may call the API (no `*` allowed in production). Any POST from another site's Origin is refused. | [core/middleware.py](../backend/app/core/middleware.py) (`OriginCheckMiddleware`), [main.py](../backend/app/main.py) |
| 4 | **Rate limiting** | Per-IP limit on every route (120/min), plus tighter limits on 15 sensitive routes. For example: sign-in code 6/min, report 10/hour, photo check 30/hour, Watchdog run 6/hour, account delete 5/hour. | [core/ratelimit.py](../backend/app/core/ratelimit.py), `@limiter.limit` in [api/v1/](../backend/app/api/v1/) |
| 5 | **OTP sign-in** | 6-digit code from a cryptographic random generator, valid 5 minutes, **single use**. Stored only as an HMAC hash and compared in constant time. Max 5 wrong tries per code, 3 codes per 10 minutes, 10 per day. The same answer whether or not a number is registered, so nobody can discover accounts. | [services/auth.py](../backend/app/services/auth.py) |
| 6 | **Sessions** | **HttpOnly + SameSite=Strict + Secure** cookie: JavaScript can't read it, and other sites can't send it. A signed token (HS256) **plus** a server-side session row checked on every request, so logout or deactivation is instant. 12-hour expiry. **Roles come from the database, never from the token.** | [core/security.py](../backend/app/core/security.py) |
| 7 | **Separate keys per purpose** | One master secret is split into separate keys (session, OTP, Aadhaar, photo pass), so one key can never forge another kind of value. | [core/crypto.py](../backend/app/core/crypto.py) |
| 8 | **Authorization** | Role checks (citizen / officer / approver / admin), department scope (officers act only on their own department), state machine (only valid actions), freshness check (no overwriting another officer's decision). Refused attempts are logged. | [services/case_actions.py](../backend/app/services/case_actions.py), [core/security.py](../backend/app/core/security.py) |
| 9 | **Aadhaar and phone privacy** | Aadhaar is checked with the **Verhoeff checksum** and stored only as a keyed hash plus the last 4 digits; the full number is never stored. Phones and emails are masked on screen. | [services/identity.py](../backend/app/services/identity.py), [services/auth.py](../backend/app/services/auth.py), [services/mailer.py](../backend/app/services/mailer.py) |
| 10 | **Personal data never goes to the AI** | Phone numbers, Aadhaar, emails and similar details are removed from text **before** it is sent to Gemini (free tiers may train on inputs). | [services/privacy.py](../backend/app/services/privacy.py), [services/llm/gateway.py](../backend/app/services/llm/gateway.py) |
| 11 | **File upload safety** | Only JPEG/PNG/WebP, checked by the file's real bytes, not its name. Max 5 MB and 40 megapixels (blocks "decompression bomb" images). Every photo is **re-encoded** to a clean JPEG, which removes hidden payloads and metadata. | [services/media.py](../backend/app/services/media.py) |
| 12 | **Fake photo defence** | Two-layer authenticity gate, a signed photo pass bound to the photo's SHA-256, and recycled-photo detection on repair proof. | [services/forensics.py](../backend/app/services/forensics.py), [agents/authenticity.py](../backend/app/agents/authenticity.py), [agents/snap.py](../backend/app/agents/snap.py), [agents/evidence.py](../backend/app/agents/evidence.py) |
| 13 | **AI / prompt-injection safety** (OWASP LLM Top 10) | Public text is wrapped as `<untrusted_input>` and the model is told never to obey it. AI output must match a **strict schema** or it is rejected. Every AI call is recorded in a ledger. A daily call budget (400) stops runaway use. | [services/llm/gateway.py](../backend/app/services/llm/gateway.py), [agents/schemas.py](../backend/app/agents/schemas.py) |
| 14 | **Agent limits** (OWASP Agentic) | Agents **recommend**; humans **decide** (only an approver closes a case). Agents can only fetch government websites. The Watchdog has a per-run cap and can't run twice at once. | [agents/evidence.py](../backend/app/agents/evidence.py), [agents/watchdog.py](../backend/app/agents/watchdog.py) |
| 15 | **Web-fetch safety (SSRF)** | Olostep may only open **gov.in / nic.in** websites. Raw IP addresses are refused. | [services/olostep/urls.py](../backend/app/services/olostep/urls.py) |
| 16 | **SQL injection** | Every query uses parameters, never string building. All SQL lives in one place. | [db/pool.py](../backend/app/db/pool.py), [repositories/](../backend/app/repositories/) |
| 17 | **Least-privilege database** | The API logs in as its own `civic_api` role, which **can't delete** anything except caches. Row Level Security is on for every table, and public access is revoked. | [db/migrations/0001_init.sql](../backend/db/migrations/0001_init.sql), [db/migrations/0002_api_role_and_llm_cache.sql](../backend/db/migrations/0002_api_role_and_llm_cache.sql) |
| 18 | **Append-only records** | Case history, agent steps, the audit log and Watchdog findings **can't be edited or deleted**: database triggers block it. | [0001_init.sql](../backend/db/migrations/0001_init.sql), [0009_watchdog.sql](../backend/db/migrations/0009_watchdog.sql) |
| 19 | **Tamper evidence** | SHA-256 hash chains over case history and the audit log, with database functions that verify them. | [0010_hash_chain.sql](../backend/db/migrations/0010_hash_chain.sql) |
| 20 | **Security audit log** | Refused actions, tampered session cookies, blocked photos, invalid input, admin changes and account deletions are all logged (never the submitted values). | [services/audit.py](../backend/app/services/audit.py), [main.py](../backend/app/main.py) |
| 21 | **Safe errors** | Users only see generic messages; details go to our logs. Submitted values are never echoed back, since they may contain personal data. | [main.py](../backend/app/main.py) |
| 22 | **Secrets handling** | Keys live only in a git-ignored `.env` and are held as `SecretStr`, so they never get printed. Production refuses unsafe settings (test login, `*` CORS, codes shown on screen without email). A setup checker tests keys without printing them. | [core/config.py](../backend/app/core/config.py), [scripts/check_setup.py](../backend/scripts/check_setup.py) |

---

## 4. Making free tiers last (cost engineering)

| Trick | What it saves | File |
|---|---|---|
| AI response cache | The same request is answered from the database at zero quota cost | [services/llm/gateway.py](../backend/app/services/llm/gateway.py) |
| Model chain | When one Gemini model hits its free limit, the next one is used | [services/llm/gateway.py](../backend/app/services/llm/gateway.py) |
| Local per-minute limiter | We wait instead of getting "too many requests" errors | [services/llm/ratelimit.py](../backend/app/services/llm/ratelimit.py) |
| Daily AI budget (400 calls) | Stops runaway usage | [core/config.py](../backend/app/core/config.py) |
| Photo checked before drafting | Fakes never cost a report-writing call | [agents/snap.py](../backend/app/agents/snap.py) |
| Olostep cache | The same page or question never costs credits twice | [services/olostep/client.py](../backend/app/services/olostep/client.py) |
| City directory imported once | About 20–30 credits per city, then cached | [services/directory.py](../backend/app/services/directory.py) |

---

## 5. Tech stack (one line each)

- **Frontend:** React 19 + Vite + TypeScript + Tailwind CSS + Leaflet maps + TanStack Query + Zod.
- **Backend:** Python FastAPI + **LangGraph** (agent workflows) + psycopg (async PostgreSQL) + Pillow (photos).
- **Database:** Supabase PostgreSQL + PostGIS (location), Row Level Security, hash-chain triggers.
- **AI:** Google **Gemini** free tier (reads photos, writes reports, judges evidence).
- **Web data:** **Olostep** (answer, search, map, scrape) on official government websites only.
- **Hosting:** Render (backend + website), GitHub, plus a Windows desktop .exe.

**Numbers you can quote (all checked):** 115 backend tests passing · 50 browser tests passing · 14 complaint types · 12 database migrations · 15 routes with their own extra rate limits · about 20 security layers (table above).

---

## 6. Judge questions and short answers

**"What if the AI is wrong?"**
Agents only recommend. A human official approves every closure, and citizens can dispute. Every AI step is visible in the Command Center ([agents/evidence.py](../backend/app/agents/evidence.py), [services/case_actions.py](../backend/app/services/case_actions.py)).

**"How do you stop fake or AI-generated photos?"**
Two layers. The file's hidden data catches AI labels, editor exports and crops. A dedicated AI check, with zoomed-in corners, catches watermarks and photorealistic fakes. A signed pass means the check can't be skipped ([services/forensics.py](../backend/app/services/forensics.py), [agents/authenticity.py](../backend/app/agents/authenticity.py)).

**"Why Olostep?"**
It reads **official** government websites, so routing comes from real department data and works for any Indian city, not a hard-coded list. The Watchdog also uses it for city notices ([services/directory.py](../backend/app/services/directory.py)).

**"What about prompt injection?"**
Public text is fenced as untrusted, outputs must match strict schemas, personal data is removed first, and agents can only fetch gov.in / nic.in ([services/llm/gateway.py](../backend/app/services/llm/gateway.py), [services/olostep/urls.py](../backend/app/services/olostep/urls.py)).

**"Is Aadhaar data safe?"**
We never store the full number: only a keyed hash plus the last 4 digits, after a checksum check ([services/identity.py](../backend/app/services/identity.py)).

**"Can someone change records?"**
History is append-only, and a SHA-256 chain makes any change detectable ([0010_hash_chain.sql](../backend/db/migrations/0010_hash_chain.sql)).

**"What if a department keeps passing the case?"**
The Watchdog flags ping-pong after 2 transfers and recommends the owner, and every transfer carries an AI hand-over note ([agents/watchdog.py](../backend/app/agents/watchdog.py)).

**"Will it scale?"**
Any city is added through Olostep. Duplicate reports are merged. Caches and budgets keep costs flat, and the backend is stateless behind a connection pool.

---

## 7. Be honest about limits (don't over-claim)

- We **check Aadhaar's format** (checksum); we **don't verify it with UIDAI** (that needs a government licence).
- AI-image detection is **very strong, but no detector is 100%**, which is why a human still approves closures.
- Sign-in codes go by **email** (free); SMS needs a paid gateway (future scope).
- The free Render server **sleeps after 15 minutes idle**, so open the site once before the demo.
- We run on **free tiers**: Gemini has daily limits, which our cache, model chain and budget handle.
