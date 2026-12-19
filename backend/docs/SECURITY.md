# Security · OWASP mapping

We follow three OWASP references:

- **ASVS 4.0 Level 2** as the checklist for the web app
- **OWASP API Security Top 10 (2023)** for the backend API
- **OWASP Top 10 for LLM Applications (2025)** for the agent

Status: ✅ done · 🔜 planned for a later milestone

## API Security Top 10

| Risk | How we handle it | Where | Status |
| --- | --- | --- | --- |
| API1 Broken object-level authorization | Officers only see their own department's cases; checks run server-side | `api/v1/grievances.py` | ✅ |
| API2 Broken authentication | Phone OTP (CSPRNG, 5-min, single use, hashed, 5 attempts, per-number throttling); HttpOnly SameSite=Strict session cookie re-checked against the DB on every request; logout revokes server-side | `services/auth.py`, `core/security.py` | ✅ |
| API3 Broken property-level authorization | Citizens get a reduced view (no assignee, agent internals or audit) | `services/grievances.py` | ✅ |
| API4 Unrestricted resource consumption | Per-IP rate limit, 6 MB body cap, LLM daily budget, provider RPM limits | `core/ratelimit.py`, `core/middleware.py`, `services/llm/gateway.py` | ✅ |
| API5 Broken function-level authorization | Roles read from our `profiles` table, never from the token; `require_role()` dependency | `core/security.py` | ✅ |
| API6 Unrestricted access to sensitive business flows | Agent cannot close cases; closure needs an approver (DB constraint + role check); stale decisions rejected via revision check; report/OTP rate limits | `services/case_actions.py` | ✅ |
| API7 Server-side request forgery | Olostep may fetch only allowlisted official domains; IPs and credentials in URLs rejected | `services/olostep/urls.py` | ✅ |
| API8 Security misconfiguration | Security headers, strict CORS, docs disabled in production, generic error messages, production config guards | `main.py`, `core/config.py` | ✅ |
| API9 Improper inventory management | Versioned prefix `/api/v1`, single documented contract | `main.py` | ✅ |
| API10 Unsafe consumption of APIs | Olostep/LLM responses validated against schemas before use; timeouts on all calls | `services/` | ✅ |

## Web app (ASVS highlights)

| Area | Control | Status |
| --- | --- | --- |
| Data access | Row Level Security on every table, no public policies (Data API fully closed) | ✅ |
| Integrity | Append-only `case_events`, `agent_steps`, `audit_events` (DB triggers) | ✅ |
| Concurrency | Decisions carry the history length the officer saw; mismatches are refused (409) and audited | ✅ |
| Injection | Parameterised SQL only | ✅ |
| Logging | Audit log of denied access, invalid input and rejected transitions | ✅ |
| Secrets | `.env` git-ignored, `SecretStr` settings, service keys only on the server | ✅ |
| File uploads | Magic-byte type check, 5 MB / 40 MP caps, re-encoded JPEG with metadata stripped, perceptual hash for reuse | ✅ |
| CSRF | SameSite=Strict cookie + Origin check on every POST | ✅ |
| Identity data | Aadhaar checksum-validated; stored only as keyed hash + last 4 digits; phone masked in all responses | ✅ |
| Privacy | Reporter identity never in public views; phone/email/ID numbers redacted | ✅ |

## LLM Top 10

| Risk | How we handle it | Status |
| --- | --- | --- |
| LLM01 Prompt injection | Citizen and web text fenced as `<untrusted_input>`; model told never to obey it; fence can't be closed from inside | ✅ |
| LLM02 Sensitive information disclosure | PII redacted before any LLM call (free tiers may train on inputs) | ✅ |
| LLM03 Supply chain | Official SDKs only; versions frozen in `requirements.lock` | ✅ |
| LLM04 Data and model poisoning | Olostep sources limited to official domains; every source URL stored | ✅ |
| LLM05 Improper output handling | Output must validate against a strict Pydantic schema or it is discarded | ✅ |
| LLM06 Excessive agency | Agent has no tool to close, approve or delete; it records steps and recommends; approvers may override and the override is recorded | ✅ |
| LLM07 System prompt leakage | No secrets in prompts; instruction not to reveal them | ✅ |
| LLM08 Vector and embedding weaknesses | Embeddings stored server-side only; Data API closed | ✅ |
| LLM09 Misinformation | Low confidence → "Uncertain" for a human; failures → "Failed", never guessed; reused photos rejected without AI | ✅ |
| LLM10 Unbounded consumption | RPM limiters, 24h call budget, cooldown after 429, usage ledger | ✅ |

## Real-world additions

| Area | Control |
| --- | --- |
| Admin actions | Admin-only API (`require_role("admin")`); every change written to the append-only audit log as "Administrative change"; admins cannot change their own role, deactivate themselves or overwrite an existing account; role/department changes revoke the person's sessions |
| Olostep imports | Only `.gov.in` / `.nic.in` URLs are fetched or stored as sources (also for links found on pages and URLs returned by the answer engine); details from non-official sources (e.g. a helpline on a directory site) are discarded; daily cap on automatic imports protects the credit balance; scraped text reaches Gemini fenced as untrusted data and the AI returns link *numbers*, not URLs |
| Evidence integrity | Officer GPS + photo GPS/time checked against the complaint; far-away or pre-dated photos can never be "verified" |
| Notifications | Written in the same transaction as the action; SMS is optional, sent after the response and never blocks it |
| Privacy (DPDP Act 2023) | Data export and account deletion; deletion erases name, phone and Aadhaar fingerprint, replaces report text with its redacted copy and unlinks reports; logged as "Account deleted" |

