# CivicResolve · GOV-01

Every grievance deserves a verified resolution.

Phase 05 adds the Agent Command Center, civic map and operational analytics. Run all commands from frontend/ with Node 24 and npm 11.

## Local development

```powershell
npm ci
npm run dev
```

Development defaults to labeled sample data. To connect locally, copy .env.example to .env.local if absent, set VITE_USE_MOCKS=false and restart Vite. VITE_API_BASE_URL defaults to http://localhost:8000/api/v1. All VITE_* settings are public. Production builds always use HTTP. Configure the API URL at build time and rewrite deep links to index.html on the static host.

| Path | View |
| --- | --- |
| / | Landing page, workflow, evidence example and staff links |
| /report | Create a demo case or download a draft when HTTP mode is enabled |
| /citizen | Citizen Portal with search, filters and grievance details |
| /citizen/:id | Case history, ownership, evidence, verification and eligible disputes |
| /officer | Officer Workspace with filterable queues and actionable workload counts |
| /officer/:id | Evidence comparison, ownership, decisions and routing history |
| /agents | Execution inspector, civic map, operational analytics and audit events |

Demo mode saves reports in sessionStorage for the current tab. Use sample information only. A reload retains reports until the tab closes. The preview shares sample records across views. No submission endpoint is agreed, so HTTP mode only downloads a local text draft. The metro scene is generated artwork and its pins are category shortcuts. The workflow and example illustrate product intent without live agent activity. Navigation provides no authorization. Authentication, live workflow mutations and a streaming event feed remain outside this phase.

## Try the citizen journey

1. Open /report. Choose a sample location, type an address or explicitly request device coordinates. Manual entry works if location permission is denied.
2. Optionally attach a JPEG, PNG or WebP up to 5 MB. The demo stores a resized JPEG copy up to 1200 pixels on its longest side. Keep any original separately. Browser storage is limited. If a save fails, remove the photo and retry.
3. Save the report and open View case. Search by its reference in My grievances or open any row and choose View full details.
4. On a new demo report, choose Simulate resolution to preview departmental confirmation and a proposed repair. Alternatively open the preloaded closed case /citizen/CR-1029.
5. A demo case awaiting approval or closed can be disputed with a reason and optional photo. Submission reopens it, retains previous evidence and approval history, and clears current approval. Agent and staff entries are illustrative. This demo eligibility rule needs backend confirmation.

The optional submit method on GrievanceService is currently implemented only by the demo adapter. The live adapter reads the list and uses the selected record for details. It does not upload files or send mutations. Agree on storage, submission, dispute and history contracts before enabling writes. The optional photo and dispute.photo fields are demo JPEG data URLs. History entries carry a date, actor and message.

## Officer demonstration

Open /officer in the same tab as a demo report. All counts reflect the loaded workspace before search and filtering. Pending assignments counts open cases with an explicitly null assignee. If assignment data is absent, the display says unavailable. Ownership counts unconfirmed open cases. Evidence review covers cases awaiting approval. Disputes are reopened cases. Outstanding tasks sums the open cases’ task lists. These groups overlap.

- CR-1043 demonstrates uncertain routing. Assign, accept or transfer to another department. Transfer clears the assignment and requires fresh ownership confirmation.
- CR-1036 shows generated sample photos with illustrative times. Request evidence or reject to return the case to active work. Submit new findings with optional evidence and confirm work completion to propose closure again. An explicit officer confirmation is required to close. The demo accepts written inspection evidence, checks the submitted location against the report and blocks missing evidence, missing submission metadata, reversed known timestamps or remaining repair tasks. Times shown are submission times, not verified image capture times.
- CR-1012 demonstrates an unsuccessful verification and a citizen dispute. Reviewing the dispute moves it to corrective work. A reopening recommendation on a closed case is advisory only. The citizen dispute flow continues to reopen eligible cases directly.
- Demo decisions update sessionStorage and refresh both workspaces. The adapter checks allowed transitions and history length to reject stale actions. It simulates multiple staff roles without authentication. Generated pictures, sample priorities, assignments, agent results and staff activity are demonstration fixtures only.

