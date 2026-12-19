import { grievance, type GrievanceService } from "@/types/grievance";
import { decideCase } from "./officerDemo";
import { localReports, applyAction, saveDemoCase } from "./localReports";
import type { CitizenAction, Grievance } from "@/types/grievance";
const records = grievance.array().parse([
  {
    id: "CR-1048",
    priority: "Medium",
    assignee: "Roads duty officer",
    agent: {
      state: "Pending",
      summary: "Waiting for repair evidence before verification.",
    },
    title: "Pothole on Baner Road",
    category: "road",
    location: "Baner, Pune",
    department: "Roads & Transport",
    confirmed: true,
    status: "In progress",
    updated: "2026-12-18",
    outstanding: [
      "Complete road resurfacing",
      "Verify a dated photo of the repair",
      "Obtain final approval",
    ],
    evidence: null,
    approvedBy: null,
  },
  {
    id: "CR-1043",
    priority: "High",
    assignee: null,
    agent: {
      state: "Uncertain",
      summary: "Pipe ownership could not be confirmed from the report.",
      recommendation:
        "Check the water network boundary before accepting ownership.",
    },
    title: "Leaking water pipeline",
    category: "water",
    location: "Kothrud, Pune",
    department: "Water Supply",
    confirmed: false,
    status: "Under review",
    updated: "2026-12-17",
    outstanding: ["Confirm departmental ownership", "Inspect the pipeline"],
    evidence: null,
    approvedBy: null,
  },
  {
    id: "CR-1036",
    priority: "High",
    assignee: null,
    description: "Six lamps along the park boundary are out after dusk.",
    reportedAt: "2026-12-14T19:10:00+05:30",
    resolution: {
      location: "Shivajinagar, Pune",
      submittedAt: "2026-12-16T19:45:00+05:30",
    },
    agent: {
      state: "Completed",
      summary: "Compared the inspection report with the reported location.",
      recommendation:
        "Review the night inspection and confirm the six lamps are working.",
    },
    title: "Streetlights out near Central Park",
    category: "light",
    location: "Shivajinagar, Pune",
    department: "Electrical Services",
    confirmed: true,
    status: "Awaiting approval",
    updated: "2026-12-16",
    outstanding: [
      "An authorized official must review the evidence and approve closure",
    ],
    evidence: "Night inspection confirmed all six lights are working.",
    approvedBy: null,
  },
  {
    id: "CR-1029",
    reportedAt: "2026-12-13T09:00:00+05:30",
    resolution: {
      location: "Aundh, Pune",
      submittedAt: "2026-12-14T10:15:00+05:30",
    },
    priority: "Low",
    assignee: "Ward officer, Aundh",
    title: "Missed garbage collection",
    category: "waste",
    location: "Aundh, Pune",
    department: "Solid Waste Management",
    confirmed: true,
    status: "Closed",
    updated: "2026-12-14",
    outstanding: [],
    evidence: "Collection photos verified by the ward supervisor.",
    approvedBy: "Ward officer, Aundh",
  },
  {
    id: "CR-1012",
    priority: "Medium",
    assignee: "Parks duty officer",
    dispute: { reason: "One panel is still loose next to the main gate." },
    agent: {
      state: "Failed",
      summary:
        "The previous inspection could not be verified. No matching repair photo was supplied.",
      recommendation: "Request a new inspection of the loose panel.",
    },
    title: "Damaged park fencing",
    category: "park",
    location: "Wakad, Pune",
    department: "Parks & Gardens",
    confirmed: true,
    status: "Reopened",
    updated: "2026-12-12",
    outstanding: [
      "Investigate the citizen dispute about a loose panel",
      "Verify repairs again",
    ],
    evidence: "Original repair disputed by the citizen.",
    approvedBy: null,
  },
]);
function cases() {
  const saved = localReports();
  return [
    ...saved,
    ...records
      .filter((g) => !saved.some((item) => item.id === g.id))
      .map((g) => ({ ...g, history: sampleHistory(g) })),
  ];
}
function sampleHistory(g: Grievance): Grievance["history"] {
  const events: NonNullable<Grievance["history"]> = [
    {
      date: g.reportedAt?.slice(0, 10) ?? g.updated,
      actor: "Citizen",
      message: "Issue reported.",
    },
    {
      date: g.updated,
      actor: "Agent",
      message: "Suggested " + g.department + " for review.",
    },
  ];
  if (g.confirmed)
    events.push({
      date: g.updated,
      actor: "Department",
      message: "Ownership confirmed.",
    });
  if (g.evidence)
    events.push({
      date: g.updated,
      actor: "Agent",
      message: "Evidence flagged for officer review.",
    });
  if (g.approvedBy)
    events.push({
      date: g.updated,
      actor: "Official",
      message: "Closure approved by " + g.approvedBy + ".",
    });
  if (g.status === "Reopened")
    events.push({
      date: g.updated,
      actor: "Citizen",
      message: "Repair disputed. Case reopened.",
    });
  return events;
}
export const mockService: Required<GrievanceService> = {
  async list() {
    return cases();
  },
  async decide(action) {
    const g = cases().find((record) => record.id === action.id);
    if (!g) throw new Error("Case unavailable. Refresh the queue.");
    return saveDemoCase(decideCase(g, action));
  },
  async submit(action: CitizenAction) {
    return applyAction(action, cases());
  },
};
