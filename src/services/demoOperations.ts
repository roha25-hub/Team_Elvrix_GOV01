import type { Grievance } from "@/types/grievance";
import type { StepEvent } from "@/types/operations";
import { categories } from "@/utils/categories";
import { blockers } from "@/features/officer/model";
const points: Record<string, [number, number]> = {
  "CR-1048": [18.558, 73.786],
  "CR-1043": [18.508, 73.81],
  "CR-1036": [18.531, 73.85],
  "CR-1029": [18.562, 73.808],
  "CR-1012": [18.599, 73.764],
};
const examples: Record<string, NonNullable<Grievance["auditEvents"]>> = {
  "CR-1048": [
    {
      kind: "Invalid input",
      at: "2026-12-18",
      summary: "A photo with an unsupported format was declined before upload.",
    },
  ],
  "CR-1043": [
    {
      kind: "Transition rejected",
      at: "2026-12-17",
      summary:
        "An attempt to close the case before confirming ownership was blocked.",
    },
  ],
  "CR-1036": [
    {
      kind: "Authorization denied",
      at: "2026-12-16",
      summary:
        "A user without approval permission attempted to sign off on the repair.",
    },
  ],
  "CR-1012": [
    {
      kind: "Execution failed",
      at: "2026-12-12",
      summary:
        "The inspection tool could not locate a matching repair photo. Manual review requested.",
    },
  ],
};
export function demoOperations(g: Grievance): Grievance {
  const closed = g.status === "Closed" && !blockers(g).length;
  const approval = g.status === "Awaiting approval" && !blockers(g).length;
  const activeStep = closed
    ? null
    : !g.confirmed
      ? "ownership"
      : approval
        ? "approval"
        : "evidence";
  const state = closed
    ? "Completed"
    : g.agent?.state === "Failed" || g.agent?.state === "Uncertain"
      ? g.agent.state
      : "Pending";
  const start = g.reportedAt ?? g.history?.[0]?.date ?? g.updated;
  const routed = g.history
    ?.filter((e) => e.message.startsWith("Transferred"))
    .at(-1);
  const ownership = g.history
    ?.filter((e) => e.actor === "Department" && /ownership/i.test(e.message))
    .at(-1);
  const events: StepEvent[] = [
    {
      step: "intake",
      state: "Completed",
      tool: "Report validation",
      at: start,
      summary: "Registered " + g.id + " at " + g.location + ".",
      evidence: g.description || g.title,
    },
    {
      step: "classification",
      state: "Completed",
      tool: "Issue classifier",
      at: start,
      summary: "Classified as " + categories[g.category][0] + ".",
      evidence: g.title,
    },
    {
      step: "duplicate",
      state: "Completed",
      tool: "Case lookup",
      at: start,
      summary: "Sample review retained a separate case.",
      evidence: g.location + " · " + categories[g.category][0],
    },
    {
      step: "routing",
      state: "Completed",
      tool: "Department directory",
      at: routed?.date ?? start,
      summary: "Routed to " + g.department + ".",
      evidence: routed?.message,
    },
  ];
  if (g.confirmed)
    events.push({
      step: "ownership",
      state: "Completed",
      summary: g.department + " confirmed responsibility.",
      at: ownership?.date ?? g.updated,
    });
  if (approval || closed)
    events.push({
      step: "evidence",
      state: "Completed",
      tool: "Evidence review",
      summary: "Checked the submitted location and repair record.",
      evidence: g.evidence ?? undefined,
      at: g.resolution?.submittedAt ?? g.updated,
    });
  if (closed)
    events.push({
      step: "approval",
      state: "Completed",
      summary: "Closure approved by " + g.approvedBy + ".",
      at:
        g.history
          ?.filter((e) => e.message.startsWith("Closure approved"))
          .at(-1)?.date ?? g.updated,
    });
  if (activeStep) {
    const step = activeStep;
    events.push({
      step,
      state,
      at: g.updated,
      summary:
        step === "approval"
          ? "Waiting for an authorized officer to approve or return the resolution."
          : (g.agent?.summary ?? g.outstanding[0] ?? "Awaiting review."),
      tool: step === "evidence" ? "Evidence review" : undefined,
      evidence: g.agent?.recommendation ?? g.evidence ?? undefined,
      retry:
        state === "Failed"
          ? "Paused until new evidence is supplied. No automatic retry."
          : undefined,
    });
  }
  return {
    ...g,
    coordinates: g.coordinates ?? points[g.id],
    execution: { state, activeStep, events },
    auditEvents: examples[g.id] ?? [],
  };
}
