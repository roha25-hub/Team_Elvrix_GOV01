import { test, expect } from "vitest";
import { mockService } from "@/services/mock";
import { demoOperations } from "@/services/demoOperations";
import { coordinates, totals } from "@/features/agents/model";
import { blockers } from "@/features/officer/model";
import { decideCase } from "@/services/officerDemo";
import { grievance } from "@/types/grievance";
const records = await mockService.list("officer");
test("analytics are derived from case tasks and status", () => {
  expect(totals(records)).toEqual({
    approvals: 1,
    unconfirmed: 1,
    tasks: 8,
    closed: 1,
  });
  expect(totals([])).toEqual({
    approvals: 0,
    unconfirmed: 0,
    tasks: 0,
    closed: 0,
  });
});
test("missing coordinates stay unknown and invalid coordinates are rejected", () => {
  expect(coordinates(records[0])).toBeUndefined();
  expect(coordinates({ ...records[0], location: "-12.45, 120.01" })).toEqual([
    -12.45, 120.01,
  ]);
  expect(coordinates({ ...records[0], location: "92, 180" })).toBeUndefined();
});
test("closure evidence, approval and execution state agree", () => {
  const closed = records.find((g) => g.status === "Closed")!;
  expect(blockers(closed)).toEqual([]);
  expect(demoOperations(closed).execution?.activeStep).toBeNull();
  const proposal = records.find((g) => g.status === "Awaiting approval")!;
  const approval = decideCase(proposal, {
    id: proposal.id,
    type: "approve",
    verified: true,
    revision: proposal.history!.length,
    note: "",
  });
  expect(approval.resolution).toEqual(proposal.resolution);
  expect(approval.evidence).toBe(proposal.evidence);
  expect(demoOperations(approval).execution?.events.at(-1)?.step).toBe(
    "approval",
  );
  expect(grievance.safeParse(demoOperations(approval)).success).toBe(true);
});
