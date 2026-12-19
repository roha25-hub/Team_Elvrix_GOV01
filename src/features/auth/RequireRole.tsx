import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { demo } from "@/hooks/useGrievances";
import {
  atLeast,
  homeFor,
  roleLabel,
  useSession,
  type Role,
} from "@/hooks/useSession";
import { Button } from "@/components/ui/button";

const needs: Record<Role, string> = {
  citizen: "a signed-in account",
  officer: "a government staff account",
  approver: "an approving official or administrator account",
  admin: "an administrator account",
};

/**
 * Shows the page only to users with at least `role` (or exactly `role` when `only` is set:
 * citizen pages are for citizen accounts; staff are sent to their own dashboard).
 * This is a convenience for the UI; the backend enforces every permission itself.
 */
export function RequireRole({
  role,
  only = false,
  children,
}: {
  role: Role;
  only?: boolean;
  children: ReactNode;
}) {
  const { data: user, isPending, isError, refetch } = useSession();
  const location = useLocation();
  if (demo) return children;
  if (isPending)
    return (
      <p className="state" role="status">
        Checking your session…
      </p>
    );
  if (isError)
    return (
      <div className="state" role="alert">
        <p>Can’t reach the CivicResolve server. Check your connection.</p>
        <Button onClick={() => refetch()}>Retry</Button>
      </div>
    );
  if (!user)
    return (
      <Navigate
        replace
        to={"/login?next=" + encodeURIComponent(location.pathname + location.search)}
      />
    );
  if (only && user.role !== role)
    return <Navigate replace to={homeFor(user)} />;
  if (!atLeast(user, role))
    return (
      <section className="state">
        <h1>Access restricted</h1>
        <p>
          This area needs {needs[role]}. You are signed in as{" "}
          {roleLabel[user.role].toLowerCase()}.
        </p>
        <Link to={homeFor(user)}>Go to your dashboard</Link>
      </section>
    );
  return children;
}
