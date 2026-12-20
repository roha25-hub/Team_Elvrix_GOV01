import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { Link } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FolderOpen,
  Globe,
  Info,
  LayoutDashboard,
  Mail,
  MailWarning,
  MapPinned,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Timer,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  adminApi,
  type City,
  type Department,
  type Overview,
  type StaffMember,
  type StaffRole,
} from "@/services/http";
import { categories } from "@/utils/categories";
import { categoryIcons } from "@/utils/categoryIcons";
import { ImportProgress } from "@/features/ImportProgress";
import type { Grievance } from "@/types/grievance";
import { roleLabel, useSession } from "@/hooks/useSession";
import "@/styles/realworld.css";
import "@/styles/admin.css";

type Category = Grievance["category"];
type Tab = "overview" | "cities" | "staff";
const categoryKeys = Object.keys(categories) as Category[];
const OLOSTEP_FREE_CREDITS = 5000;
const STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];
const statusTone: Record<City["status"], [string, string]> = {
  ready: ["ok", "Imported"],
  pending: ["busy", "Queued"],
  running: ["busy", "Reading website…"],
  failed: ["bad", "Failed"],
  manual: ["", "Not imported"],
};
const dateTime = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

function ago(iso: string | null) {
  if (!iso) return "Never";
  const minutes = Math.max(
    0,
    Math.round((Date.now() - Date.parse(iso)) / 60000),
  );
  if (minutes < 60) return minutes <= 1 ? "Just now" : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return dateTime.format(new Date(iso));
}

