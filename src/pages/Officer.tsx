import { LoadingRows } from "@/components/Feedback";
import { useEffect, useState, useRef } from "react";
import { Link, useParams, useSearchParams, useLocation } from "react-router";
import {
  Archive,
  ArrowUpRight,
  ChevronRight,
  ClipboardCheck,
  MessageSquareWarning,
  Menu,
  RefreshCw,
  Workflow,
  House,
  Rows3,
  PanelLeftClose,
  Users,
  Landmark,
  ListChecks,
  ShieldCheck,
  AlarmClock,
  Settings2,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, useReducedMotion } from "motion/react";
import { demo, useGrievances } from "@/hooks/useGrievances";
import { atLeast, roleLabel, useLogout, useSession } from "@/hooks/useSession";
import { LogOut } from "lucide-react";
import { queues, type Queue } from "@/features/officer/model";
import { QueueList } from "@/features/officer/QueueList";
import { OfficerCase } from "@/features/officer/OfficerCase";
import { DepartmentBanner } from "@/features/officer/DepartmentBanner";
import { WorkspaceAccessError } from "@/services/http";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/features/NotificationBell";
import "@/styles/officer.css";
const links = [
  ["all", Rows3],
  ["overdue", AlarmClock],
  ["evidence", ClipboardCheck],
  ["disputes", MessageSquareWarning],
  ["closed", Archive],
] as const;
const metrics = [
  ["pending", Users],
  ["ownership", Landmark],
  ["evidence", ShieldCheck],
  ["disputes", MessageSquareWarning],
  ["work", ListChecks],
] as const;
function Sidebar({ queue, close }: { queue: Queue; close?: () => void }) {
  const { data: user } = useSession();
  const logout = useLogout();
  return (
    <div className="ops-side">
      <Link className="logo" to="/">
        <img src="/mark.svg" alt="" width={32} />
        CivicResolve
      </Link>
      <nav aria-label="Officer navigation" onClick={close}>
        <small>Operations</small>
        {links.map(([key, Icon]) => (
          <Link
            key={key}
            aria-current={
              key === queue ||
              (key === "all" &&
                ["ownership", "pending", "work"].includes(queue))
                ? "page"
                : undefined
            }
            to={key === "all" ? "/officer" : "/officer?queue=" + key}
          >
            {(key === queue ||
              (key === "all" &&
                ["pending", "work", "ownership"].includes(queue))) && (
              <motion.span
                aria-hidden
                className="ops-selection"
                layoutId={close ? "drawer-selection" : "rail-selection"}
                transition={{ duration: 0.17 }}
              />
            )}
            <Icon />
            {queues[key][0]}
          </Link>
        ))}
        <small>Workspaces</small>
        {(demo || atLeast(user, "approver")) && (
          <Link to="/agents">
            <Workflow />
            Agent Command Center
            <ArrowUpRight />
          </Link>
        )}
        {!demo && atLeast(user, "admin") && (
          <Link to="/admin">
            <Settings2 />
            Admin console
            <ArrowUpRight />
          </Link>
        )}
        <Link to={demo ? "/citizen" : "/"}>
          <House />
          {demo ? "Citizen Portal" : "Public home page"}
          <ArrowUpRight />
        </Link>
      </nav>
      <div className="ops-identity">
        <Landmark />
        <div>
          {demo ? "Officer Workspace" : (user?.name ?? "Officer Workspace")}
          <span>
            {demo
              ? "Local demonstration"
              : user
                ? roleLabel[user.role] +
                  (user.department ? " · " + user.department : "")
                : ""}
          </span>
        </div>
        {!demo && (
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            disabled={logout.isPending}
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => window.location.assign("/"),
              })
            }
          >
            <LogOut size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
export function Officer() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const requested = params.get("queue") ?? "all";
  const queue: Queue = Object.hasOwn(queues, requested)
    ? (requested as Queue)
    : "all";
  const [mobile, setMobile] = useState(false);
  const {
    data = [],
    isPending,
    isError,
    error,
    isFetching,
    refetch,
  } = useGrievances("officer");
  const reduced = useReducedMotion();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const item = data.find((g) => g.id === id);
  const title = id
    ? (item?.title ?? "Case review")
    : queue === "all"
      ? "Outstanding work"
      : queues[queue][0];
  useEffect(() => {
    document.title = title + " | Officer Workspace · CivicResolve";
  }, [title]);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  const back = "/officer" + (params.size ? "?" + params.toString() : "");
  return (
    <div className="ops">
      <a href="#ops-main" className="sr-only focus:not-sr-only">
        Skip to workspace
      </a>
      <aside className="ops-rail">
        <Sidebar queue={queue} />
      </aside>
      <div className="ops-content">
        <div className="ops-bar">
          <Dialog.Root open={mobile} onOpenChange={setMobile}>
            <Dialog.Trigger aria-label="Navigation" className="ops-mobile">
              <Menu />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-20 bg-slate-950/40" />
              <Dialog.Content
                className="ops-drawer"
                aria-describedby={undefined}
              >
                <Dialog.Title className="sr-only">Navigation</Dialog.Title>
                <Dialog.Close aria-label="Close navigation">
                  <PanelLeftClose />
                </Dialog.Close>
                <motion.div
                  initial={reduced ? false : { x: -24 }}
                  animate={{ x: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  <Sidebar queue={queue} close={() => setMobile(false)} />
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <span>Officer Workspace</span>
          <ChevronRight size={15} />
          <span>{id ? "Case review" : "Operations"}</span>
          {demo ? (
            <span className="demo">Demo mode</span>
          ) : (
            <>
              <span className="ops-read">Live</span>
              <NotificationBell />
            </>
          )}
        </div>
        <main id="ops-main" tabIndex={-1} ref={main}>
          {id && (
            <Link className="text-link" to={back}>
              ← Back to queue
            </Link>
          )}
          {isPending ? (
            <LoadingRows label="Loading cases…" />
          ) : isError ? (
            <div role="alert" className="state">
              <p>
                {error instanceof WorkspaceAccessError ? (
                  error.message
                ) : (
                  <>
                    Unable to load the officer queue. Check{" "}
                    {demo ? "browser storage" : "your access and connection"}{" "}
                    and retry.
                  </>
                )}
              </p>
              <Button onClick={() => refetch()}>Retry</Button>
            </div>
          ) : id ? (
            item ? (
              <OfficerCase key={id} g={item} />
            ) : (
              <div className="state">
                <h1>Case unavailable</h1>
                <p>This case was not returned for your workspace.</p>
              </div>
            )
          ) : (
            <>
              {!demo && <DepartmentBanner cases={data} />}
              <div className="ops-heading">
                <div>
                  <h1>{title}</h1>
                  <p>
                    Manage assignments, verify repairs and review citizen
                    disputes.
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={isFetching}
                  onClick={() => refetch()}
                >
                  <RefreshCw
                    size={15}
                    className={isFetching ? "motion-safe:animate-spin" : ""}
                  />
                  Refresh
                </Button>
              </div>
              <div className="ops-metrics">
                {metrics.map(([key, Icon]) => {
                  const selected = data.filter(queues[key][1]);
                  const count =
                    key === "work"
                      ? selected.reduce((n, g) => n + g.outstanding.length, 0)
                      : selected.length;
                  const unknown =
                    key === "pending" &&
                    data.some(
                      (g) => g.status !== "Closed" && g.assignee === undefined,
                    );
                  return (
                    <button
                      key={key}
                      disabled={unknown}
                      aria-pressed={key === queue}
                      onClick={() =>
                        setParams(key === queue ? {} : { queue: key })
                      }
                    >
                      <Icon size={19} />
                      <motion.b
                        key={count}
                        initial={reduced ? false : { y: 3, opacity: 0.4 }}
                        animate={{ y: 0, opacity: 1 }}
                      >
                        {unknown ? "—" : count}
                      </motion.b>
                      <span>
                        {unknown
                          ? "Assignment data unavailable"
                          : key === "evidence"
                            ? "Awaiting review"
                            : queues[key][0]}
                      </span>
                    </button>
                  );
                })}
              </div>
              <QueueList queue={queue} data={data} />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
