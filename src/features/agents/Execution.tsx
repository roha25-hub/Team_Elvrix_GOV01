import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import {
  Inbox,
  Tags,
  CopyCheck,
  Route,
  Landmark,
  ScanSearch,
  UserCheck,
  Check,
  Search,
  ArrowUpRight,
  GitBranch,
  History,
  CircleAlert,
  ListChecks,
  Radar,
} from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { labels, stages, type Stage } from "@/types/operations";
import { displayTime } from "./model";
import { Reveal } from "@/components/Feedback";
import { demo } from "@/hooks/useGrievances";
const icons = [
  Inbox,
  Tags,
  CopyCheck,
  Route,
  Landmark,
  ScanSearch,
  UserCheck,
  Radar,
];
const descriptions: Record<Stage, string> = {
  intake: "Capture the report, its location and supporting material.",
  classification: "Determine the type of civic issue.",
  duplicate: "Review potentially overlapping reports.",
  routing: "Identify a responsible department.",
  ownership: "Obtain confirmation from that department.",
  evidence: "Compare the repair record with the original complaint.",
  approval: "An authorized official reviews the proposed closure.",
  watchdog:
    "The Watchdog agent flags stalled cases: deadline at risk, overdue or department ping-pong.",
};
export function Execution({ cases }: { cases: Grievance[] }) {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const visible = cases.filter((g) =>
    [g.title, g.id, g.location, g.department].some((s) =>
      s.toLowerCase().includes(q.trim().toLowerCase()),
    ),
  );
  const selected =
    visible.find((g) => g.id === params.get("case")) ?? visible[0];
  return (
    <>
      {!demo && !cases.some((g) => g.execution) && (
        <p className="cc-tip" role="status">
          No agent feed connected. Only supplied case records and summaries are
          shown.
        </p>
      )}
      <div className="cc-layout">
        <aside className="cc-panel cc-queue">
          <h2>
            Cases <span>{visible.length}</span>
          </h2>
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search cases"
              placeholder="ID or issue"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div>
            {visible.map((g) => (
              <button
                key={g.id}
                aria-pressed={g.id === selected?.id}
                onClick={() => setParams({ case: g.id }, { replace: true })}
              >
                <span>{g.id}</span>
                <strong>{g.title}</strong>
                <small>
                  <i data-state={g.execution?.state ?? g.agent?.state} />
                  {g.execution?.state ?? g.agent?.state ?? "No execution data"}
                </small>
              </button>
            ))}
          </div>
          {!visible.length && (
            <button className="cc-link" onClick={() => setQ("")}>
              Clear search
            </button>
          )}
        </aside>
        {selected ? (
          <Run key={selected.id} item={selected} />
        ) : (
          <div className="state" role="status">
            No matching cases.
          </div>
        )}
      </div>
    </>
  );
}
function Run({ item: g }: { item: Grievance }) {
  const run = g.execution;
  const reduced = useReducedMotion();
  const [inspect, setInspect] = useState<Stage | number>();
  const active = run?.activeStep;
  const selectedEvent =
    typeof inspect === "number" ? run?.events[inspect] : undefined;
  const selected =
    (typeof inspect === "string" ? inspect : selectedEvent?.step) ??
    active ??
    run?.events.at(-1)?.step ??
    "intake";
  const state = run?.state ?? g.agent?.state;
  const latest = (step: Stage) =>
    run?.events
      .slice()
      .reverse()
      .find((e) => e.step === step);
  const event = selectedEvent ?? latest(selected);
  return (
    <motion.div
      className="cc-run"
      initial={reduced ? false : { y: 4 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <section className="cc-flow">
        <div className="cc-flow-head">
          <div>
            <small>
              {g.id} · {g.department}
            </small>
            <h2>{g.title}</h2>
          </div>
          <span className="cc-state" data-state={state}>
            <i />
            {state ?? "No execution data"}
          </span>
        </div>
        <div className="cc-path" aria-label="Workflow stages">
          {stages.map((stage, index) => {
            const Icon = icons[index];
            const result = latest(stage)?.state;
            return (
              <button
                key={stage}
                onClick={() => {
                  setInspect(stage);
                  if (window.innerWidth <= 760)
                    document.getElementById("selected-step")?.scrollIntoView({
                      block: "nearest",
                      behavior: reduced ? "instant" : "smooth",
                    });
                }}
                aria-current={active === stage ? "step" : undefined}
                aria-pressed={selected === stage}
                data-step={result}
                aria-label={labels[stage] + " · " + (result ?? "No event")}
              >
                <span>
                  <Icon size={21} />
                  {result === "Completed" && <Check size={14} />}
                </span>
                {labels[stage]}
              </button>
            );
          })}
        </div>
        <div className="cc-current">
          <GitBranch size={16} />
          {active
            ? "Active step · " + labels[active]
            : run?.state === "Completed"
              ? "Workflow completed"
              : "Active step unavailable"}
        </div>
      </section>
      <div className="cc-detail">
        <section
          id="selected-step"
          tabIndex={-1}
          aria-live="polite"
          className="cc-panel cc-inspector"
        >
          <small>Selected step</small>
          <h2>{labels[selected]}</h2>
          <p>{event?.summary ?? descriptions[selected]}</p>
          {event ? (
            <>
              <strong>
                {event.tool ?? "Step status"} · {event.state}
              </strong>
              {event.evidence && <p>{event.evidence}</p>}
              {(event.retry || event.state === "Failed") && (
                <p>Retry · {event.retry ?? "Status unavailable"}</p>
              )}
            </>
          ) : (
            <p>No execution recorded for this step.</p>
          )}
        </section>
        <section
          className="cc-panel cc-actions"
          data-pending={
            g.status === "Awaiting approval" ||
            g.reopeningRequested ||
            !g.confirmed
          }
        >
          <h2>
            <ListChecks size={19} />
            Human review
          </h2>
          <p>
            {g.status === "Awaiting approval"
              ? "Closure approval pending"
              : g.reopeningRequested
                ? "Reopening recommendation pending"
                : !g.confirmed
                  ? "Department confirmation pending"
                  : g.approvedBy
                    ? "Approved by " + g.approvedBy
                    : "No approval pending"}
          </p>
          {g.outstanding.length ? (
            <ul>
              {g.outstanding.map((task, i) => (
                <li key={i}>{task}</li>
              ))}
            </ul>
          ) : (
            <p>No outstanding actions.</p>
          )}
          <Link className="cc-link" to={"/officer/" + encodeURIComponent(g.id)}>
            Open case <ArrowUpRight size={15} />
          </Link>
        </section>
      </div>
      <section className="cc-panel cc-events">
        <h2>
          <History size={18} />
          Execution timeline
        </h2>
        {run?.events.length ? (
          <ol>
            {[...run.events].reverse().map((e, i) => (
              <Reveal key={i} index={i}>
                <i data-state={e.state} />
                <div>
                  <button
                    className="event-inspect"
                    aria-label={"Inspect " + labels[e.step]}
                    onClick={() => {
                      setInspect(run.events.length - 1 - i);
                      document.getElementById("selected-step")?.focus();
                    }}
                  >
                    {labels[e.step]} <ArrowUpRight size={14} />
                  </button>
                  <span>
                    {e.tool ?? "Workflow"} · {e.state}
                  </span>
                  <p>{e.summary}</p>
                  {e.evidence && <p>Supporting detail · {e.evidence}</p>}
                  {(e.retry || e.state === "Failed") && (
                    <p className="cc-error">
                      <CircleAlert size={15} />
                      Retry · {e.retry ?? "Status unavailable"}
                    </p>
                  )}
                </div>
                <time>{displayTime(e.at)}</time>
              </Reveal>
            ))}
          </ol>
        ) : (
          <p>
            {g.agent?.summary ?? "No agent events were supplied for this case."}
          </p>
        )}
        {g.agent?.recommendation && (
          <p className="cc-tip">Recommendation · {g.agent.recommendation}</p>
        )}
        {g.history?.length ? (
          <details>
            <summary>Case and routing history ({g.history.length})</summary>
            {g.history.map((e, i) => (
              <p key={i}>
                {displayTime(e.date)} · {e.actor} · {e.message}
              </p>
            ))}
          </details>
        ) : null}
      </section>
    </motion.div>
  );
}
