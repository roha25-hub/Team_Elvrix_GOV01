import { useState, useRef, useEffect } from "react";
import {
  Bot,
  MapPin,
  ArrowRight,
  ClipboardList,
  ShieldCheck,
  History,
  ImageOff,
  TriangleAlert,
  Landmark,
  CheckCircle2,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { demo } from "@/hooks/useGrievances";
import { atLeast, useSession } from "@/hooks/useSession";
import { Button } from "@/components/ui/button";
import type { Grievance } from "@/types/grievance";
import { formatDate } from "@/utils/categories";
import { allowed, actions, blockers, nextStep, type Decision } from "./model";
import { DecisionDialog } from "./DecisionDialog";
import { ResolveSnap } from "./ResolveSnap";
import { Priority } from "./QueueList";
import { DueBadge } from "@/features/DueBadge";
import { PhotoCheckNote } from "@/features/PhotoCheckNote";
import { HistoryIntegrity } from "@/features/HistoryIntegrity";
import { OlostepSource } from "@/features/OlostepSource";
import { EvidenceViewer } from "@/components/EvidenceViewer";
import { Reveal } from "@/components/Feedback";
import { hasSamplePhoto } from "@/features/SamplePhoto";
function stamp(value?: string) {
  return value
    ? new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value)) + " local time"
    : "Time not provided";
}
function Comparison({ g }: { g: Grievance }) {
  const sample = hasSamplePhoto(g, false) || hasSamplePhoto(g, true);
  const issues = blockers(g);
  return (
    <section className="ops-box">
      <h2>
        <ShieldCheck />
        Evidence verification
      </h2>
      {sample && (
        <p className="ops-context">
          Generated demo photos · Illustrative timestamps
        </p>
      )}
      <div className="ops-pair">
        {[false, true].map((after) => {
          const src = after ? g.resolution?.photo : g.photo;
          const heading = after ? "Submitted resolution" : "Original complaint";
          const illustrative = hasSamplePhoto(g, after);
          return (
            <figure key={heading}>
              <h3>{heading}</h3>
              {src ? (
                <>
                  <EvidenceViewer alt={heading} src={src} />
                  {!after && <PhotoCheckNote g={g} />}
                </>
              ) : illustrative ? (
                <EvidenceViewer alt={heading} sample={after} />
              ) : (
                <div className="ops-absent">
                  <ImageOff size={22} />
                  No photo supplied
                </div>
              )}
              <figcaption>
                <strong>
                  {after
                    ? (g.resolution?.location ?? "Location missing")
                    : g.location}
                </strong>
                <small>
                  {stamp(after ? g.resolution?.submittedAt : g.reportedAt)}
                </small>
                <p>
                  {after
                    ? (g.evidence ?? "No resolution submitted.")
                    : (g.description ?? g.title)}
                </p>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {issues.length > 0 && (
        <div className="ops-alert">
          <strong>
            <TriangleAlert size={16} />
            Verification gaps
          </strong>
          <ul>
            {issues.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {g.dispute && (
        <div className="ops-alert">
          <strong>Citizen dispute</strong>
          <p>{g.dispute.reason}</p>
          {g.dispute.photo && (
            <EvidenceViewer
              src={g.dispute.photo}
              alt="Citizen dispute evidence"
            />
          )}
        </div>
      )}
    </section>
  );
}
export function OfficerCase({ g }: { g: Grievance }) {
  const [decision, setDecision] = useState<Decision>();
  const [notice, setNotice] = useState("");
  const focus = useRef<HTMLParagraphElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const { data: user } = useSession();
  const approver = demo || atLeast(user, "approver");
  const choices = allowed(g)
    .filter((type) => approver || (type !== "approve" && type !== "reject"))
    .sort((a, b) => Number(a === "claim") - Number(b === "claim"));
  useEffect(() => {
    if (notice) focus.current?.focus();
  }, [notice]);
  return (
    <motion.div
      initial={reduced ? false : { opacity: 1, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <div className="ops-heading">
        <div>
          <small>{g.id}</small>
          <h1>{g.title}</h1>
          <div className="ops-meta">
            <span>
              <MapPin size={15} />
              {g.location}
            </span>
            <Priority g={g} />
            <DueBadge g={g} />
            <motion.span
              key={g.status}
              initial={reduced ? false : { opacity: 0.45, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              className="badge"
              data-status={g.status}
            >
              {g.status}
            </motion.span>
          </div>
        </div>
      </div>
      {notice && (
        <motion.p
          ref={focus}
          tabIndex={-1}
          role="status"
          className="ops-notice"
          initial={{ opacity: reduced ? 1 : 0.85 }}
          animate={{ opacity: 1 }}
        >
          <CheckCircle2 size={17} /> {demo ? "Demo saved" : "Saved"} · {notice}
        </motion.p>
      )}
      <div className="ops-shortcuts">
        <a href="#review">Evidence</a>
        <a href="#decision">Officer decision</a>
        <a href="#activity">Activity</a>
      </div>
      <div className="ops-review" id="review">
        <div>
          <Comparison g={g} />
          <section className="ops-box ops-history" id="activity">
            <h2>
              <History />
              Activity and routing
            </h2>
            {demo && (
              <p>Demo history only. Agent and staff entries are simulated.</p>
            )}
            <HistoryIntegrity g={g} />
            {g.history?.length ? (
              <ol>
                {[...g.history].reverse().map((item, i) => (
                  <Reveal key={i} index={i}>
                    <strong>{item.actor}</strong>
                    <small>{formatDate(item.date)}</small>
                    <p>{item.message}</p>
                  </Reveal>
                ))}
              </ol>
            ) : (
              <p>No recorded events.</p>
            )}
          </section>
        </div>
        <div>
          <section className="ops-box ops-decision" id="decision">
            <h2>
              <ClipboardList />
              Officer decision
            </h2>
            <div className="ops-owner">
              <Landmark size={18} />
              <div>
                <strong>{g.department}</strong>
                <small>
                  {g.confirmed ? "Ownership confirmed" : "Awaiting ownership"}
                  {g.contact ? " · " + g.contact : ""}
                </small>
                <OlostepSource g={g} />
              </div>
            </div>
            <p>
              Assignment ·{" "}
              {g.assignee === null
                ? "Unassigned"
                : (g.assignee ?? "Not provided")}
            </p>
            <h3>
              {g.outstanding.length
                ? `Outstanding work (${g.outstanding.length})`
                : nextStep(g)}
            </h3>
            {g.outstanding.length > 0 && (
              <ul>
                {g.outstanding.map((task, i) => (
                  <li key={i}>{task}</li>
                ))}
              </ul>
            )}
            {g.approvedBy && <p>Approved by {g.approvedBy}</p>}
            {!demo && choices.includes("propose") && (
              <ResolveSnap key={g.id} caseId={g.id} />
            )}
            {choices.length > 0 ? (
              <div className="ops-decisions">
                {choices.map((type, i) => (
                  <Button
                    data-action={type}
                    key={type}
                    variant={
                      type === "approve"
                        ? "confirm"
                        : i === 0
                          ? "default"
                          : "outline"
                    }
                    onClick={(event) => {
                      trigger.current = event.currentTarget;
                      setNotice("");
                      setDecision(type);
                    }}
                  >
                    {actions[type][0]}
                    <ArrowRight size={15} />
                  </Button>
                ))}
              </div>
            ) : (
              <p className="ops-context">
                {g.status === "Awaiting approval"
                  ? "Waiting for an approving official to approve or return this case."
                  : "No decisions are available for this case right now."}
              </p>
            )}
          </section>
          <section className="ops-box">
            <h2>
              <Bot />
              Agent activity
            </h2>
            {demo && <small>Simulated · No live execution</small>}
            {g.agent ? (
              <>
                <h3>{g.agent.state}</h3>
                <p>{g.agent.summary}</p>
                {g.agent.recommendation && (
                  <>
                    <h3>Recommendation</h3>
                    <p>{g.agent.recommendation}</p>
                  </>
                )}
              </>
            ) : (
              <p>No current execution status available.</p>
            )}
          </section>
        </div>
      </div>
      {decision && (
        <DecisionDialog
          g={g}
          type={decision}
          restoreFocus={() => (focus.current ?? trigger.current)?.focus()}
          close={() => setDecision(undefined)}
          success={(message) => {
            setDecision(undefined);
            setNotice(message);
          }}
        />
      )}
    </motion.div>
  );
}
