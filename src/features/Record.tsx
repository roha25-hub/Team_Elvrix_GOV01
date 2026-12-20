import { ChevronRight, MapPin, CheckCircle2 } from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { Link } from "react-router";
import { canDispute } from "@/utils/categories";
import { categoryIcons as icons } from "@/utils/categoryIcons";
import { Reveal } from "@/components/Feedback";
import { Panel } from "@/components/Panel";
import { CaseTracker, TrackerLine } from "@/features/CaseTracker";
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function RecordRow({
  item: g,
  index,
  officer,
}: {
  item: Grievance;
  index: number;
  officer: boolean;
}) {
  const Icon = icons[g.category];
  const status = (
    <span className="badge" data-status={g.status}>
      {g.status}
    </span>
  );
  return (
    <Reveal index={index}>
      <Panel
        title={g.title}
        description={g.id + " · " + g.location}
        trigger={
          <button className="row">
            <span className="identity">
              <span className={"tile " + g.category}>
                <Icon size={23} />
              </span>
              <span className="min-w-0">
                <strong>{g.title}</strong>
                <span className="meta">
                  {g.id}
                  <i />
                  <MapPin size={13} />
                  {g.location}
                </span>
                {!officer && g.tracker && <TrackerLine t={g.tracker} />}
              </span>
            </span>
            <span className="dept">
              {g.department}
              {g.confirmed && (
                <CheckCircle2
                  aria-label="Ownership confirmed"
                  size={15}
                  className="text-teal-700 shrink-0"
                />
              )}
            </span>
            {status}
            <span className="date">
              {officer ? g.outstanding[0] : date.format(new Date(g.updated))}
            </span>
            <ChevronRight className="arrow" size={18} />
          </button>
        }
      >
        {status}
        {!officer && (
          <Link
            className="action detail-link"
            to={"/citizen/" + encodeURIComponent(g.id)}
          >
            View full details <ChevronRight size={18} />
          </Link>
        )}
        {!officer && canDispute(g) && (
          <Link
            className="text-link"
            to={"/citizen/" + encodeURIComponent(g.id) + "#dispute"}
          >
            Dispute resolution
          </Link>
        )}
        {!officer && g.tracker && <CaseTracker g={g} />}
        {(officer || !g.tracker) && (
          <div className="guidance">
            <strong>{officer ? "Next step" : "What happens next"}</strong>
            <p>
              {officer
                ? (g.outstanding[0] ?? "Review case details.")
                : {
                    "Under review": g.confirmed
                      ? "The department will inspect your report."
                      : "The responsible department is being assigned.",
                    "In progress":
                      "Check the outstanding work below. Once repairs are complete, review the evidence here.",
                    "Awaiting approval":
                      "Review the evidence below while an authorized official considers closure.",
                    Closed:
                      "Check the evidence and final approval below. Open full details to review your options.",
                    Reopened:
                      "The department must review the dispute and verify the repair again.",
                  }[g.status]}
            </p>
          </div>
        )}
        <dl>
          {g.description && (
            <>
              <dt>Your report</dt>
              <dd>{g.description}</dd>
            </>
          )}
          <dt>Department</dt>
          <dd>
            {g.department} ·{" "}
            {g.confirmed ? "Ownership confirmed" : "Confirmation pending"}
          </dd>
          <dt>Outstanding work</dt>
          <dd>
            {g.outstanding.length ? (
              <ul className="list-disc pl-5">
                {g.outstanding.map((task) => (
                  <li key={task}>{task}</li>
                ))}
              </ul>
            ) : (
              "None"
            )}
          </dd>
          <dt>Evidence summary</dt>
          <dd>{g.evidence ?? "No evidence submitted"}</dd>
          <dt>Final approval</dt>
          <dd>{g.approvedBy ?? "Pending authorized review"}</dd>
          <dt>Last updated</dt>
          <dd>{date.format(new Date(g.updated))}</dd>
        </dl>
      </Panel>
    </Reveal>
  );
}
