# CivicResolve · Backend

Python API + LangGraph agent that follows a public grievance from first report to verified resolution.
The React frontend in the repo root talks to this service at `/api/v1` (through the Vite proxy in development).

## Dashboards and roles

| Dashboard | Route | Who | What they do |
| --- | --- | --- | --- |
| Citizen Dashboard | `/citizen`, `/report` | citizen (self-registered) | Report issues, track *their own* cases, dispute a resolution |
| Officer Workspace | `/officer` | officer, approver, admin | Officers: own department's queue, claim, accept, transfer, submit evidence. Approvers/admins: all cases, **approve or reject closure** |
| Agent Command Center | `/agents` | approver, admin | Every agent step, civic map, analytics, security audit |
| Admin console | `/admin` | admin | Cities and their official departments (Olostep import), deadlines, staff accounts |

Everyone also has a **notification bell** (case updates), **My account** (`/account`: download or delete your
data) and the **privacy notice** (`/privacy`).

Citizens register with **name + mobile OTP + Aadhaar** (checksum-validated; only a keyed hash and the last 4 digits are stored).
Staff accounts are created in the Admin console (or `scripts/create_staff.py`); staff sign in with mobile OTP.

## What makes it work in a real city

| Need | How |
| --- | --- |
| **Any Indian city** | The first report from a new city adds it and starts a background **Olostep import**: Olostep's answer engine finds the municipal body's official site (`.gov.in`/`.nic.in` only), Olostep maps and reads its site map, Gemini matches each department to complaint types, Olostep reads department pages for phone/e-mail. Sites that can't be read directly (JavaScript-built) fall back to Olostep search inside the official site. ~10–40 credits per city, once; cases waiting for the import are routed automatically when it finishes. |
| **10 complaint types** | roads, water, drainage, street lights, garbage, parks & trees, public health & toilets, encroachment, stray animals, other. Reports may be in English, Hindi or Marathi. |
| **Deadlines** | Each case gets a response deadline (department SLA, else high 2 days / medium 5 / low 10). A background check escalates late cases: approvers + citizen at the deadline, admins at twice the time. |
| **Notifications** | Citizens and staff are told about every step that concerns them (in-app; SMS too when `NOTIFY_BY_SMS=true` with a real SMS provider). |
| **Proof on site** | Repair evidence carries the officer's phone GPS (and the photo's own GPS/time if present). Evidence taken > 500 m away, or before the complaint, cannot be "verified" by the agent. |
| **Accountability** | Department contact or city helpline shown on every case; admin actions in the audit log. |
| **Privacy (DPDP Act 2023)** | Citizens can download their data and delete their account; reports stay on the public record without their name. |

## Where Olostep is used (and where you can see it)

| Where | What Olostep does | Where it shows in the app |
| --- | --- | --- |
| **Finding a city's official website** | *Answers* endpoint: "which website belongs to this city's municipal body?" (only `.gov.in` / `.nic.in` accepted); *Search* as fallback | Admin console → Cities: live import steps + log |
| **Mapping the website** | *Maps* endpoint lists the site's pages and finds its site map | same |
| **Reading departments** | *Scrapes* the site map (from India: many government sites block foreign visitors); for JavaScript-built sites, *Search* inside the official domain + *Answers* | same, then the department table with a source link per department |
| **Department contacts** | *Scrapes* each citizen-facing department page; phone/e-mail picked out by code | Department table; phone on every case page |
| **Routing every complaint** | The agent routes only to departments from that official directory | Case pages: "Verified on nmcnagpur.gov.in · read by Olostep"; Command Center routing step: "official directory via Olostep"; report form: "Finding the responsible department · official directory read by Olostep" |
| **New cities automatically** | The first report from an unknown city starts an import in the background | Admin console (live), and the case is routed when it finishes |

Every Olostep response is cached for a week (`olostep_cache`), so repeats cost nothing. Typical cost: 10–60 credits per city, once.

## Testing on a phone

Phones on the same Wi-Fi can open the dev site. Location ("Use current location", officer GPS on evidence) only
works on secure pages, so start a second, https dev server:

```powershell
$env:DEV_HTTPS="1"; npx vite --host 0.0.0.0 --port 5174     # then open https://<laptop-wifi-ip>:5174 on the phone
```

The certificate is self-made, so the phone warns once ("Advanced → Proceed"). Add the address to `CORS_ORIGINS` in `backend/.env`.

## Folder map

