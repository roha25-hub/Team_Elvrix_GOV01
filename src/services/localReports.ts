import {
  grievance,
  type CitizenAction,
  type Grievance,
} from "@/types/grievance";
import { categories, canDispute } from "@/utils/categories";
const key = "civicresolve.demo.reports.v1";
export function localReports(): Grievance[] {
  if (typeof window === "undefined") return [];
  try {
    return grievance
      .array()
      .parse(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
  } catch {
    throw new Error(
      "Cannot read demo records. Allow storage in this tab and try again.",
    );
  }
}
export function applyAction(action: CitizenAction, cases: Grievance[]) {
  const date = new Date().toLocaleDateString("sv-SE");
  let next: Grievance;
  if (action.type === "report") {
    const department = categories[action.input.category][1];
    next = {
      ...action.input,
      id: "DEMO-" + crypto.randomUUID().toUpperCase(),
      assignee: null,
      reportedAt: new Date().toISOString(),
      department,
      confirmed: false,
      status: "Under review",
      updated: date,
      outstanding: [
        "Confirm departmental ownership",
        "Inspect the reported issue",
      ],
      evidence: null,
      approvedBy: null,
      history: [
        { actor: "Citizen", date, message: "Report saved in this tab." },
        {
          actor: "Agent",
          date,
          message:
            "Suggested " + department + " based on the selected category.",
        },
      ],
    };
  } else {
    const g = cases.find((item) => item.id === action.id);
    if (!g)
      throw new Error(
        "This case is unavailable. Return to My grievances and try again.",
      );
    const history: NonNullable<Grievance["history"]> = g.history ?? [
      { actor: "Citizen", date: g.updated, message: "Issue reported." },
    ];
    if (action.type === "simulate") {
      if (g.status !== "Under review" || !g.id.startsWith("DEMO-"))
        throw new Error("This case is no longer under review.");
      next = {
        ...g,
        updated: date,
        confirmed: true,
        status: "Awaiting approval",
        resolution: {
          location: g.location,
          submittedAt: new Date().toISOString(),
        },
        outstanding: ["Review evidence and approve or return the case"],
        evidence:
          "Sample inspection report states the issue was addressed at the reported location. Verification is pending.",
        history: [
          ...history,
          {
            actor: "Department",
            date,
            message: "Ownership confirmed and a sample repair report added.",
          },
          {
            actor: "Agent",
            date,
            message: "Requested a review of the sample repair evidence.",
          },
        ],
      };
    } else {
      if (!canDispute(g))
        throw new Error("This resolution is no longer open to dispute.");
      if (!action.input.reason.trim())
        throw new Error("Enter the reason for your dispute.");
      next = {
        ...g,
        updated: date,
        status: "Reopened",
        dispute: action.input,
        reopeningRequested: false,
        agent: undefined,
        approvedBy: null,
        outstanding: [
          "Review the citizen dispute",
          "Inspect the location and verify the repair again",
          "Obtain a new closure decision",
        ],
        history: [
          ...history,
          {
            actor: "Citizen",
            date,
            message: "Resolution disputed. Case reopened for another review.",
          },
        ],
      };
    }
  }
  return saveDemoCase(next);
}
export function saveDemoCase(next: Grievance) {
  const record = grievance.parse(next);
  const saved = localReports().filter((g) => g.id !== record.id);
  try {
    sessionStorage.setItem(key, JSON.stringify([record, ...saved]));
  } catch {
    throw new Error(
      "Could not save in this tab. Remove the photo or free browser storage and try again.",
    );
  }
  return record;
}
