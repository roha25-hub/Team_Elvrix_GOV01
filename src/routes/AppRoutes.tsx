import { Routes, Route, Link } from "react-router";
import { Shell } from "@/layouts/Shell";
import { Tracker } from "@/pages/Tracker";
import { CaseDetails } from "@/pages/CaseDetails";
import { Home } from "@/pages/Home";
import { Report } from "@/pages/Report";
import { Auth } from "@/pages/Auth";
import { RequireRole } from "@/features/auth/RequireRole";
import { lazy, Suspense } from "react";
const CommandCenter = lazy(() => import("@/pages/CommandCenter"));
// Staff-only workspace: loaded when an officer opens it, not by every citizen.
const Officer = lazy(() =>
  import("@/pages/Officer").then((m) => ({ default: m.Officer })),
);
const Admin = lazy(() => import("@/pages/Admin"));
const Account = lazy(() => import("@/pages/Account"));
const Privacy = lazy(() => import("@/pages/Privacy"));
const loading = (
  <p className="state" role="status">
    Loading…
  </p>
);

/*
 * Dashboards
 *   Citizen Dashboard     /citizen, /citizen/:id, /report   citizen accounts only (staff are sent to their dashboard)
 *   Officer Workspace     /officer                          officer, approver, admin
 *   Agent Command Center  /agents                           approver, admin
 *   Admin console         /admin                            admin
 * Also: /account (any signed-in user), /privacy (public)
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="agents"
        element={
          <RequireRole role="approver">
            <Suspense
              fallback={
                <p className="state" role="status">
                  Loading command center…
                </p>
              }
            >
              <CommandCenter />
            </Suspense>
          </RequireRole>
        }
      />
      <Route
        path="officer/:id?"
        element={
          <RequireRole role="officer">
            <Suspense fallback={loading}>
              <Officer />
            </Suspense>
          </RequireRole>
        }
      />
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="login" element={<Auth key="login" mode="login" />} />
        <Route path="register" element={<Auth key="register" mode="register" />} />
        <Route
          path="privacy"
          element={
            <Suspense fallback={loading}>
              <Privacy />
            </Suspense>
          }
        />
        <Route
          path="account"
          element={
            <RequireRole role="citizen">
              <Suspense fallback={loading}>
                <Account />
              </Suspense>
            </RequireRole>
          }
        />
        <Route
          path="admin"
          element={
            <RequireRole role="admin">
              <Suspense fallback={loading}>
                <Admin />
              </Suspense>
            </RequireRole>
          }
        />
        <Route
          path="citizen/:id"
          element={
            <RequireRole role="citizen" only>
              <CaseDetails />
            </RequireRole>
          }
        />
        <Route
          path="report"
          element={
            <RequireRole role="citizen" only>
              <Report />
            </RequireRole>
          }
        />
        <Route
          path="citizen"
          element={
            <RequireRole role="citizen" only>
              <Tracker key="citizen" workspace="citizen" />
            </RequireRole>
          }
        />

        <Route
          path="*"
          element={
            <section className="state">
              <h1>Page not found</h1>
              <Link to="/citizen">Return to Citizen Portal</Link>
            </section>
          }
        />
      </Route>
    </Routes>
  );
}
