import type { Grievance, OfficerAction } from "@/types/grievance";
import { allowed, departments, approvalTask } from "@/features/officer/model";

export function decideCase(g: Grievance, a: OfficerAction): Grievance {
  if (
    g.id !== a.id ||
    a.revision !== (g.history?.length ?? 0) ||
    !allowed(g).includes(a.type)
  )
    throw new Error(
      "The case changed or this action is unavailable. Refresh and review the case.",
    );
  const note = a.note.trim();
  if (!note && !["accept", "claim", "approve"].includes(a.type))
    throw new Error("Enter a reason or findings.");
  const now = new Date();
  const date = now.toLocaleDateString("sv-SE");
  const next: Grievance = { ...g, updated: date };
  let message: string;
  switch (a.type) {
    case "claim":
      next.assignee = "Demo duty officer";
      message = "Assigned to the demo duty officer.";
      break;
    case "accept":
      next.confirmed = true;
      next.agent = undefined;
      if (g.status === "Under review") next.status = "In progress";
      next.outstanding = g.outstanding.filter(
        (item) => item !== "Confirm departmental ownership",
      );
      message = g.department + " accepted ownership.";
      break;
    case "transfer":
      if (
        !a.department ||
        a.department === g.department ||
        !departments.includes(a.department)
      )
        throw new Error("Choose another department.");
      next.department = a.department;
      next.assignee = null;
      next.confirmed = false;
      next.agent = undefined;
      next.status = g.status === "Reopened" ? "Reopened" : "Under review";
      next.outstanding = [
        "Confirm departmental ownership",
        ...g.outstanding.filter(
          (t) =>
            t !== "Confirm departmental ownership" &&
            g.status !== "Awaiting approval",
        ),
        ...(g.status === "Awaiting approval"
          ? ["Reinspect the previous resolution"]
          : []),
      ];
      message =
        "Transferred from " + g.department + " to " + a.department + ".";
      break;
    case "request":
    case "reject":
    case "review":
      next.status = "In progress";
      next.outstanding = [
        (a.type === "request" ? "Provide evidence: " : "Corrective work: ") +
          note,
        ...(g.status === "In progress" ? g.outstanding : []),
      ];
      next.agent = undefined;
      message =
        a.type === "request"
          ? "Additional evidence requested."
          : a.type === "review"
            ? "Dispute reviewed. Corrective work required."
            : "Closure rejected.";
      break;
    case "propose":
      if (!a.verified)
        throw new Error("Confirm all corrective work is complete.");
      next.status = "Awaiting approval";
      next.evidence = note;
      next.resolution = {
        location: g.location,
        submittedAt: now.toISOString(),
        photo: a.photo,
      };
      next.agent = undefined;
      next.outstanding = [approvalTask];
      message = "Submitted resolution for human review.";
      break;
    case "approve":
      if (!a.verified)
        throw new Error(
          "Confirm you reviewed the evidence and outstanding work.",
        );
      next.status = "Closed";
      next.approvedBy = "Demo approving officer";
      next.agent = undefined;
      next.outstanding = [];
      message = "Closure approved by the demo approving officer.";
      break;
    case "recommend":
      next.reopeningRequested = true;
      message = "Reopening recommended for official review.";
      break;
  }
  next.history = [
    ...(g.history ?? []),
    {
      date,
      actor: ["propose", "accept"].includes(a.type) ? "Department" : "Official",
      message: message + (note ? " " + note : ""),
    },
  ];
  return next;
}
