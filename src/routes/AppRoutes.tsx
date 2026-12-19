import { Routes, Route, Link } from "react-router";
import { Shell } from "@/layouts/Shell";
import { Tracker } from "@/pages/Tracker";
import { CaseDetails } from "@/pages/CaseDetails";
import { Home } from "@/pages/Home";
import { Report } from "@/pages/Report";
import { Officer } from "@/pages/Officer";
import { lazy, Suspense } from "react";
const CommandCenter = lazy(() => import("@/pages/CommandCenter"));
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="agents"
        element={
          <Suspense
            fallback={
              <p className="state" role="status">
                Loading command center…
              </p>
            }
          >
            <CommandCenter />
          </Suspense>
        }
      />
      <Route path="officer/:id?" element={<Officer />} />
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="citizen/:id" element={<CaseDetails />} />
        <Route path="report" element={<Report />} />
        <Route
          path="citizen"
          element={<Tracker key="citizen" workspace="citizen" />}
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
