import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import {
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Landmark,
  LogIn,
  LogOut,
  Menu,
  Settings2,
  UserRound,
  Workflow,
  X,
} from "lucide-react";
import { Panel } from "@/components/Panel";
import { Button } from "@/components/ui/button";
import { demo } from "@/hooks/useGrievances";
import { useEffect, useRef, useState } from "react";
import { atLeast, homeFor, roleLabel, useLogout, useSession } from "@/hooks/useSession";
import { NotificationBell } from "@/features/NotificationBell";
import "@/styles/auth.css";

const titles: Record<string, string> = {
  "/": "Civic intelligence",
  "/citizen": "Citizen Portal",
  "/officer": "Officer Workspace",
  "/agents": "Agent Command Center",
  "/report": "Report an Issue",
  "/login": "Sign in",
  "/register": "Create account",
  "/admin": "Admin console",
  "/account": "My account",
  "/privacy": "Privacy notice",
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
  const { data: user } = useSession();
  const staffAccess = demo || atLeast(user, "officer");
  const commandAccess = demo || atLeast(user, "approver");
  const adminAccess = !demo && atLeast(user, "admin");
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
        {!staffAccess || demo ? (
          <NavLink to="/citizen">My grievances</NavLink>
        ) : (
          <NavLink to={homeFor(user!)}>My dashboard</NavLink>
        )}
        {staffAccess && (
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
              {commandAccess && (
                <NavLink to="/agents">
                  <Workflow size={17} /> Agent Command Center
                </NavLink>
              )}
              {adminAccess && (
                <NavLink to="/admin">
                  <Settings2 size={17} /> Admin console
                </NavLink>
              )}
            </div>
          )}
        </div>
        )}
        {(!staffAccess || demo) && (
          <Link className="mobile-report" to="/report">
            Report an Issue <ArrowUpRight size={16} />
          </Link>
        )}
      </div>
    </nav>
  );
}
function Account() {
  const { data: user, isPending } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  if (isPending) return null;
  if (!user)
    return (
      <div className="account">
        <Link to="/login">
          <LogIn size={16} /> Sign in
        </Link>
        <Link to="/register" className="nav-cta">
          Register
        </Link>
      </div>
    );
  return (
    <div className="account">
      <NotificationBell />
      <Link className="account-name" to="/account" title="My account">
        <span>
          <UserRound size={15} aria-hidden /> {user.name ?? "Signed in"}
        </span>
        <small>
          {roleLabel[user.role]}
          {user.department ? " · " + user.department : ""}
        </small>
      </Link>
      <Button
        variant="ghost"
        disabled={logout.isPending}
        onClick={() =>
          logout.mutate(undefined, { onSettled: () => navigate("/") })
        }
      >
        <LogOut size={17} /> Sign out
      </Button>
    </div>
  );
}
export function Shell() {
  const { pathname, hash, key } = useLocation();
  const { data: user } = useSession();
  const staff = !demo && atLeast(user, "officer");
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
            {demo ? <span className="demo">Demo mode</span> : <Account />}
            {pathname === "/" && !staff ? (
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
                      : "Open full details on a closed case or one awaiting approval to dispute the resolution. The case is reopened for another review."}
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
          {staff && user ? (
            <Link to={homeFor(user)}>My dashboard</Link>
          ) : (
            <>
              <Link to="/citizen">Citizen Portal</Link>
              <Link to="/report">Report an Issue</Link>
            </>
          )}
          <Link to="/privacy">Privacy</Link>
        </div>
      </footer>
    </>
  );
}
