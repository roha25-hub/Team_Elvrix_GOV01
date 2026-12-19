import { Link, NavLink, Outlet, useLocation } from "react-router";
import {
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Landmark,
  Menu,
  Workflow,
  X,
} from "lucide-react";
import { Panel } from "@/components/Panel";
import { Button } from "@/components/ui/button";
import { demo } from "@/hooks/useGrievances";
import { useEffect, useRef, useState } from "react";

const titles: Record<string, string> = {
  "/": "Civic intelligence",
  "/citizen": "Citizen Portal",
  "/officer": "Officer Workspace",
  "/agents": "Agent Command Center",
  "/report": "Report an Issue",
};
function Brand() {
  return (
    <Link className="logo" to="/">
      <img alt="" src="/mark.svg" width="37" />
      CivicResolve
    </Link>
  );
}
function Navigation() {
  const [menu, setMenu] = useState(false);
  const [staff, setStaff] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const workspace = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function dismiss(e: Event) {
      if (!ref.current?.contains(e.target as Node)) {
        setStaff(false);
        setMenu(false);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);
  return (
    <nav
      ref={ref}
      aria-label="Main"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (staff) {
            setStaff(false);
            workspace.current?.focus();
          } else if (menu) {
            setMenu(false);
            toggle.current?.focus();
          }
        }
      }}
    >
      <button
        ref={toggle}
        aria-label="Navigation"
        aria-expanded={menu}
        className="menu-toggle"
        onClick={() => {
          setMenu(!menu);
          setStaff(false);
        }}
      >
        {menu ? <X /> : <Menu />}
      </button>
      <div
        className="nav-list"
        data-open={menu}
        onClick={(e) => {
          if ((e.target as Element).closest("a")) {
            setMenu(false);
            setStaff(false);
          }
        }}
      >
        <NavLink to="/" end>
          Home
        </NavLink>
        <Link to="/#workflow">How it works</Link>
        <NavLink to="/citizen">My grievances</NavLink>
        <div className="staff">
          <button
            ref={workspace}
            aria-expanded={staff}
            onClick={() => setStaff(!staff)}
          >
            Workspaces <ChevronDown size={15} />
          </button>
          {staff && (
            <div className="staff-list">
              <small>Authorized staff</small>
              <NavLink to="/officer">
                <Landmark size={17} /> Officer Workspace
              </NavLink>
              <NavLink to="/agents">
                <Workflow size={17} /> Agent Command Center
              </NavLink>
            </div>
          )}
        </div>
        <Link className="mobile-report" to="/report">
          Report an Issue <ArrowUpRight size={16} />
        </Link>
      </div>
    </nav>
  );
}
export function Shell() {
  const { pathname, hash, key } = useLocation();
  useEffect(() => {
    document.title =
      (titles[pathname] ??
        (pathname.startsWith("/citizen/")
          ? "Grievance details"
          : "Page not found")) + " | CivicResolve";
    if (hash === "#workflow") {
      const section = document.getElementById("workflow");
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
      return;
    }
    if (hash === "#dispute" && document.getElementById("dispute")) return;
    window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [pathname, hash, key]);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header>
        <div className="wrap bar">
          <Brand />
          <Navigation key={key} />
          <div className="utilities">
            {demo && <span className="demo">Demo mode</span>}
            {pathname === "/" ? (
              <Link to="/report" className="nav-cta">
                Report an Issue <ArrowUpRight size={16} />
              </Link>
            ) : (
              <Panel
                trigger={
                  <Button variant="ghost" aria-label="How tracking works">
                    <CircleHelp size={21} />
                  </Button>
                }
                title="How tracking works"
                description="Every grievance deserves a verified resolution."
              >
                <dl>
                  <dt>Department ownership</dt>
                  <dd>
                    The assigned department confirms responsibility before work
                    begins.
                  </dd>
                  <dt>Evidence review</dt>
                  <dd>
                    Open a grievance to check the evidence summary and
                    outstanding work.
                  </dd>
                  <dt>Final approval</dt>
                  <dd>
                    Only an authorized official can approve closure after
                    verification.
                  </dd>
                  <dt>Disputes</dt>
                  <dd>
                    {demo
                      ? "Open full details on a closed case or one awaiting approval to dispute the resolution in this tab."
                      : "Online disputes are unavailable until the submission service is connected."}
                  </dd>
                </dl>
              </Panel>
            )}
          </div>
        </div>
      </header>
      <main
        tabIndex={-1}
        id="main"
        key={pathname}
        className={pathname === "/" ? "landing" : "wrap interior"}
      >
        <Outlet />
      </main>
      <footer>
        <div className="wrap">
          <Brand />
          <Link to="/#workflow">How it works</Link>
          <Link to="/citizen">Citizen Portal</Link>
          <Link to="/report">Report an Issue</Link>
        </div>
      </footer>
    </>
  );
}
