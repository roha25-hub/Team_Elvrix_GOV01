import { LoadingRows } from "@/components/Feedback";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Plus, Search, SlidersHorizontal, Inbox } from "lucide-react";
import type { Workspace } from "@/types/grievance";
import { demo, useGrievances } from "@/hooks/useGrievances";
import { RecordRow } from "@/features/Record";
import { Button } from "@/components/ui/button";
import { Link, useSearchParams } from "react-router";

import { categories } from "@/utils/categories";

export function Tracker({ workspace }: { workspace: Workspace }) {
  const officer = workspace === "officer";
  const { data = [], isPending, isError, refetch } = useGrievances(workspace);
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState("All");
  const filtered = !!(search || dept || category || status || tab !== "All");
  function clear() {
    setCategory("");
    setStatus("");
    setDept("");
    setSearch("");
    setTab("All");
  }

  const reduced = useReducedMotion();
  const [params] = useSearchParams();
  const created =
    demo &&
    data.find(
      (g) => g.id === params.get("created") && g.id.startsWith("DEMO-"),
    );
  const visibleRecords = officer
    ? data.filter((g) => g.status !== "Closed")
    : data;
  const records = visibleRecords.filter(
    (g) =>
      (!dept || dept === g.department) &&
      (!category || category === g.category) &&
      (!status || status === g.status) &&
      [
        g.title,
        g.id,
        g.location,
        g.department,
        g.description ?? "",
        categories[g.category][0],
      ].some((v) => v.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const groups: Record<string, typeof data> = officer
    ? {
        All: records,
        Unconfirmed: records.filter((g) => !g.confirmed),
        Approval: records.filter((g) => g.status === "Awaiting approval"),
      }
    : {
        All: records,
        Active: records.filter((g) => g.status !== "Closed"),
        Closed: records.filter((g) => g.status === "Closed"),
      };
  return (
    <motion.div
      initial={reduced ? false : { opacity: 1, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <section className="dashboard">
        <div>
          <p className="kicker">
            {officer ? "Officer Workspace" : "Citizen Portal"}
          </p>
          <h1>{officer ? "Outstanding work" : "My grievances"}</h1>
          <p>
            {officer
              ? "Review ownership, evidence and pending approvals."
              : "Track progress, check repairs and dispute a resolution."}
          </p>
        </div>
        {!officer && (
          <Link className="action" to="/report">
            <Plus size={20} />
            Report an Issue
          </Link>
        )}
      </section>
      {created && (
        <p role="status" className="success receipt">
          <span>
            Demo report <strong>{created.id}</strong> saved in this tab. No
            department was contacted.
          </span>{" "}
          <Link to={"/citizen/" + created.id}>View case</Link>
        </p>
      )}
      <section className="card tracker" aria-label="Grievance tracker">
        {isPending ? (
          <LoadingRows label="Loading grievances…" />
        ) : isError ? (
          <div className="state" role="alert">
            <p>
              {demo
                ? "Couldn’t read the demo records. Check this tab’s browser storage and retry."
                : "Couldn’t load grievances. Check the API connection and try again."}
            </p>
            <Button onClick={() => refetch()}>Retry</Button>
          </div>
        ) : (
          <>
            <div className="query-tools">
              <div className="toolbar">
                <div className="tabs">
                  {Object.entries(groups).map(([name, list]) => (
                    <button
                      key={name}
                      aria-pressed={tab === name}
                      onClick={() => {
                        setTab(name);
                      }}
                    >
                      {name}
                      <span>{list.length}</span>
                    </button>
                  ))}
                </div>
                <div className="tools">
                  <label>
                    <Search size={18} />
                    <input
                      aria-label="Search grievances"
                      type="search"
                      placeholder="ID, title or location"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                </div>
              </div>
              <div className="case-filters">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">All categories</option>
                  {Object.entries(categories).map(([key, [label]]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                  }}
                >
                  <option value="">All statuses</option>
                  {[
                    "Under review",
                    "In progress",
                    "Awaiting approval",
                    "Reopened",
                    ...(officer ? [] : ["Closed"]),
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <select
                  aria-label="Department"
                  value={dept}
                  onChange={(e) => setDept(e.target.value)}
                >
                  <option value="">All departments</option>
                  {[...new Set(visibleRecords.map((g) => g.department))]
                    .sort()
                    .map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                </select>
                {filtered && groups[tab].length > 0 && (
                  <button onClick={clear}>Clear filters</button>
                )}
              </div>
            </div>
            {groups[tab].length ? (
              <>
                <div className="row headings" aria-hidden="true">
                  <span>Grievance</span>
                  <span>Department</span>
                  <span>Status</span>
                  <span>{officer ? "Next step" : "Last updated"}</span>
                </div>
                <ul>
                  {groups[tab].map((g, index) => (
                    <RecordRow
                      index={index}
                      key={g.id}
                      item={g}
                      officer={officer}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <div className="state" role="status">
                <Inbox className="mx-auto" />
                <p>
                  {filtered
                    ? "No matching grievances."
                    : officer
                      ? "No outstanding work."
                      : "No grievances yet."}
                </p>
                {filtered && (
                  <Button variant="outline" onClick={clear}>
                    Clear filters
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </motion.div>
  );
}
