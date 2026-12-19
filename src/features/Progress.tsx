import { Check, RotateCcw } from "lucide-react";
import type { Grievance } from "@/types/grievance";
import { blockers } from "./officer/model";
export function Progress({ g }: { g: Grievance }) {
  const checked = !blockers(g).length;
  const stage = !g.confirmed
    ? 1
    : g.status === "Closed" && checked
      ? 5
      : g.status === "Awaiting approval" && checked
        ? 4
        : g.status === "Closed" || g.status === "Awaiting approval"
          ? 3
          : 2;
  const steps = [
    "Reported",
    "Ownership",
    g.status === "Reopened" ? "Recheck" : "Work",
    "Evidence",
    "Approval",
  ];
  return (
    <ol className="case-progress" aria-label="Case progress">
      {steps.map((name, i) => (
        <li
          key={name}
          data-done={i < stage}
          aria-current={i === stage ? "step" : undefined}
        >
          <span>
            {i < stage ? (
              <Check size={16} strokeWidth={3} />
            ) : name === "Recheck" ? (
              <RotateCcw size={15} />
            ) : (
              i + 1
            )}
          </span>
          {name}
          {i < stage && <span className="sr-only"> completed</span>}
        </li>
      ))}
    </ol>
  );
}
