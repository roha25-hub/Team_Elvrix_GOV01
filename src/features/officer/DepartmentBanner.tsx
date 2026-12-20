import {
  Building2,
  Inbox,
  Hourglass,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { useSession } from "@/hooks/useSession";
import { categories } from "@/utils/categories";
import "@/styles/realworld.css";

/**
 * A department official's own dashboard: the server already returns only the complaints
 * the agent routed to this department, so these numbers are this department's alone.
 */
export function DepartmentBanner({ cases }: { cases: Grievance[] }) {
  const { data: user } = useSession();
  if (!user || user.role !== "officer" || !user.department) return null;
  const open = cases.filter((g) => g.status !== "Closed");
  const toAccept = open.filter((g) => !g.confirmed).length;
  const overdue = open.filter((g) => g.overdue).length;
  const soon = open.filter(
    (g) =>
      !g.overdue &&
      g.dueAt &&
      Date.parse(g.dueAt) - Date.now() < 24 * 3600 * 1000,
  ).length;
  const kinds = [...new Set(open.map((g) => categories[g.category][0]))];
  return (
    <section className="dept-banner" aria-label="Your department">
      <div className="dept-banner-name">
        <Building2 size={22} aria-hidden />
        <div>
          <strong>{user.department}</strong>
          <span>
            Department dashboard · complaints the agent routed to your
            department{kinds.length ? ": " + kinds.join(", ") : ""}
          </span>
        </div>
      </div>
      <ul className="dept-banner-stats">
        <li>
          <Inbox size={16} aria-hidden /> <b>{open.length}</b> open
        </li>
        <li data-tone={toAccept ? "warn" : undefined}>
          <CheckCircle2 size={16} aria-hidden /> <b>{toAccept}</b> to accept
        </li>
        <li data-tone={soon ? "warn" : undefined}>
          <Hourglass size={16} aria-hidden /> <b>{soon}</b> due in 24 h
        </li>
        <li data-tone={overdue ? "bad" : undefined}>
          <AlertTriangle size={16} aria-hidden /> <b>{overdue}</b> overdue
        </li>
      </ul>
    </section>
  );
}