## Agent Command Center

Use /agents for execution, /agents?view=map for the map, /agents?view=analytics for counts and /agents?view=audit for security events. Select a case or open /agents?case=CR-1012 to inspect a simulated failure. Select any workflow step to inspect its last recorded event. Refresh reloads the case list. There is no remote retry action.

The demo adapter in src/services/demoOperations.ts projects examples from the current cases. Its generated stages, tool summaries, retry messages, approximate sample coordinates and four illustrative incidents are demonstration data only. A demo execution is a snapshot, not a durable log. The workflow state can remain pending after a tool completes if human approval is still required.

In HTTP mode the command center requests the existing officer list. It does not poll, execute agents or create missing events. The proposed optional fields are coordinates (latitude and longitude), execution (state, nullable activeStep and chronological events) and auditEvents. See src/types/operations.ts for accepted event kinds, states and timestamps. Absence of events does not establish that no incident occurred. Aggregates cover the current case list only. Backend authorization is required for officer records and any additional audit visibility.

The React Leaflet map accepts validated coordinates or numeric latitude/longitude location strings. It does not geocode addresses. Demo mode uses OpenStreetMap tiles by default. To avoid sending production map viewport requests to a third party, HTTP mode has no default tile provider. Configure VITE_MAP_TILE_URL with an approved tile template and VITE_MAP_ATTRIBUTION with the provider attribution at build time. Tile requests reveal the viewed area to the provider. No case text is included in the tile URL. Missing tiles leave markers and a keyboard-accessible case list available.

## Contract proposal for backend review

The existing HTTP client only reads cases. There is no officer mutation endpoint in this workspace. The optional GrievanceService.decide method and OfficerAction types are local design proposals. The optional case fields priority, assignee, reportedAt, resolution (location, submittedAt and optional photo), agent (state, summary and optional recommendation) and reopeningRequested are documented in src/types/grievance.ts. Missing fields are not supplemented with simulated events in HTTP mode. Production needs a server-authorized officer list and decisions, authenticated identities, separate closure permissions, department scope checks, audit records, version checks, validated evidence storage and stable workflow/task identifiers. The demo uses task descriptions to recognize the final approval step. Never use those strings or the UI as an authorization control.

GET /grievances?workspace=citizen or GET /grievances?workspace=officer relative to the base URL should return HTTP 200 and a JSON array, newest first. An empty array means no results. See [runtime schema and interface](src/types/grievance.ts) and [sample payloads](src/services/mock.ts). The client validates each response, displays a retry option on failure and never substitutes demo data on HTTP errors.

Each item needs a unique id, title, location, category, department, confirmed flag, status, updated date (YYYY-MM-DD), outstanding task strings, nullable evidence summary and nullable approvedBy display name. Closed records require confirmed ownership, no pending tasks, evidence and an approver. The server must enforce identity, department access, evidence verification and authorized closure. The workspace parameter expresses view preference only.

Before connecting real data, agree on authentication and CORS, scope, pagination, status and category values, evidence metadata, dispute and reopening transitions, approval permissions and the agent event format. No backend contract was available in this workspace.

## Verification

```powershell
npm run lint
npm run typecheck
npm test
$env:PLAYWRIGHT_BROWSERS_PATH = "0"
npx playwright install chromium --only-shell
npm run test:e2e
npm run build
npm run preview
```

Playwright uses local Chromium in node_modules, dedicated Vite servers on 127.0.0.1 ports 5181 (intercepted HTTP) and 5182 (demo). The browser suite covers desktop and mobile layouts with reduced motion. Vitest checks response validation and service behavior.

## Design system

Tailwind tokens and responsive styles live in src/styles/app.css, src/styles/phase2.css and src/styles/citizen.css. Inter and Manrope are served locally. The project uses a customized shadcn/ui button, Radix dialogs, Lucide icons, Motion and original SVG artwork. Keep the color-independent status labels and focus indicators when extending components.