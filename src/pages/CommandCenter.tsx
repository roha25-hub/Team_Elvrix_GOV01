import { LoadingRows } from "@/components/Feedback";
import { lazy, Suspense, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Activity,
  Map,
  ChartColumn,
  ShieldCheck,
  ArrowUpRight,
  RefreshCw,
  Landmark,
  Radar,
} from "lucide-react";
import { demo, useOperations } from "@/hooks/useGrievances";
import { Button } from "@/components/ui/button";
import { Execution } from "@/features/agents/Execution";
import { Analytics, Audit } from "@/features/agents/Insights";
import { Watchdog } from "@/features/agents/Watchdog";
import { WorkspaceAccessError } from "@/services/http";
import "@/styles/command.css";
const CivicMap = lazy(() => import("@/features/agents/CivicMap"));
const views = [
  ["execution", "Execution", Activity],
  ["watchdog", "Watchdog", Radar],
  ["map", "Civic map", Map],
  ["analytics", "Analytics", ChartColumn],
  ["audit", "Security & audit", ShieldCheck],
] as const;
export default function CommandCenter() {
  const [params] = useSearchParams();
  const view =
    views.find(([key]) => key === params.get("view"))?.[0] ?? "execution";
  const {
    data = [],
    isPending,
    isFetching,
    isError,
    error,
    refetch,
  } = useOperations();
  useEffect(() => {
    document.title = "Agent Command Center | CivicResolve";
    window.scrollTo(0, 0);
  }, [view]);
  return (
    <div className="command">
      <a className="sr-only focus:not-sr-only" href="#command">
        Skip to workspace
      </a>
      <div className="cc-top">
        <div className="cc-wrap">
          <Link to="/" className="logo">
            <img alt="" src="/mark.svg" width="34" />
            CivicResolve
          </Link>
          <Link
            className="cc-officer"
            to="/officer"
            aria-label="Officer Workspace"
          >
            <Landmark size={16} />
            <span>Officer Workspace</span>
            <ArrowUpRight size={15} />
          </Link>
          <span className={demo ? "demo" : "cc-source"}>
            {demo ? "Demo mode" : "Live agent data"}
          </span>
        </div>
      </div>
      <main id="command" className="cc-wrap">
        <div className="cc-intro">
          <div>
            <h1>Agent Command Center</h1>
            <p>
              {demo
                ? "Simulated execution and audit data · No live agent activity."
                : "Every step the agent recorded for each case: intake, classification, duplicate check, routing, ownership, evidence and human approval."}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              size={16}
              className={isFetching ? "motion-safe:animate-spin" : ""}
            />
            Refresh
          </Button>
        </div>
        <nav aria-label="Command center sections">
          {views.map(([key, label, Icon]) => (
            <Link
              aria-current={key === view ? "page" : undefined}
              key={key}
              to={{
                pathname: "/agents",
                search:
                  "?view=" +
                  key +
                  (params.has("case")
                    ? "&case=" + encodeURIComponent(params.get("case")!)
                    : ""),
              }}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </nav>
        {view === "watchdog" ? (
          <Watchdog />
        ) : isPending ? (
          <LoadingRows label="Loading operations…" />
        ) : isError ? (
          <div role="alert" className="state">
            <p>
              {error instanceof WorkspaceAccessError
                ? error.message
                : "Couldn’t load operations. Check your connection or local storage."}
            </p>
            <Button onClick={() => refetch()}>Retry</Button>
          </div>
        ) : !data.length ? (
          <div className="state" role="status">
            No case records available.
          </div>
        ) : view === "map" ? (
          <Suspense fallback={<p role="status">Loading map…</p>}>
            <CivicMap cases={data} />
          </Suspense>
        ) : view === "analytics" ? (
          <Analytics cases={data} />
        ) : view === "audit" ? (
          <Audit cases={data} />
        ) : (
          <Execution cases={data} />
        )}
        <Link className="cc-link cc-return" to="/officer">
          Review outstanding work <ArrowUpRight size={16} />
        </Link>
      </main>
    </div>
  );
}
