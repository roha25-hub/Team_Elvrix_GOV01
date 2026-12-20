import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleDot,
  Clock,
  Hourglass,
  Repeat,
  X,
} from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { Progress } from "@/features/Progress";
import "@/styles/realworld.css";

type Tracker = NonNullable<Grievance["tracker"]>;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** "5 h", "3 days" since a moment (whole units, never negative). */
export function since(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

function left(iso: string) {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return null;
  const hours = Math.floor(ms / 3600000);
  return hours < 48 ? `${hours} h left` : `${Math.floor(hours / 24)} days left`;
}

/** One line for the dashboard: dots + who holds the case now. */
export function TrackerLine({ t }: { t: Tracker }) {
  const full =
    (t.holder
      ? `Now with ${t.holder.who} · ${t.holder.waitingFor} · ${since(t.holder.since)}`
      : "Closed") + (t.flags.length ? " · " + t.flags[0].message : "");
  return (
    <span className="tracker-line" title={full}>
      <span className="tracker-dots" aria-hidden>
        {t.stages.map((s) => (
          <i key={s.key} data-state={s.state} />
        ))}
      </span>
      <span>
        {t.holder ? (
          <>
            Now with <b>{t.holder.who}</b> · {t.holder.waitingFor} ·{" "}
            {since(t.holder.since)}
          </>
        ) : (
          "Closed"
        )}
        {t.flags.length > 0 && (
          <em className="tracker-flag-inline"> · {t.flags[0].message}</em>
        )}
      </span>
    </span>
  );
}

/** Full live tracker for the case page and the case panel. */
export function CaseTracker({ g }: { g: Grievance }) {
  const t = g.tracker;
  if (!t) return <Progress g={g} />;
  const due = t.dueAt ? left(t.dueAt) : null;
  return (
    <section className="case-tracker" aria-label="Where your case is now">
      {t.holder && (
        <div className="tracker-holder">
          <Hourglass size={20} aria-hidden />
          <div>
            <strong>
              Waiting for {t.holder.who} {t.holder.waitingFor}
            </strong>
            <span>
              No change for {since(t.holder.since)}
              {t.dueAt &&
                (due
                  ? ` · due ${when(t.dueAt)} (${due})`
                  : ` · was due ${when(t.dueAt)}`)}
            </span>
          </div>
        </div>
      )}
      {t.flags.map((f) => (
        <p key={f.kind} className="tracker-flag" data-kind={f.kind} role="note">
          {f.kind === "ping_pong" ? (
            <Repeat size={16} aria-hidden />
          ) : (
            <AlertTriangle size={16} aria-hidden />
          )}
          {f.message}
        </p>
      ))}
      <ol className="tracker-steps">
        {t.stages.map((s) => (
          <li key={s.key} data-state={s.state}>
            <span className="tracker-icon" aria-hidden>
              {s.state === "done" ? (
                <Check size={14} strokeWidth={3} />
              ) : s.state === "problem" ? (
                <X size={14} strokeWidth={3} />
              ) : s.state === "current" ? (
                <CircleDot size={14} />
              ) : null}
            </span>
            <div>
              <strong>
                {s.label}
                {s.state === "current" && (
                  <span className="tracker-here">Waiting here</span>
                )}
                <span className="sr-only">
                  {" "}
                  ({s.state === "todo" ? "not yet" : s.state})
                </span>
              </strong>
              {s.detail && <p>{s.detail}</p>}
              {s.key === "routed" && t.transfers.length > 0 && (
                <ul className="tracker-transfers">
                  {t.transfers.map((x, i) => (
                    <li key={i}>
                      <Repeat size={12} aria-hidden /> {x.from}{" "}
                      <ArrowRight size={12} aria-hidden /> {x.to} · {when(x.at)}
                    </li>
                  ))}
                </ul>
              )}
              {s.key === "work" && t.work.length > 0 && (
                <ul className="tracker-work">
                  {t.work.map((w, i) => (
                    <li key={i} data-status={w.status}>
                      {w.status === "done" ? (
                        <Check size={13} aria-hidden />
                      ) : w.status === "submitted" ? (
                        <Clock size={13} aria-hidden />
                      ) : (
                        <span className="tracker-box" aria-hidden />
                      )}
                      {w.item}
                      <span className="sr-only">
                        {" "}
                        (
                        {w.status === "done"
                          ? "fixed"
                          : w.status === "submitted"
                            ? "repair reported, being checked"
                            : "still open"}
                        )
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {s.at && <time>{when(s.at)}</time>}
            </div>
          </li>
        ))}
      </ol>
      <p className="tracker-foot">
        Updated automatically from the case record · last change{" "}
        {when(t.updatedAt)}
      </p>
    </section>
  );
}
