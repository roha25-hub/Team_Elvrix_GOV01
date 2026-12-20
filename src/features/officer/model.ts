import type { Grievance, OfficerAction } from "@/types/grievance";
import { categories } from "@/utils/categories";
export type Decision = OfficerAction["type"];
export const departments = Object.values(categories).map(([, name]) => name);
export const actions: Record<Decision, [string, string]> = {
  claim: [
    "Assign to me",
    "Take responsibility for coordinating this case as the duty officer.",
  ],
  accept: [
    "Accept ownership",
    "Confirm your department will carry out the outstanding work.",
  ],
  transfer: [
    "Transfer department",
    "The receiving department becomes responsible at once and an officer there is assigned automatically. Any submitted resolution goes back for review.",
  ],
  request: [
    "Request evidence",
    "Return the case to active work with specific instructions for the department.",
  ],
  propose: [
    "Submit resolution",
    "Record the inspection findings and send completed work for human verification. Take the photo at the site: your location is attached so the evidence can be checked.",
  ],
  approve: [
    "Approve closure",
    "Close this case as the approving official. The decision appears in the citizen history and the citizen is notified.",
  ],
  reject: [
    "Reject closure",
    "Return the proposal for corrective work. The case will remain open.",
  ],
  review: [
    "Review dispute",
    "Record your review and route this reopened case for corrective work.",
  ],
  recommend: [
    "Recommend reopening",
    "Flag this closed case for an authorized review. The recommendation alone does not reopen it.",
  ],
};
export const approvalTask = "Review evidence and approve or return the case";
export function blockers(g: Grievance) {
  const items: string[] = [];
  if (!g.confirmed) items.push("Department ownership is unconfirmed.");
  if (!g.evidence?.trim()) items.push("Resolution evidence is missing.");
  if (!g.resolution) items.push("Resolution location and time are missing.");
  else {
    if (
      g.resolution.location.trim().toLowerCase() !==
      g.location.trim().toLowerCase()
    )
      items.push("Evidence location conflicts with the complaint.");
    if (
      g.reportedAt &&
      Date.parse(g.resolution.submittedAt) < Date.parse(g.reportedAt)
    )
      items.push("Evidence predates the complaint.");
  }
  if (
    g.outstanding.some(
      (task) =>
        task !== approvalTask &&
        task !==
          "An authorized official must review the evidence and approve closure",
    )
  )
    items.push("Outstanding work must be completed.");
  return items;
}
export function allowed(g: Grievance): Decision[] {
  if (g.status === "Closed") return g.reopeningRequested ? [] : ["recommend"];
  const result: Decision[] = [];
  if (g.assignee === null) result.push("claim");
  if (!g.confirmed) result.push("accept");
  else if (g.status === "Reopened") result.push("review");
  else if (g.status === "Awaiting approval") {
    if (!blockers(g).length) result.push("approve");
    result.push("reject", "request");
  } else result.push("propose", "request");
  result.push("transfer");
  return result;
}
export function nextStep(g: Grievance) {
  if (g.status === "Closed")
    return g.reopeningRequested
      ? "Review reopening request"
      : "No outstanding work";
  if (!g.confirmed) return "Confirm ownership";
  if (g.status === "Reopened") return "Review citizen dispute";
  if (g.status === "Awaiting approval")
    return blockers(g).length ? "Resolve evidence gaps" : "Verify resolution";
  return g.outstanding[0] ?? "Check progress";
}
export const queues = {
  all: ["Open cases", (g: Grievance) => g.status !== "Closed"],
  overdue: ["Overdue", (g: Grievance) => g.status !== "Closed" && !!g.overdue],
  pending: [
    "Pending assignments",
    (g: Grievance) => g.status !== "Closed" && g.assignee === null,
  ],
  ownership: [
    "Unconfirmed ownership",
    (g: Grievance) => g.status !== "Closed" && !g.confirmed,
  ],
  evidence: [
    "Evidence review",
    (g: Grievance) => g.status === "Awaiting approval",
  ],
  disputes: ["Disputed cases", (g: Grievance) => g.status === "Reopened"],
  work: [
    "Outstanding tasks",
    (g: Grievance) => g.status !== "Closed" && g.outstanding.length > 0,
  ],
  closed: ["Closed cases", (g: Grievance) => g.status === "Closed"],
} as const;
export type Queue = keyof typeof queues;
