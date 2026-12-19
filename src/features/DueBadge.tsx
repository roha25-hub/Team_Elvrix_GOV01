import { AlarmClock, CalendarClock } from "lucide-react";
import type { Grievance } from "@/types/grievance";

const day = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Kolkata",
});

/** Response deadline for an open case: "Due 21 Dec", or "Overdue since 19 Dec · escalated". */
export function DueBadge({
  g,
  compact = false,
}: {
  g: Grievance;
  compact?: boolean;
}) {
  if (!g.dueAt || g.status === "Closed") return null;
  const due = day.format(new Date(g.dueAt));
  if (g.overdue)
    return (
      <span className="due-badge" data-overdue="true">
        <AlarmClock size={14} aria-hidden />
        {compact ? "Overdue" : "Overdue since " + due}
        {!compact &&
          (g.escalation ?? 0) > 0 &&
          " · escalated to senior officials"}
      </span>
    );
  return (
    <span className="due-badge">
      <CalendarClock size={14} aria-hidden />
      Due {due}
    </span>
  );
}
