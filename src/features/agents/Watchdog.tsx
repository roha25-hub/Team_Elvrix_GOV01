import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import {
  AlarmClock,
  ArrowLeftRight,
  BellRing,
  FileText,
  Landmark,
  Newspaper,
  Radar,
  ScanSearch,
  ShieldAlert,
  TimerReset,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AgentWorking } from "@/features/AgentWorking";
import { demo } from "@/hooks/useGrievances";
import {
  watchdogApi,
  type WatchdogFinding,
  type WatchdogRun,
} from "@/services/http";
import "@/styles/realworld.css";

const STEPS = [
  ["Scanning every open case", "rules · no AI", ScanSearch],
  ["Checking deadlines (75% rule)", "rules", AlarmClock],
  ["Looking for department ping-pong", "transfer history", ArrowLeftRight],
  ["Reading today's official notices", "Olostep", Newspaper],
  ["Writing escalation briefs", "Gemini", FileText],
  ["Alerting officials", "notifications", BellRing],
] as const;

const KIND = {
  ping_pong: ["Department ping-pong", ArrowLeftRight],
  overdue: ["Overdue", ShieldAlert],
  sla_risk: ["Deadline at risk", TimerReset],
} as const;

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function Watchdog() {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: ["watchdog"],
    queryFn: ({ signal }) => watchdogApi.status(signal),
    enabled: !demo,
    refetchInterval: 60_000,
  });
  const run = useMutation({
    mutationFn: () => watchdogApi.run(),
    onSuccess: (data: WatchdogRun) => client.setQueryData(["watchdog"], data),
  });

  if (demo)
    return (
      <div className="state" role="status">
        The Watchdog agent runs on the live backend only.
      </div>
    );

  const data = run.data ?? status.data;
  const last = data?.runs[0];
  return (
    <section className="watchdog" aria-labelledby="watchdog-title">
      <div className="watchdog-head">
        <div>
          <h2 id="watchdog-title">
            <Radar size={20} aria-hidden /> Watchdog agent
          </h2>
          <p>
            Watches every open case so nothing quietly stalls: deadlines at 75%,
            overdue work and cases bounced between departments. It checks
            today's official notices with Olostep and writes an escalation brief
            for senior officials. It only recommends; it never moves or closes a
            case.
          </p>
          <p className="watchdog-meta">
            Runs automatically every {data?.everyMinutes ?? 60} minutes
            {last &&
              ` · last cycle ${time(last.startedAt)} (${
                last.trigger === "manual"
                  ? "run by " + (last.by ?? "an official")
                  : "automatic"
              })`}
          </p>
        </div>
        <Button onClick={() => run.mutate()} disabled={run.isPending}>
          <Radar size={16} aria-hidden />
          {run.isPending ? "Running…" : "Run Watchdog Cycle"}
        </Button>
      </div>

      {run.isPending && (
        <AgentWorking
          title="The Watchdog agent is checking every open case…"
          steps={STEPS}
        />
      )}
      {run.error && <p role="alert">{run.error.message}</p>}
      {run.data && (
        <p className="watchdog-result" role="status">
          Scanned {run.data.result.scanned} open case
          {run.data.result.scanned === 1 ? "" : "s"} ·{" "}
          {run.data.result.newFindings
            ? `${run.data.result.newFindings} new problem${run.data.result.newFindings === 1 ? "" : "s"} · ${run.data.result.briefs} brief${run.data.result.briefs === 1 ? "" : "s"} written`
            : "no new problems (cases already flagged in the last 24 h are not repeated)"}
          {run.data.result.citiesChecked.length > 0 &&
            ` · official notices checked for ${run.data.result.citiesChecked.join(", ")} (Olostep)`}
        </p>
      )}

      {status.isPending && !data ? (
        <p role="status">Loading watchdog…</p>
      ) : status.isError && !data ? (
        <p role="alert">Couldn't load the watchdog. {status.error.message}</p>
      ) : !data?.findings.length ? (
        <div className="state" role="status">
          No stalled cases in the last 24 hours.
        </div>
      ) : (
        <>
          <h3 className="watchdog-sub">
            Flagged in the last 24 hours ({data.findings.length})
          </h3>
          <ul className="watchdog-list">
            {data.findings.map((f) => (
              <FindingCard key={f.id} f={f} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function FindingCard({ f }: { f: WatchdogFinding }) {
  const [label, Icon] = KIND[f.kind];
  const b = f.brief;
  return (
    <li className="watchdog-card" data-kind={f.kind}>
      <div className="watchdog-card-head">
        <span className="watchdog-kind">
          <Icon size={15} aria-hidden /> {label}
        </span>
        {b && (
          <span className={"watchdog-urgency " + b.urgency}>
            {b.urgency} urgency
          </span>
        )}
        <Link to={"/officer/" + encodeURIComponent(f.ref)}>
          {f.ref} · {f.title}
        </Link>
      </div>
      {b ? (
        <>
          <strong className="watchdog-headline">{b.headline}</strong>
          <p>{b.situation}</p>
          <p>
            <b>Recommended:</b> {b.action}
          </p>
          <p className="watchdog-notices">
            <Newspaper size={14} aria-hidden />{" "}
            {b.noticesChecked
              ? b.blockers
              : "Official notices could not be checked."}
          </p>
        </>
      ) : (
        <p>{f.detail}</p>
      )}
      {f.kind === "ping_pong" && f.recommended && (
        <p className="watchdog-owner">
          <Landmark size={15} aria-hidden /> Suggested owner:{" "}
          <strong>{f.recommended}</strong> (official directory read by Olostep)
          {f.recommendedSource && (
            <>
              {" · "}
              <a href={f.recommendedSource} target="_blank" rel="noreferrer">
                official page
              </a>
            </>
          )}
        </p>
      )}
      <small>
        {f.detail} · now with {f.department ?? "no department"} · flagged{" "}
        {time(f.at)}
      </small>
    </li>
  );
}
