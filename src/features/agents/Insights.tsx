import { useState } from "react";
import { Link } from "react-router";
import {
  Ban,
  FileWarning,
  ShieldX,
  TriangleAlert,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { demo } from "@/hooks/useGrievances";
import { displayTime, totals, counts } from "./model";
import { categories } from "@/utils/categories";
import { IntegritySummary } from "@/features/HistoryIntegrity";

function stateColor(state: string) {
  return (
    (
      {
        Pending: "#3266dc",
        Completed: "#078578",
        Failed: "#c13957",
        Uncertain: "#c6730b",
        Blocked: "#7339b5",
        Running: "#2182b2",
      } as Record<string, string>
    )[state] ?? "#66768c"
  );
}
function Distribution({ name, items }: { name: string; items: string[] }) {
  return (
    <section
      className="cc-panel cc-chart"
      data-ring={name === "Execution state"}
    >
      <h2>{name}</h2>
      {name === "Execution state" && (
        <svg className="chart-ring" viewBox="0 0 140 140" aria-hidden>
          {counts(items).map(([key, n], i, list) => (
            <circle
              key={key}
              cx="70"
              cy="70"
              r="56"
              fill="none"
              strokeWidth="14"
              pathLength={items.length}
              strokeDasharray={n + " " + items.length}
              strokeDashoffset={
                -list.slice(0, i).reduce((sum, [, count]) => sum + count, 0)
              }
              transform="rotate(-90 70 70)"
              style={{ stroke: stateColor(key) }}
            />
          ))}
          <text x="70" y="71" textAnchor="middle">
            {items.length}
          </text>
          <text x="70" y="91" textAnchor="middle">
            Cases
          </text>
        </svg>
      )}
      {counts(items).map(([key, n]) => (
        <div key={key}>
          <span>
            {name === "Execution state" && (
              <i style={{ background: stateColor(key) }} />
            )}
            {key}
          </span>
          <b>
            <small>{Math.round((n * 100) / items.length)}%</small> {n}
          </b>
          <meter aria-label={key} min={0} value={n} max={items.length} />
        </div>
      ))}
    </section>
  );
}
export function Analytics({ cases }: { cases: Grievance[] }) {
  const stats = totals(cases);
  return (
    <>
      <section className="cc-panel cc-numbers">
        {[
          ["Cases", cases.length],
          ["Pending approvals", stats.approvals],
          ["Unconfirmed ownership", stats.unconfirmed],
          ["Outstanding actions", stats.tasks],
          ["Closed", stats.closed],
        ].map(([label, n]) => (
          <div key={label}>
            <b>{n}</b>
            {label}
          </div>
        ))}
      </section>
      <div className="cc-charts">
        <Distribution name="Case status" items={cases.map((g) => g.status)} />
        <Distribution
          name="Execution state"
          items={cases.map(
            (g) => g.execution?.state ?? g.agent?.state ?? "No data",
          )}
        />
        <Distribution
          name="Cases by department"
          items={cases.map((g) => g.department)}
        />
        <Distribution
          name="Issue category"
          items={cases.map((g) => categories[g.category][0])}
        />
      </div>
      <p>
        Counts cover the current case list. Outstanding actions count individual
        tasks.
      </p>
    </>
  );
}
export function Audit({ cases }: { cases: Grievance[] }) {
  const [kind, setKind] = useState("");
  const events = cases
    .flatMap((g) => (g.auditEvents ?? []).map((e) => ({ ...e, id: g.id })))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <section className="cc-panel cc-audit">
      <div className="cc-filter">
        <h2>
          <ShieldCheck size={20} />
          Security & audit
        </h2>
        {!!events.length && (
          <select
            aria-label="Event type"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">All event types</option>
            {[...new Set(events.map((e) => e.kind))].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        )}
      </div>
      <IntegritySummary />
      {demo && (
        <p className="cc-tip">
          Illustrative audit examples only. These are simulated incidents, not
          security logs.
        </p>
      )}
      {events.length ? (
        events
          .filter((e) => !kind || kind === e.kind)
          .map((e, i) => (
            <article key={i}>
              <time>{displayTime(e.at)}</time>
              <div>
                <strong className="audit-kind">
                  {e.kind === "Authorization denied" ? (
                    <ShieldX />
                  ) : e.kind === "Invalid input" ? (
                    <FileWarning />
                  ) : e.kind === "Transition rejected" ? (
                    <Ban />
                  ) : (
                    <TriangleAlert />
                  )}
                  {e.kind}
                </strong>
                <p>{e.summary}</p>
              </div>
              <Link
                className="cc-link"
                to={"/agents?case=" + encodeURIComponent(e.id)}
              >
                {e.id}
                <ArrowUpRight size={15} />
              </Link>
            </article>
          ))
      ) : (
        <p role="status">No audit events were supplied for these cases.</p>
      )}
    </section>
  );
}
