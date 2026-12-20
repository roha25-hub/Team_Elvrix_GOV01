import {
  ChevronRight,
  Search,
  Inbox,
  ChartNoAxesColumn,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { type Grievance } from "@/types/grievance";
import { queues, type Queue, nextStep } from "./model";
import { categories } from "@/utils/categories";
import { categoryIcons as icons } from "@/utils/categoryIcons";
import { DueBadge } from "@/features/DueBadge";
import { Reveal } from "@/components/Feedback";
import { Button } from "@/components/ui/button";
export function Priority({ g }: { g: Grievance }) {
  return (
    <span className="ops-priority" data-level={g.priority}>
      <ChartNoAxesColumn size={16} strokeWidth={3} />
      {g.priority ?? "Unrated"}
    </span>
  );
}
export function QueueList({
  queue,
  data,
}: {
  queue: Queue;
  data: Grievance[];
}) {
  const [params, setParams] = useSearchParams();
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const value = (name: string) => params.get(name) ?? "";
  // Build on the LATEST filters, read from the address bar itself. React Router's functional
  // update passes this render's copy, so typing and changing a filter in quick succession
  // could drop the earlier change. BrowserRouter updates the address synchronously.
  const update = (name: string, val: string) => {
    const next = new URLSearchParams(window.location.search);
    if (val) next.set(name, val);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const source = data.filter(queues[queue][1]);
  const filters = ["department", "status", "priority"] as const;
  const list = source.filter(
    (g) =>
      filters.every(
        (key) => !value(key) || value(key) === (g[key] ?? "Unrated"),
      ) &&
      [
        g.id,
        g.title,
        g.department,
        g.location,
        g.assignee,
        g.description,
        categories[g.category][0],
      ].some((s) => s?.toLowerCase().includes(value("q").trim().toLowerCase())),
  );
  const filtered = filters.some(value) || value("q");
  const clear = () => setParams(queue === "all" ? {} : { queue });
  return (
    <motion.section
      key={queue}
      initial={reduced ? false : { y: 5, opacity: 1 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.2 }}
      className="ops-box ops-list"
      aria-label="Case queue"
    >
      <div className="ops-toolbar">
        <strong>
          Case queue <span>{list.length}</span>
        </strong>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Search cases"
            placeholder="Case ID or keyword"
            value={value("q")}
            onChange={(e) => update("q", e.target.value)}
          />
        </label>
        {filters.map((key) => {
          const label = key[0].toUpperCase() + key.slice(1);
          const options = [
            ...new Set(source.map((g) => g[key] ?? "Unrated")),
          ].sort();
          return (
            <select
              key={key}
              value={value(key)}
              aria-label={label}
              onChange={(e) => update(key, e.target.value)}
            >
              <option value="">{label}</option>
              {value(key) && !options.includes(value(key)) && (
                <option>{value(key)}</option>
              )}
              {options.map((opt) => (
                <option key={opt}>{opt}</option>
              ))}
            </select>
          );
        })}
        {filtered && (
          <button className="text-link" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>
      {list.length ? (
        <>
          <div className="ops-row ops-labels" aria-hidden="true">
            <span>Case</span>
            <span>Priority</span>
            <span>Department</span>
            <span>Status</span>
            <span>Next action</span>
          </div>
          <ul>
            {list.map((g, index) => {
              const Icon = icons[g.category];
              return (
                <Reveal key={g.id} index={index}>
                  <button
                    className="ops-row"
                    onClick={() =>
                      navigate(
                        "/officer/" +
                          encodeURIComponent(g.id) +
                          (params.size ? "?" + params.toString() : ""),
                      )
                    }
                  >
                    <span className="ops-subject">
                      <span className={"tile " + g.category}>
                        <Icon size={19} />
                      </span>
                      <span>
                        <strong>{g.title}</strong>
                        <small>
                          {g.id} · {g.location}
                        </small>
                        <DueBadge g={g} compact />
                      </span>
                    </span>
                    <Priority g={g} />
                    <span className="ops-dept">
                      {g.department}
                      <small data-owned={g.confirmed}>
                        {g.confirmed ? "Confirmed" : "Pending ownership"}
                      </small>
                    </span>
                    <span className="badge" data-status={g.status}>
                      {g.status}
                    </span>
                    <span className="ops-next">{nextStep(g)}</span>
                    <ChevronRight className="ops-go" size={17} />
                  </button>
                </Reveal>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="state">
          <Inbox className="mx-auto" />
          <p role="status">
            {filtered ? "No matching cases." : "No cases in this queue."}
          </p>
          {queue !== "all" && (
            <Button variant="outline" onClick={() => setParams({})}>
              Show open cases
            </Button>
          )}
        </div>
      )}
    </motion.section>
  );
}
