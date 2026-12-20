import { Reveal, LoadingRows } from "@/components/Feedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams, useLocation } from "react-router";
import {
  ArrowLeft,
  MapPin,
  Landmark,
  ClipboardList,
  History,
  ShieldCheck,
  MessageSquareWarning,
  ArrowRight,
  Paperclip,
} from "lucide-react";
import { demo, useCitizenAction, useGrievances } from "@/hooks/useGrievances";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import type { Grievance } from "@/types/grievance";
import { categories, canDispute, formatDate } from "@/utils/categories";
import { DueBadge } from "@/features/DueBadge";
import { PhotoCheckNote } from "@/features/PhotoCheckNote";
import { OlostepSource } from "@/features/OlostepSource";
import { HistoryIntegrity } from "@/features/HistoryIntegrity";
import "@/styles/realworld.css";
import { CaseTracker } from "@/features/CaseTracker";
import { EvidenceViewer } from "@/components/EvidenceViewer";
import { hasSamplePhoto } from "@/features/SamplePhoto";
import { blockers } from "@/features/officer/model";
import { Button } from "@/components/ui/button";

export function CaseDetails() {
  const { id } = useParams();
  const { data, isPending, isError, refetch } = useGrievances("citizen");
  const item = data?.find((g) => g.id === id);
  return (
    <div className="case-page">
      <Link className="text-link" to="/citizen">
        <ArrowLeft size={16} />
        My grievances
      </Link>
      {isPending ? (
        <LoadingRows label="Loading case…" />
      ) : isError ? (
        <div className="state" role="alert">
          <p>
            Couldn’t load this case. Check your connection or browser storage.
          </p>
          <Button onClick={() => refetch()}>Retry</Button>
        </div>
      ) : item ? (
        <CaseView key={item.id} g={item} />
      ) : (
        <div className="state">
          <h1>Case unavailable</h1>
          <p>
            Check the reference or return to My grievances.
            {demo && " Demo cases are specific to this browser tab."}
          </p>
        </div>
      )}
    </div>
  );
}
function CaseView({ g }: { g: Grievance }) {
  const action = useCitizenAction();
  const open = canDispute(g);
  const [confirmation, setConfirmation] = useState("");
  const notice = useRef<HTMLParagraphElement>(null);
  const verify =
    g.status === "Reopened"
      ? "Disputed · new verification required"
      : g.status === "Closed"
        ? blockers(g).length
          ? "Closed · evidence details incomplete"
          : "Verified and approved"
        : g.status === "Awaiting approval"
          ? blockers(g).length
            ? "Evidence review required"
            : "Awaiting official approval"
          : g.evidence
            ? "Evidence received"
            : "Awaiting repair evidence";
  useEffect(() => {
    if (confirmation) notice.current?.focus();
  }, [confirmation]);
  return (
    <>
      <div className="case-title">
        <div>
          <p className="kicker">{categories[g.category][0]}</p>
          <h1>{g.title}</h1>
          <div className="case-meta">
            <span>{g.id}</span>
            <span>
              <MapPin size={15} />
              {g.location}
            </span>
            <span>Updated {formatDate(g.updated)}</span>
          </div>
          <div className="case-facts">
            <DueBadge g={g} />
            {g.contact && (
              <span>
                Department contact:{" "}
                <a href={"tel:" + g.contact.replace(/[^\d+]/g, "")}>
                  {g.contact}
                </a>
              </span>
            )}
          </div>
        </div>
        <span className="badge" data-status={g.status}>
          {g.status}
        </span>
      </div>
      {confirmation && (
        <p role="status" ref={notice} tabIndex={-1} className="success">
          {confirmation}
        </p>
      )}
      <CaseTracker g={g} />
      <div className="case-grid">
        <div className="case-body">
          <section className="card">
            <h2>
              <ClipboardList />
              Case overview
            </h2>
            {g.description && <p className="preserve">{g.description}</p>}
            <div className="owner">
              <Landmark />
              <div>
                <strong>{g.department}</strong>
                <p>
                  {g.confirmed
                    ? "Ownership confirmed"
                    : "Ownership confirmation pending"}
                </p>
                <OlostepSource g={g} />
              </div>
            </div>
            <h3>Outstanding work</h3>
            {g.outstanding.length ? (
              <ul>
                {g.outstanding.map((task, i) => (
                  <li key={i}>{task}</li>
                ))}
              </ul>
            ) : (
              <p>No outstanding work.</p>
            )}
          </section>
          <section className="card">
            <h2>
              <ShieldCheck />
              Resolution verification
            </h2>
            <p
              className="verification"
              data-incomplete={blockers(g).length > 0}
            >
              {verify}
            </p>
            <h3>
              {g.status === "Reopened"
                ? "Previous resolution evidence"
                : "Resolution evidence"}
            </h3>
            <p>{g.evidence || "No repair evidence submitted."}</p>
            {open && (
              <a href="#dispute" className="text-link jump-dispute">
                Dispute this resolution ↓
              </a>
            )}
            {g.approvedBy && <p>Approved by {g.approvedBy}</p>}
            {g.dispute && (
              <>
                <h3>Dispute reason</h3>
                <p className="preserve">{g.dispute.reason}</p>
              </>
            )}
            {(hasSamplePhoto(g, false) ||
              hasSamplePhoto(g, true) ||
              g.photo ||
              g.resolution?.photo ||
              g.dispute?.photo) && (
              <>
                <h3>
                  <Paperclip size={16} />
                  Supporting photos
                </h3>
                <div className="photos">
                  {[false, true].map(
                    (after) =>
                      hasSamplePhoto(g, after) && (
                        <figure key={String(after)}>
                          <EvidenceViewer
                            alt={
                              after
                                ? "Submitted resolution"
                                : "Original complaint"
                            }
                            sample={after}
                          />
                          <figcaption>
                            Generated demo ·{" "}
                            {after
                              ? "Submitted resolution"
                              : "Original complaint"}
                          </figcaption>
                        </figure>
                      ),
                  )}
                  {g.photo && (
                    <figure>
                      <EvidenceViewer
                        src={g.photo}
                        alt="Original report evidence"
                      />
                      <figcaption>Original report</figcaption>
                      <PhotoCheckNote g={g} />
                    </figure>
                  )}
                  {g.resolution?.photo && (
                    <figure>
                      <EvidenceViewer
                        src={g.resolution.photo}
                        alt="Resolution evidence"
                      />
                      <figcaption>Submitted resolution</figcaption>
                    </figure>
                  )}
                  {g.dispute?.photo && (
                    <figure>
                      <EvidenceViewer
                        src={g.dispute.photo}
                        alt="Dispute evidence"
                      />
                      <figcaption>Dispute</figcaption>
                    </figure>
                  )}
                </div>
              </>
            )}
            {demo &&
              g.id.startsWith("DEMO-") &&
              g.status === "Under review" && (
                <div className="simulation">
                  <strong>Try a demo resolution</strong>
                  <p>
                    Preview an ownership confirmation and a repair claim. This
                    only updates the sample case in your tab.
                  </p>
                  <Button
                    variant="outline"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate(
                        { type: "simulate", id: g.id },
                        {
                          onSuccess: () =>
                            setConfirmation(
                              "Demo resolution added. Review the sample evidence and dispute it if the issue persists.",
                            ),
                        },
                      )
                    }
                  >
                    Simulate resolution <ArrowRight size={16} />
                  </Button>
                  {action.error && <p role="alert">{action.error.message}</p>}
                </div>
              )}
          </section>
          {open && (
            <Dispute
              id={g.id}
              onSaved={() =>
                setConfirmation(
                  demo
                    ? "Demo dispute saved. This case has been reopened in your tab. No department was contacted."
                    : "Dispute submitted. The case has been reopened and the department must verify the repair again.",
                )
              }
            />
          )}
        </div>
        <aside className="card timeline">
          <h2>
            <History />
            Case timeline
          </h2>
          <p>
            {demo
              ? "Demo history only. Agent and department actions are simulated."
              : "Recorded case and agent actions."}
          </p>
          <HistoryIntegrity g={g} />
          {g.history?.length ? (
            <ol>
              {g.history.map((item, i) => (
                <Reveal key={i} index={i}>
                  <strong>
                    {demo && item.actor !== "Citizen" ? "Simulated " : ""}
                    {item.actor}
                  </strong>
                  <time dateTime={item.date}>{formatDate(item.date)}</time>
                  <p>{item.message}</p>
                </Reveal>
              ))}
            </ol>
          ) : (
            <p>No action history available.</p>
          )}
        </aside>
      </div>
    </>
  );
}
function Dispute({ id, onSaved }: { id: string; onSaved: () => void }) {
  const action = useCitizenAction();
  const photo = usePhoto();
  const { hash } = useLocation();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (hash === "#dispute") field.current?.focus();
  }, [hash]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = field.current?.value.trim();
    if (!reason) {
      field.current?.setCustomValidity("Describe why the issue is unresolved.");
      field.current?.reportValidity();
      return;
    }
    if (!photo.busy && !photo.error && !action.isPending)
      void action
        .mutateAsync({
          type: "dispute",
          id,
          input: { reason, photo: photo.src },
        })
        .then(onSaved, () => {
          /* The mutation error is displayed below the form. */
        });
  }
  return (
    <form id="dispute" className="card dispute" onSubmit={submit}>
      <h2>
        <MessageSquareWarning />
        Dispute resolution
      </h2>
      <p>
        Still unresolved? Explain what needs another review.{" "}
        {demo
          ? "This will reopen the demo case in this tab."
          : "This reopens the case for the department and an approving official."}
      </p>
      <label>
        Dispute reason
        <textarea
          name="reason"
          ref={field}
          required
          maxLength={1500}
          rows={4}
          onChange={(e) => e.target.setCustomValidity("")}
          placeholder="What is still wrong at this location?"
        />
      </label>
      <PhotoField photo={photo} />
      {action.error && <p role="alert">{action.error.message}</p>}
      <button
        className="action"
        disabled={action.isPending || photo.busy || !!photo.error}
      >
        {action.isPending
          ? "Saving…"
          : demo
            ? "Submit demo dispute"
            : "Submit dispute"}{" "}
        <ArrowRight size={17} />
      </button>
    </form>
  );
}