export default function Admin() {
  const [tab, setTab] = useState<Tab>("overview");
  const [form, setForm] = useState<"city" | "staff" | null>(null);
  const [staffFilter, setStaffFilter] = useState<"all" | "noemail">("all");
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: ({ signal }) => adminApi.overview(signal),
    // keep refreshing while an import is running
    refetchInterval: (q) =>
      q.state.data?.cities.some(
        (c) => c.status === "pending" || c.status === "running",
      )
        ? 4000
        : 30_000,
  });
  const staff = useQuery({
    queryKey: ["admin", "staff"],
    queryFn: ({ signal }) => adminApi.staff(signal),
  });
  useEffect(() => {
    document.title = "Admin console | CivicResolve";
  }, []);
  const go = (next: Tab, open: "city" | "staff" | null = null) => {
    setTab(next);
    setForm(open);
  };

  return (
    <section className="rw-page adm">
      <div className="adm-head">
        <div>
          <p className="kicker">Administration</p>
          <h1>Admin console</h1>
          <p className="rw-lead">
            Cities, their official departments and staff accounts. Every change
            is recorded in the audit log under your name.
          </p>
        </div>
        <div className="adm-head-actions">
          <Button onClick={() => go("cities", "city")}>
            <Plus size={16} aria-hidden /> Add city
          </Button>
          <Button variant="outline" onClick={() => go("staff", "staff")}>
            <Plus size={16} aria-hidden /> Add staff
          </Button>
        </div>
      </div>

      <div className="adm-tabs" role="tablist" aria-label="Admin sections">
        {(
          [
            ["overview", "Overview", LayoutDashboard, null],
            [
              "cities",
              "Cities & departments",
              Building2,
              overview.data?.cities.length,
            ],
            ["staff", "Staff accounts", Users, staff.data?.length],
          ] as const
        ).map(([key, label, Icon, count]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => go(key)}
          >
            <Icon size={16} aria-hidden />
            {label}
            {count != null && <span className="adm-count">{count}</span>}
          </button>
        ))}
      </div>

      {overview.isError ? (
        <p className="rw-note" data-tone="bad" role="alert">
          {overview.error.message}
        </p>
      ) : !overview.data ? (
        <p className="state" role="status">
          Loading…
        </p>
      ) : tab === "overview" ? (
        <OverviewTab
          data={overview.data}
          staff={staff.data ?? []}
          go={go}
          fixEmails={() => {
            setStaffFilter("noemail");
            go("staff");
          }}
        />
      ) : tab === "cities" ? (
        <CitiesTab
          cities={overview.data.cities}
          formOpen={form === "city"}
          setFormOpen={(open) => setForm(open ? "city" : null)}
        />
      ) : (
        <StaffTab
          cities={overview.data.cities}
          staff={staff}
          filter={staffFilter}
          setFilter={setStaffFilter}
          formOpen={form === "staff"}
          setFormOpen={(open) => setForm(open ? "staff" : null)}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ overview */

function OverviewTab({
  data,
  staff,
  go,
  fixEmails,
}: {
  data: Overview;
  staff: StaffMember[];
  go: (tab: Tab, open?: "city" | "staff" | null) => void;
  fixEmails: () => void;
}) {
  const t = data.totals;
  const unrouted = data.cities.reduce((n, c) => n + c.unrouted, 0);
  const failed = data.cities.filter((c) => c.status === "failed");
  const noEmail = staff.filter((s) => s.active && !s.email).length;
  const attention: [string, string, ReactNode][] = [];
  if (t.overdue)
    attention.push([
      "bad",
      `${t.overdue} case${t.overdue === 1 ? " is" : "s are"} past the response deadline`,
      <Link className="adm-btn soft" to="/officer?queue=overdue">
        Review <ArrowRight size={14} />
      </Link>,
    ]);
  if (t.awaiting_approval)
    attention.push([
      "warn",
      `${t.awaiting_approval} repair${t.awaiting_approval === 1 ? "" : "s"} waiting for closure approval`,
      <Link className="adm-btn soft" to="/officer?queue=evidence">
        Open <ArrowRight size={14} />
      </Link>,
    ]);
  if (unrouted)
    attention.push([
      "warn",
      `${unrouted} complaint${unrouted === 1 ? "" : "s"} waiting for a department`,
      <button className="adm-btn soft" onClick={() => go("cities")}>
        Fix routing <ArrowRight size={14} />
      </button>,
    ]);
  if (failed.length)
    attention.push([
      "bad",
      `Directory import failed for ${failed.map((c) => c.city).join(", ")}`,
      <button className="adm-btn soft" onClick={() => go("cities")}>
        Retry <ArrowRight size={14} />
      </button>,
    ]);
  if (noEmail)
    attention.push([
      "warn",
      `${noEmail} staff account${noEmail === 1 ? " has" : "s have"} no email, so sign-in codes can't reach them`,
      <button className="adm-btn soft" onClick={fixEmails}>
        Add emails <ArrowRight size={14} />
      </button>,
    ]);

  const aiShare = Math.min(1, t.ai_calls_today / Math.max(1, t.aiDailyLimit));
  const creditShare = Math.min(1, t.olostep_credits / OLOSTEP_FREE_CREDITS);
  return (
    <div className="adm-stack">
      <section className="adm-card" aria-labelledby="attention">
        <h2 id="attention" className="adm-title">
          {attention.length ? (
            <AlertTriangle size={18} className="tone-warn" aria-hidden />
          ) : (
            <CheckCircle2 size={18} className="tone-ok" aria-hidden />
          )}
          Needs attention
        </h2>
        {attention.length ? (
          <ul className="adm-attention">
            {attention.map(([tone, text, action]) => (
              <li key={text} data-tone={tone}>
                <span>{text}</span>
                {action}
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-muted">
            All clear: nothing overdue, nothing waiting for routing.
          </p>
        )}
      </section>

      <div className="adm-kpis">
        <Kpi
          icon={FolderOpen}
          tone="blue"
          label="Open cases"
          value={t.open_cases}
        />
        <Kpi
          icon={Timer}
          tone={t.overdue ? "red" : "slate"}
          label="Overdue"
          value={t.overdue}
        />
        <Kpi
          icon={ClipboardCheck}
          tone={t.awaiting_approval ? "amber" : "slate"}
          label="Awaiting approval"
          value={t.awaiting_approval}
        />
        <Kpi
          icon={MapPinned}
          tone="teal"
          label="Cities"
          value={data.cities.length}
        />
        <Kpi
          icon={UserRound}
          tone="violet"
          label="Citizens"
          value={t.citizens}
        />
        <Kpi icon={ShieldCheck} tone="slate" label="Staff" value={t.staff} />
      </div>

      <section className="adm-card" aria-labelledby="usage">
        <h2 id="usage" className="adm-title">
          <Bot size={18} aria-hidden /> Free-tier usage
        </h2>
        <div className="adm-meters">
          <Meter
            label="Gemini AI calls today"
            value={`${t.ai_calls_today} / ${t.aiDailyLimit}`}
            share={aiShare}
          />
          <Meter
            label="Olostep credits used"
            value={`${t.olostep_credits.toLocaleString("en-IN")} / ${OLOSTEP_FREE_CREDITS.toLocaleString("en-IN")}`}
            share={creditShare}
          />
        </div>
      </section>

      <p className="adm-info">
        <Info size={16} aria-hidden />
        <span>
          A report from a new city adds that city automatically: Olostep reads
          its official .gov.in / .nic.in website and the agent routes the case
          once the department list is ready. Complaint types no department
          handles go to an approving official, so fix them under{" "}
          <button className="text-link" onClick={() => go("cities")}>
            Cities &amp; departments
          </button>
          .
        </span>
      </p>
    </div>
  );
}

function Kpi({
  icon: Icon,
  tone,
  label,
  value,
}: {
  icon: typeof Info;
  tone: "blue" | "red" | "amber" | "teal" | "violet" | "slate";
  label: string;
  value: number;
}) {
  return (
    <div className="adm-kpi" data-tone={tone}>
      <span className="adm-kpi-icon" aria-hidden>
        <Icon size={18} />
      </span>
      <div>
        <strong>{value.toLocaleString("en-IN")}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

function Meter({
  label,
  value,
  share,
}: {
  label: string;
  value: string;
  share: number;
}) {
  const tone = share > 0.85 ? "bad" : share > 0.6 ? "warn" : "ok";
  return (
    <div className="adm-meter">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div
        className="adm-bar"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        data-tone={tone}
      >
        <i style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ cities */

function CitiesTab({
  cities,
  formOpen,
  setFormOpen,
}: {
  cities: City[];
  formOpen: boolean;
  setFormOpen: (open: boolean) => void;
}) {
  const client = useQueryClient();
  // Start on the busiest city (the one people are actually reporting from).
  const [selected, setSelected] = useState<string | null>(
    () => [...cities].sort((a, b) => b.openCases - a.openCases)[0]?.id ?? null,
  );
  const [message, setMessage] = useState("");
  const add = useMutation({
    mutationFn: adminApi.addCity,
    onSuccess: () => {
      setMessage(
        "Import started. Reading the official website usually takes 1-4 minutes.",
      );
      client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
  const reimport = useMutation({
    mutationFn: adminApi.reimport,
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin"] }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const website = String(data.get("website") ?? "").trim();
    add.mutate(
      {
        city: String(data.get("city")).trim(),
        state: String(data.get("state")).trim(),
        ...(website ? { website } : {}),
      },
      { onSuccess: () => (e.target as HTMLFormElement).reset() },
    );
  }
  const city = cities.find((c) => c.id === selected);
  return (
    <div className="adm-stack">
      {formOpen && (
        <section className="adm-card adm-form-card" aria-labelledby="add-city">
          <div className="adm-card-head">
            <h2 id="add-city" className="adm-title">
              <Globe size={18} aria-hidden /> Add a city
              <span className="rw-chip" data-tone="busy">
                Powered by Olostep
              </span>
            </h2>
            <button
              className="adm-icon-btn"
              aria-label="Close"
              onClick={() => setFormOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <p className="adm-muted">
            Olostep finds the municipal corporation's official website and reads
            its department pages; Gemini matches each department to the
            complaint types it handles. About 10-40 Olostep credits, once.
          </p>
          <form className="rw-form" onSubmit={submit}>
            <label>
              City
              <input
                name="city"
                required
                minLength={2}
                maxLength={80}
                placeholder="e.g. Indore"
              />
            </label>
            <label>
              State / UT
              <input
                name="state"
                required
                list="states"
                placeholder="e.g. Madhya Pradesh"
              />
              <datalist id="states">
                {STATES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <label>
              Official website (optional)
              <input
                name="website"
                type="url"
                placeholder="https://…gov.in"
                maxLength={200}
              />
            </label>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Starting…" : "Import departments"}
            </Button>
          </form>
          {(add.error || message) && (
            <p
              className="rw-note"
              data-tone={add.error ? "bad" : "ok"}
              role="status"
            >
              {add.error?.message ?? message}
            </p>
          )}
        </section>
      )}

      {cities
        .filter((c) => c.status === "running" || c.status === "pending")
        .map((c) => (
          <section className="adm-card" key={c.id}>
            <h2 className="adm-title">Importing {c.city}</h2>
            <ImportProgress city={c} />
          </section>
        ))}

      <div className="adm-section-head">
        <h2>Cities</h2>
        {!formOpen && (
          <Button variant="outline" onClick={() => setFormOpen(true)}>
            <Plus size={16} aria-hidden /> Add city
          </Button>
        )}
      </div>
      <div className="adm-city-grid">
        {cities.map((c) => {
          const [tone, label] = statusTone[c.status];
          const active = selected === c.id;
          return (
            <article key={c.id} className="adm-city" data-selected={active}>
              <div className="adm-city-top">
                <strong>{c.name}</strong>
                <span className="rw-chip" data-tone={tone}>
                  {label}
                </span>
              </div>
              <span className="adm-muted">
                {c.city}, {c.state}
              </span>
              {c.website && (
                <a
                  className="adm-link"
                  href={c.website}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {new URL(c.website).hostname} <ExternalLink size={12} />
                </a>
              )}
              <dl className="adm-city-stats">
                <div>
                  <dt>Depts</dt>
                  <dd>{c.departments}</dd>
                </div>
                <div>
                  <dt>Open</dt>
                  <dd>{c.openCases}</dd>
                </div>
                <div data-tone={c.unrouted ? "bad" : undefined}>
                  <dt>Unrouted</dt>
                  <dd>{c.unrouted}</dd>
                </div>
              </dl>
              {c.helpline && (
                <span className="adm-muted adm-inline">
                  <Phone size={13} aria-hidden /> {c.helpline}
                </span>
              )}
              {c.error && <span className="adm-error">{c.error}</span>}
              <span className="adm-muted adm-small">
                {c.importedAt
                  ? `Read ${dateTime.format(new Date(c.importedAt))}`
                  : "Not read yet"}
                {c.credits != null && ` · ${c.credits} credits`}
              </span>
              <div className="adm-city-actions">
                <button
                  className="adm-btn"
                  data-kind={active ? "primary" : "soft"}
                  aria-pressed={active}
                  onClick={() => setSelected(c.id)}
                >
                  {active ? "Showing departments" : "View departments"}
                </button>
                <button
                  className="adm-btn"
                  data-kind="ghost"
                  disabled={
                    reimport.isPending ||
                    c.status === "running" ||
                    c.status === "pending"
                  }
                  onClick={() => reimport.mutate(c.id)}
                  title="Re-import: read the official website again with Olostep"
                  aria-label={
                    "Re-import " + c.city + " from its official website"
                  }
                >
                  <RefreshCw size={15} aria-hidden />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {reimport.error && (
        <p className="rw-note" data-tone="bad" role="alert">
          {reimport.error.message}
        </p>
      )}
      {city && <DepartmentsCard key={city.id} city={city} />}
    </div>
  );
}

function DepartmentsCard({ city }: { city: City }) {
  const query = useQuery({
    queryKey: ["admin", "departments", city.id, city.status],
    queryFn: ({ signal }) => adminApi.departments(city.id, signal),
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [q, setQ] = useState("");
  const all = query.data ?? [];
  const handling = all.filter((d) => d.active && d.categories.length);
  const covered = new Set(handling.flatMap((d) => d.categories));
  const missing = categoryKeys.filter((k) => !covered.has(k));
  const needle = q.trim().toLowerCase();
  const list = (showAll ? all : handling).filter(
    (d) =>
      !needle ||
      d.name.toLowerCase().includes(needle) ||
      d.categories.some((c) => categories[c][0].toLowerCase().includes(needle)),
  );
  return (
    <section className="adm-card" aria-labelledby="dept-title">
      <div className="adm-card-head">
        <h2 id="dept-title" className="adm-title">
          <Building2 size={18} aria-hidden /> {city.name}
        </h2>
      </div>
      <ImportProgress city={city} compact={city.status !== "running"} />
      {query.data && missing.length > 0 && (
        <p className="rw-note" data-tone="bad">
          No department handles:{" "}
          {missing.map((k) => categories[k][0]).join(", ")}. These reports wait
          for manual routing; edit a department to assign them.
        </p>
      )}
      <div className="adm-toolbar">
        <label className="adm-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search departments or complaint types"
            aria-label="Search departments"
          />
        </label>
        <div className="adm-seg" role="group" aria-label="Which departments">
          <button aria-pressed={!showAll} onClick={() => setShowAll(false)}>
            Handle complaints{" "}
            <span className="adm-count">{handling.length}</span>
          </button>
          <button aria-pressed={showAll} onClick={() => setShowAll(true)}>
            All <span className="adm-count">{all.length}</span>
          </button>
        </div>
      </div>
      {query.isError && (
        <p className="rw-note" data-tone="bad">
          {query.error.message}
        </p>
      )}
      {query.isPending && (
        <p className="rw-note" role="status">
          Loading departments…
        </p>
      )}
      {query.data && !list.length && (
        <p className="adm-muted">No departments match.</p>
      )}
      <ul className="adm-dept-list">
        {list.map((d) =>
          editing === d.id ? (
            <li key={d.id} className="adm-dept" data-editing>
              <DepartmentEditor d={d} done={() => setEditing(null)} />
            </li>
          ) : (
            <li key={d.id} className="adm-dept" data-inactive={!d.active}>
              <div className="adm-dept-main">
                <strong>{d.name}</strong>
                <span className="adm-muted adm-small">
                  {d.origin === "olostep"
                    ? "From official website"
                    : "Added by hand"}
                  {d.source && (
                    <>
                      {" · "}
                      <a
                        href={d.source}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        source
                      </a>
                    </>
                  )}
                  {!d.active && " · inactive"}
                </span>
                <div className="rw-chips">
                  {d.categories.length ? (
                    d.categories.map((c) => {
                      const Icon = categoryIcons[c];
                      return (
                        <span className={"adm-cat " + c} key={c}>
                          <Icon size={12} aria-hidden /> {categories[c][0]}
                        </span>
                      );
                    })
                  ) : (
                    <span className="adm-muted adm-small">
                      No complaint types (kept for transfers)
                    </span>
                  )}
                </div>
              </div>
              <dl className="adm-dept-facts">
                <div>
                  <dt>Deadline</dt>
                  <dd>{d.slaHours ? `${d.slaHours} h` : "By priority"}</dd>
                </div>
                <div>
                  <dt>Contact</dt>
                  <dd>{d.phone ?? d.email ?? "-"}</dd>
                </div>
                <div>
                  <dt>Staff</dt>
                  <dd>{d.staff}</dd>
                </div>
                <div>
                  <dt>Open</dt>
                  <dd>{d.openCases}</dd>
                </div>
              </dl>
              <button
                className="adm-btn"
                data-kind="soft"
                onClick={() => setEditing(d.id)}
              >
                Edit
              </button>
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

function DepartmentEditor({ d, done }: { d: Department; done: () => void }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (changes: Parameters<typeof adminApi.updateDepartment>[1]) =>
      adminApi.updateDepartment(d.id, changes),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["admin"] });
      done();
    },
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    save.mutate({
      categories: form.getAll("categories").map(String) as Category[],
      slaHours: Number(form.get("slaHours") || 0),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      active: form.has("active"),
    });
  }
  return (
    <form className="rw-row-editor" onSubmit={submit}>
      <strong>{d.name}</strong>
      <fieldset
        className="rw-checks"
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <legend className="sr-only">Complaint types handled</legend>
        {categoryKeys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              name="categories"
              value={k}
              defaultChecked={d.categories.includes(k)}
            />
            {categories[k][0]}
          </label>
        ))}
      </fieldset>
      <div className="rw-form">
        <label>
          Response deadline (hours, empty = by priority)
          <input
            name="slaHours"
            type="number"
            min={1}
            max={2160}
            defaultValue={d.slaHours ?? ""}
          />
        </label>
        <label>
          Phone
          <input name="phone" maxLength={40} defaultValue={d.phone ?? ""} />
        </label>
        <label>
          E-mail
          <input
            name="email"
            type="email"
            maxLength={120}
            defaultValue={d.email ?? ""}
          />
        </label>
        <label className="rw-checks">
          <span>
            <input name="active" type="checkbox" defaultChecked={d.active} />{" "}
            Active
          </span>
        </label>
      </div>
      {save.error && (
        <p className="rw-note" data-tone="bad">
          {save.error.message}
        </p>
      )}
      <div className="rw-actions">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="outline" onClick={done}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ staff */

const ROLE_ORDER: Record<StaffRole, number> = {
  admin: 0,
  approver: 1,
  officer: 2,
};

function StaffTab({
  cities,
  staff,
  filter,
  setFilter,
  formOpen,
  setFormOpen,
}: {
  cities: City[];
  staff: UseQueryResult<StaffMember[]>;
  filter: "all" | "noemail";
  setFilter: (f: "all" | "noemail") => void;
  formOpen: boolean;
  setFormOpen: (open: boolean) => void;
}) {
  const { data: me } = useSession();
  const [role, setRole] = useState<"all" | StaffRole>("all");
  const [q, setQ] = useState("");
  const people = useMemo(() => staff.data ?? [], [staff.data]);
  const noEmail = people.filter((s) => s.active && !s.email).length;
  const count = (r: StaffRole) => people.filter((s) => s.role === r).length;
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () =>
      people
        .filter((s) => role === "all" || s.role === role)
        .filter((s) => filter === "all" || (s.active && !s.email))
        .filter(
          (s) =>
            !needle ||
            [s.name, s.department, s.city, s.phone]
              .filter(Boolean)
              .some((v) => v!.toLowerCase().includes(needle)),
        )
        .sort(
          (a, b) =>
            Number(b.active) - Number(a.active) ||
            ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
            (a.department ?? "").localeCompare(b.department ?? "") ||
            (a.name ?? "").localeCompare(b.name ?? ""),
        ),
    [people, role, filter, needle],
  );
  return (
    <div className="adm-stack">
      {formOpen && (
        <CreateStaff cities={cities} close={() => setFormOpen(false)} />
      )}
      <section className="adm-card" aria-labelledby="staff-title">
        <div className="adm-card-head">
          <h2 id="staff-title" className="adm-title">
            <Users size={18} aria-hidden /> Staff
          </h2>
          {!formOpen && (
            <Button onClick={() => setFormOpen(true)}>
              <Plus size={16} aria-hidden /> Add staff
            </Button>
          )}
        </div>
        <div className="adm-toolbar">
          <label className="adm-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, department or number"
              aria-label="Search staff"
            />
          </label>
          <div className="adm-seg" role="group" aria-label="Filter by role">
            {(
              [
                ["all", "All", people.length],
                ["officer", "Officers", count("officer")],
                ["approver", "Approvers", count("approver")],
                ["admin", "Admins", count("admin")],
              ] as const
            ).map(([key, label, n]) => (
              <button
                key={key}
                aria-pressed={role === key}
                onClick={() => setRole(key)}
              >
                {label} <span className="adm-count">{n}</span>
              </button>
            ))}
          </div>
          {noEmail > 0 && (
            <button
              className="adm-filter-chip"
              aria-pressed={filter === "noemail"}
              onClick={() =>
                setFilter(filter === "noemail" ? "all" : "noemail")
              }
            >
              <MailWarning size={14} aria-hidden /> No email{" "}
              <span className="adm-count">{noEmail}</span>
            </button>
          )}
        </div>
        {staff.isError && (
          <p className="rw-note" data-tone="bad">
            {staff.error.message}
          </p>
        )}
        {staff.isPending && (
          <p className="rw-note" role="status">
            Loading staff…
          </p>
        )}
        {staff.data && !list.length && (
          <p className="adm-muted">No staff match these filters.</p>
        )}
        <ul className="adm-people">
          {list.map((s) => (
            <StaffRow key={s.id} s={s} self={s.id === me?.id} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function CreateStaff({ cities, close }: { cities: City[]; close: () => void }) {
  const client = useQueryClient();
  const [cityId, setCityId] = useState(
    cities.find((c) => c.status === "ready" && c.openCases)?.id ??
      cities.find((c) => c.status === "ready")?.id ??
      cities[0]?.id ??
      "",
  );
  const [role, setRole] = useState<StaffRole>("officer");
  const [done, setDone] = useState("");
  const departments = useQuery({
    queryKey: ["admin", "departments", cityId, "staff-form"],
    queryFn: ({ signal }) => adminApi.departments(cityId, signal),
    enabled: !!cityId,
  });
  const add = useMutation({
    mutationFn: adminApi.addStaff,
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin"] }),
  });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name")).trim();
    add.mutate(
      {
        name,
        phone: String(data.get("phone")).trim(),
        email: String(data.get("email") ?? "").trim(),
        role,
        ...(role === "officer"
          ? { departmentId: String(data.get("departmentId")) }
          : {}),
      },
      {
        onSuccess: () => {
          (e.target as HTMLFormElement).reset();
          setDone(`${name}'s account is ready. They can sign in now.`);
        },
      },
    );
  }
  const active = (departments.data ?? []).filter((d) => d.active);
  return (
    <section className="adm-card adm-form-card" aria-labelledby="add-staff">
      <div className="adm-card-head">
        <h2 id="add-staff" className="adm-title">
          <UserRound size={18} aria-hidden /> Create a staff account
        </h2>
        <button className="adm-icon-btn" aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <p className="adm-muted">
        Staff can't register themselves. They sign in with this official mobile
        number; the one-time code is emailed to the address below.
      </p>
      <form className="rw-form" onSubmit={submit} onInput={() => setDone("")}>
        <label>
          Full name
          <input name="name" required minLength={2} maxLength={120} />
        </label>
        <label>
          Official mobile number
          <input
            name="phone"
            required
            inputMode="tel"
            pattern="[0-9+ -]{10,16}"
            placeholder="98XXXXXXXX"
          />
        </label>
        <label>
          Official email (sign-in codes)
          <input
            name="email"
            type="email"
            required
            maxLength={120}
            placeholder="officer@example.com"
          />
        </label>
        <label>
          Role
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as StaffRole)}
          >
            <option value="officer">{roleLabel.officer}</option>
            <option value="approver">{roleLabel.approver}</option>
            <option value="admin">{roleLabel.admin}</option>
          </select>
        </label>
        {role === "officer" && (
          <>
            <label>
              City
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
              >
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.city}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Department
              <select name="departmentId" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {active.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <Button type="submit" disabled={add.isPending}>
          {add.isPending ? "Creating…" : "Create account"}
        </Button>
      </form>
      {(add.error || done) && (
        <p
          className="rw-note"
          data-tone={add.error ? "bad" : "ok"}
          role="status"
        >
          {add.error?.message ?? done}
        </p>
      )}
    </section>
  );
}

function initials(name: string | null) {
  return (name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function StaffRow({ s, self }: { s: StaffMember; self: boolean }) {
  const client = useQueryClient();
  const update = useMutation({
    mutationFn: (changes: Parameters<typeof adminApi.updateStaff>[1]) =>
      adminApi.updateStaff(s.id, changes),
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin", "staff"] }),
  });
  return (
    <li className="adm-person" data-inactive={!s.active}>
      <span className="adm-avatar" data-role={s.role} aria-hidden>
        {initials(s.name)}
      </span>
      <div className="adm-person-main">
        <strong>
          {s.name ?? "-"}
          {self && <span className="adm-you">You</span>}
        </strong>
        <span className="adm-muted adm-small">
          {s.phone}
          {s.department && ` · ${s.department}`}
          {s.city && ` · ${s.city}`}
        </span>
        <StaffEmail
          email={s.email ?? null}
          busy={update.isPending}
          save={(email) => update.mutate({ email })}
        />
        {update.error && (
          <span className="adm-error">{update.error.message}</span>
        )}
      </div>
      <div className="adm-person-side">
        <select
          className="adm-role"
          data-role={s.role}
          aria-label={"Role of " + (s.name ?? "staff member")}
          value={s.role}
          disabled={self || update.isPending}
          onChange={(e) => update.mutate({ role: e.target.value as StaffRole })}
        >
          {/* officers need a department: create them with the form above */}
          <option value="officer" disabled={!s.departmentId}>
            {roleLabel.officer}
          </option>
          <option value="approver">{roleLabel.approver}</option>
          <option value="admin">{roleLabel.admin}</option>
        </select>
        <span className="adm-muted adm-small" title="Last sign-in">
          {s.active ? `Signed in: ${ago(s.lastLogin)}` : "Deactivated"}
        </span>
        {!self && (
          <button
            className="adm-btn"
            data-kind={s.active ? "danger" : "success"}
            disabled={update.isPending}
            onClick={() => update.mutate({ active: !s.active })}
          >
            {s.active ? "Deactivate" : "Reactivate"}
          </button>
        )}
      </div>
    </li>
  );
}

/** Shows the (masked) sign-in email; admins can set or replace it inline. */
function StaffEmail({
  email,
  busy,
  save,
}: {
  email: string | null;
  busy: boolean;
  save: (email: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <span className="adm-email" data-missing={!email}>
        {email ? (
          <Mail size={13} aria-hidden />
        ) : (
          <MailWarning size={13} aria-hidden />
        )}
        {email ?? "No email: sign-in codes can't be sent"}
        <button type="button" onClick={() => setEditing(true)}>
          {email ? "Change" : "Add email"}
        </button>
      </span>
    );
  return (
    <form
      className="staff-email-form"
      onSubmit={(e) => {
        e.preventDefault();
        const value = String(
          new FormData(e.currentTarget).get("email") ?? "",
        ).trim();
        if (value) save(value);
        setEditing(false);
      }}
    >
      <input
        name="email"
        type="email"
        required
        maxLength={120}
        aria-label="Sign-in email"
        placeholder="officer@example.com"
        autoFocus
      />
      <Button type="submit" disabled={busy}>
        Save
      </Button>
      <Button type="button" variant="outline" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}
