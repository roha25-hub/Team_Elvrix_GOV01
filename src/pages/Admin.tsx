import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, RefreshCw } from "lucide-react";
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
import { ImportProgress } from "@/features/ImportProgress";
import type { Grievance } from "@/types/grievance";
import { roleLabel, useSession } from "@/hooks/useSession";
import "@/styles/realworld.css";

type Category = Grievance["category"];
const categoryKeys = Object.keys(categories) as Category[];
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

export default function Admin() {
  const [tab, setTab] = useState<"overview" | "cities" | "staff">("overview");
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
  useEffect(() => {
    document.title = "Admin console | CivicResolve";
  }, []);

  return (
    <section className="rw-page">
      <div>
        <p className="kicker">Administration</p>
        <h1>Admin console</h1>
        <p className="rw-lead">
          Manage the cities CivicResolve serves, their official departments
          (read from each city's own website with Olostep), response deadlines
          and staff accounts. Every change is recorded in the audit log under
          your name.
        </p>
      </div>
      <div className="rw-tabs" role="tablist" aria-label="Admin sections">
        {(
          [
            ["overview", "Overview"],
            ["cities", "Cities & departments"],
            ["staff", "Staff accounts"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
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
        <OverviewTab data={overview.data} />
      ) : tab === "cities" ? (
        <CitiesTab cities={overview.data.cities} />
      ) : (
        <StaffTab cities={overview.data.cities} />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ overview */

function OverviewTab({ data }: { data: Overview }) {
  const t = data.totals;
  const stats: [string, number | string, boolean?][] = [
    ["Open cases", t.open_cases],
    ["Overdue", t.overdue, t.overdue > 0],
    ["Awaiting approval", t.awaiting_approval],
    ["Cities", data.cities.length],
    ["Citizens", t.citizens],
    ["Staff", t.staff],
    ["AI calls (24 h)", `${t.ai_calls_today} / ${t.aiDailyLimit}`],
    ["Olostep credits used", t.olostep_credits],
  ];
  return (
    <>
      <div className="rw-stats">
        {stats.map(([label, value, alert]) => (
          <div className="rw-stat" key={label} data-alert={!!alert}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="rw-card">
        <h2>How routing works</h2>
        <p>
          When a citizen reports from a city CivicResolve has not seen before,
          the city is added automatically and its department list is read from
          the official website (only .gov.in / .nic.in pages). Until it is
          ready, its cases wait for routing and are assigned automatically when
          the import finishes. Complaint types that no department claims go to
          an approving official for manual routing: fix them in{" "}
          <em>Cities &amp; departments</em>.
        </p>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ cities */

function CitiesTab({ cities }: { cities: City[] }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string | null>(
    cities[0]?.id ?? null,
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
    const form = new FormData(e.currentTarget);
    const website = String(form.get("website") ?? "").trim();
    add.mutate(
      {
        city: String(form.get("city")).trim(),
        state: String(form.get("state")).trim(),
        ...(website ? { website } : {}),
      },
      { onSuccess: () => (e.target as HTMLFormElement).reset() },
    );
  }
  const city = cities.find((c) => c.id === selected);
  return (
    <>
      <div className="rw-card">
        <h2>
          Add a city{" "}
          <span className="rw-chip" data-tone="busy">
            Powered by Olostep
          </span>
        </h2>
        <p>
          Olostep finds the municipal corporation's official website, reads its
          site map and department pages, and Gemini matches each department to
          the complaint types it handles. Costs about 10-40 Olostep credits per
          city, once.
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
            style={{ marginTop: 12 }}
          >
            {add.error?.message ?? message}
          </p>
        )}
      </div>

      {cities
        .filter((c) => c.status === "running" || c.status === "pending")
        .map((c) => (
          <div className="rw-card" key={c.id}>
            <h2>Importing {c.city}</h2>
            <ImportProgress city={c} />
          </div>
        ))}
      <div className="rw-card">
        <h2>Cities</h2>
        <div className="rw-table-wrap">
          <table className="rw-table">
            <thead>
              <tr>
                <th>City</th>
                <th>Directory</th>
                <th>Departments</th>
                <th>Open cases</th>
                <th>Helpline</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cities.map((c) => {
                const [tone, label] = statusTone[c.status];
                return (
                  <tr key={c.id}>
                    <td>
                      <button
                        className="text-link"
                        onClick={() => setSelected(c.id)}
                        aria-pressed={selected === c.id}
                      >
                        <strong>{c.name}</strong>
                      </button>
                      <small>
                        {c.city}, {c.state}
                      </small>
                      {c.website && (
                        <small>
                          <a
                            href={c.website}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            {new URL(c.website).hostname}{" "}
                            <ExternalLink size={11} />
                          </a>
                        </small>
                      )}
                    </td>
                    <td>
                      <span className="rw-chip" data-tone={tone}>
                        {label}
                      </span>
                      {c.importedAt && (
                        <small>{dateTime.format(new Date(c.importedAt))}</small>
                      )}
                      {c.credits != null && (
                        <small>{c.credits} credits used</small>
                      )}
                      {c.error && (
                        <small style={{ color: "#b42318" }}>{c.error}</small>
                      )}
                    </td>
                    <td>{c.departments}</td>
                    <td>
                      {c.openCases}
                      {c.unrouted > 0 && (
                        <small style={{ color: "#b42318" }}>
                          {c.unrouted} waiting for routing
                        </small>
                      )}
                    </td>
                    <td>{c.helpline ?? "-"}</td>
                    <td>
                      <Button
                        variant="outline"
                        disabled={
                          reimport.isPending ||
                          c.status === "running" ||
                          c.status === "pending"
                        }
                        onClick={() => reimport.mutate(c.id)}
                        title="Read the official website again"
                      >
                        <RefreshCw size={15} /> Re-import
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {reimport.error && (
          <p className="rw-note" data-tone="bad" role="alert">
            {reimport.error.message}
          </p>
        )}
      </div>
      {city && <DepartmentsCard key={city.id} city={city} />}
    </>
  );
}

function DepartmentsCard({ city }: { city: City }) {
  const query = useQuery({
    queryKey: ["admin", "departments", city.id, city.status],
    queryFn: ({ signal }) => adminApi.departments(city.id, signal),
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const covered = new Set(
    query.data?.filter((d) => d.active).flatMap((d) => d.categories),
  );
  const missing = categoryKeys.filter((k) => !covered.has(k));
  const list = (query.data ?? []).filter(
    (d) => showAll || (d.active && d.categories.length),
  );
  return (
    <div className="rw-card">
      <h2>{city.name}: departments</h2>
      <ImportProgress city={city} compact={city.status !== "running"} />
      <p>
        Complaint types decide routing. Departments with no complaint types
        (finance, elections…) are kept for transfers but never receive new cases
        automatically.
      </p>
      {query.data && missing.length > 0 && (
        <p className="rw-note" data-tone="bad">
          No department handles:{" "}
          {missing.map((k) => categories[k][0]).join(", ")}. Reports of these
          types wait for manual routing. Edit a department below to assign them.
        </p>
      )}
      <label className="rw-checks" style={{ margin: "10px 0" }}>
        <span>
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll(e.target.checked)}
          />{" "}
          Show all {query.data?.length ?? ""} departments
        </span>
      </label>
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
      <div className="rw-table-wrap">
        <table className="rw-table">
          <thead>
            <tr>
              <th>Department</th>
              <th>Handles</th>
              <th>Deadline</th>
              <th>Contact</th>
              <th>Staff / open</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((d) =>
              editing === d.id ? (
                <tr key={d.id}>
                  <td colSpan={6}>
                    <DepartmentEditor d={d} done={() => setEditing(null)} />
                  </td>
                </tr>
              ) : (
                <tr key={d.id} data-inactive={!d.active}>
                  <td>
                    <strong>{d.name}</strong>
                    {d.responsibilities && <small>{d.responsibilities}</small>}
                    <small>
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
                    </small>
                  </td>
                  <td>
                    <div className="rw-chips">
                      {d.categories.length
                        ? d.categories.map((c) => (
                            <span className="rw-chip" key={c}>
                              {categories[c][0]}
                            </span>
                          ))
                        : "-"}
                    </div>
                  </td>
                  <td>{d.slaHours ? `${d.slaHours} h` : "By priority"}</td>
                  <td>
                    {d.phone ?? "-"}
                    {d.email && <small>{d.email}</small>}
                  </td>
                  <td>
                    {d.staff} / {d.openCases}
                  </td>
                  <td>
                    <Button variant="outline" onClick={() => setEditing(d.id)}>
                      Edit
                    </Button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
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

function StaffTab({ cities }: { cities: City[] }) {
  const client = useQueryClient();
  const { data: me } = useSession();
  const staff = useQuery({
    queryKey: ["admin", "staff"],
    queryFn: ({ signal }) => adminApi.staff(signal),
  });
  const [cityId, setCityId] = useState(
    cities.find((c) => c.status === "ready")?.id ?? cities[0]?.id ?? "",
  );
  const [role, setRole] = useState<StaffRole>("officer");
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
    const form = new FormData(e.currentTarget);
    add.mutate(
      {
        name: String(form.get("name")).trim(),
        phone: String(form.get("phone")).trim(),
        role,
        ...(role === "officer"
          ? { departmentId: String(form.get("departmentId")) }
          : {}),
      },
      { onSuccess: () => (e.target as HTMLFormElement).reset() },
    );
  }
  const active = (departments.data ?? []).filter((d) => d.active);
  return (
    <>
      <div className="rw-card">
        <h2>Create a staff account</h2>
        <p>
          Staff cannot register themselves. They sign in at the normal sign-in
          page with this official mobile number and a one-time code.
        </p>
        <form className="rw-form" onSubmit={submit}>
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
        {add.error && (
          <p
            className="rw-note"
            data-tone="bad"
            role="alert"
            style={{ marginTop: 12 }}
          >
            {add.error.message}
          </p>
        )}
      </div>
      <div className="rw-card">
        <h2>Staff</h2>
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
        <div className="rw-table-wrap">
          <table className="rw-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Department</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(staff.data ?? []).map((s) => (
                <StaffRow key={s.id} s={s} self={s.id === me?.id} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function StaffRow({ s, self }: { s: StaffMember; self: boolean }) {
  const client = useQueryClient();
  const update = useMutation({
    mutationFn: (changes: Parameters<typeof adminApi.updateStaff>[1]) =>
      adminApi.updateStaff(s.id, changes),
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin", "staff"] }),
  });
  return (
    <tr data-inactive={!s.active}>
      <td>
        <strong>{s.name ?? "-"}</strong>
        <small>{s.phone}</small>
        {update.error && (
          <small style={{ color: "#b42318" }}>{update.error.message}</small>
        )}
      </td>
      <td>
        <select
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
      </td>
      <td>
        {s.department ?? "-"}
        {s.city && <small>{s.city}</small>}
      </td>
      <td>{s.lastLogin ? dateTime.format(new Date(s.lastLogin)) : "Never"}</td>
      <td>
        {!self && (
          <Button
            variant={s.active ? "outline" : "default"}
            disabled={update.isPending}
            onClick={() => update.mutate({ active: !s.active })}
          >
            {s.active ? "Deactivate" : "Reactivate"}
          </Button>
        )}
      </td>
    </tr>
  );
}