```
backend/
├── run.py                      Start the server (python run.py)
├── requirements.txt / .lock    Dependencies (lock = exact versions)
├── .env.example                Every setting, documented. Copy to .env (never commit .env)
│
├── app/
│   ├── main.py                 FastAPI app: middleware, error handlers, routes
│   ├── core/
│   │   ├── config.py           Settings from .env (secrets never logged)
│   │   ├── categories.py       The 10 complaint types, default deadlines
│   │   ├── security.py         Session cookie check, roles
│   │   ├── crypto.py           Keyed hashing for sessions, OTPs, Aadhaar
│   │   ├── middleware.py       Security headers, CSRF origin check, body-size limit
│   │   └── ratelimit.py        Per-IP rate limits
│   ├── api/v1/
│   │   ├── auth.py             /auth/otp/request, /auth/otp/verify, /auth/me, /auth/logout
│   │   ├── grievances.py       GET /grievances?workspace=citizen|officer
│   │   ├── cases.py            POST /reports, /cases/{ref}/dispute, /cases/{ref}/actions, GET /departments
│   │   ├── notifications.py    GET /notifications, POST /notifications/read
│   │   ├── account.py          GET /account/export, POST /account/delete
│   │   └── admin.py            /admin/overview, /admin/cities, /admin/departments, /admin/staff
│   ├── agents/                 The AI agent (LangGraph)
│   │   ├── intake.py           intake -> classify -> duplicate -> routing -> ownership
│   │   ├── evidence.py         photo checks + Gemini vision -> waits for human approval
│   │   ├── handover.py         hand-over note when a case changes department
│   │   ├── prompts.py, schemas.py, recorder.py
│   ├── services/
│   │   ├── auth.py             OTP registration/sign-in, sessions
│   │   ├── identity.py         Phone + Aadhaar (Verhoeff) validation and masking
│   │   ├── sms.py              OTP delivery: console (dev) or Twilio
│   │   ├── case_actions.py     Officer/approver state machine (role, department, freshness checks)
│   │   ├── citizen_actions.py  Report + dispute
│   │   ├── grievances.py       Database rows -> frontend Grievance JSON
│   │   ├── media.py            Photo validation, re-encoding, reused-photo hash
│   │   ├── geo.py              OpenStreetMap geocoding (free)
│   │   ├── privacy.py          Removes phone/email/Aadhaar/PAN from text
│   │   ├── audit.py            Append-only security audit log
│   │   ├── directory.py        Olostep import of a city's official departments
│   │   ├── notifications.py    In-app (and optional SMS) notifications
│   │   ├── sla.py              Deadlines + automatic escalation (background)
│   │   ├── admin.py            Cities, departments, staff (admin console)
│   │   ├── account.py          Download / delete my data (DPDP Act)
│   │   ├── llm/                The ONLY way the app calls Gemini
│   │   └── olostep/            Reads official government websites (allowlisted, cached)
│   ├── repositories/           SQL (parameterised only)
│   └── schemas/                API shapes (mirror the frontend's Zod types)
│
├── db/migrations/              SQL applied to Supabase, in order (0001 … 0005)
├── scripts/
│   ├── check_setup.py          Tests every key in .env without printing secrets
│   ├── seed_sample.py          Imports Nagpur's real departments (Olostep) + 3 [Sample] cases
│   ├── create_staff.py         Create officer/approver/admin accounts (--demo for 4 test accounts)
│   └── e2e_flow.py             Whole lifecycle through the real API (uses ~3 Gemini requests)
├── tests/                      pytest suite (no keys or DB needed)
└── docs/SECURITY.md            OWASP mapping
```

## First-time setup (Windows, PowerShell)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env      # then fill in the values (ask the team for secrets)
.venv\Scripts\python scripts\check_setup.py --llm
```

| Setting | Notes |
| --- | --- |
| `DATABASE_URL` | Restricted `civic_api` role via the Supabase session pooler (`aws-0-ap-south-1.pooler.supabase.com:5432`, user `civic_api.bvxhliljhzdebkrwagrb`). |
| `APP_SECRET` | 32+ random characters. Changing it logs everyone out and breaks duplicate-Aadhaar detection. |
| `SMS_PROVIDER` | `console` = OTP shown in the terminal and on screen (development only). `twilio` = real SMS. |
| `GEMINI_API_KEY` | aistudio.google.com, in a Google Cloud project **without billing**. Swap keys by editing `.env` and restarting. |
| `GEMINI_MODELS` | Fallback chain, fastest first. Each model has its own free quota. |
| `OLOSTEP_API_KEY` | olostep.com dashboard |

## Run and test

```powershell
.venv\Scripts\python run.py                       # API on http://127.0.0.1:8000 (docs at /docs)
.venv\Scripts\python -m pytest -q                 # unit + security tests
.venv\Scripts\python scripts\e2e_flow.py          # full lifecycle against the running API
```

Frontend (repo root): `npx vite` → http://127.0.0.1:5173 (`.env.local`: `VITE_USE_MOCKS=false`, `VITE_API_BASE_URL=/api/v1`).

### Test accounts (development)

`python scripts\create_staff.py --demo` creates:

| Mobile | Role |
| --- | --- |
| 9000000001 | Officer, Public Health Engineering (water + drainage), Nagpur |
| 9000000002 | Officer, Electrical Department (street lights), Nagpur |
| 9000000003 | Approving official |
| 9000000004 | Administrator |

Citizens register themselves at `/register`. In development the OTP appears on screen.
OTP limits: 3 codes per number per 10 minutes, 5 wrong attempts per code.

## How we make the Gemini free tier last

1. **Code before AI:** geocoding, distances, duplicate pre-filtering and reused-photo detection are plain code.
2. **One call per decision**, never a chat loop: ~1 call per report (+1 only if a similar case exists nearby), 1 per evidence check, 1 per transfer.
3. **Response cache** (`llm_cache`): identical requests cost nothing.
4. **Model chain:** fast "lite" models first (1–3 s); if one hits its limit the next (own quota) takes over.
5. **Local rate limiter**, **24h budget cap** and a ledger of every call (`llm_calls`).

## Database

Schema in [db/migrations](db/migrations). Core idea:

| Table | Meaning |
| --- | --- |
| `incidents` | The real-world problem: one place + affected radius |
| `reports` | One citizen's message; many can link to one incident |
| `scope_items` | Pieces of work; all must be done before closure ("two gates" problem) |
| `evidence` | Proof from a department + the agent's verdict |
| `disputes`, `ownership_transfers` | Citizen challenges; hand-overs with AI notes |
| `case_events`, `agent_steps`, `audit_events` | Append-only history |
| `profiles`, `otp_challenges`, `sessions` | Accounts, OTPs (hashed), server-side sessions |
| `media` | Re-encoded photos with reuse-detection hash |
| `llm_calls`, `llm_cache`, `olostep_cache` | AI ledger and caches |

A closed incident must have an approving official (database constraint). Row Level Security is on for every
table; only the backend's restricted `civic_api` role has access.
