import { test, expect } from "vitest";
import { decideCase } from "@/services/officerDemo";
import { mockService } from "@/services/mock";
import { allowed, blockers } from "@/features/officer/model";
import type { OfficerAction } from "@/types/grievance";
const records = await mockService.list("officer");
const g = records.find((item) => item.id === "CR-1036")!;
const approve: OfficerAction = {
  type: "approve",
  id: g.id,
  revision: g.history!.length,
  note: "",
  verified: true,
};
test("approval requires a current confirmed proposal and explicit attestation", () => {
  expect(allowed(g)).toContain("approve");
  for (const change of [
    { verified: false },
    { revision: -1 },
    { id: "unknown" },
  ])
    expect(() => decideCase(g, { ...approve, ...change })).toThrow();
  for (const patch of [
    { confirmed: false },
    { evidence: null },
    { resolution: undefined },
    { outstanding: ["Repair still pending"] },
    { resolution: { ...g.resolution!, location: "Elsewhere" } },
    { resolution: { ...g.resolution!, submittedAt: "2020-01-01T00:00:00Z" } },
  ]) {
    const item = { ...g, ...patch };
    expect(blockers(item).length).toBeGreaterThan(0);
    expect(() => decideCase(item, approve)).toThrow();
  }
});
test("closed records allow one recommendation and no direct state change", () => {
  const closed = decideCase(g, approve);
  expect(allowed(closed)).toEqual(["recommend"]);
  const flagged = decideCase(closed, {
    ...approve,
    type: "recommend",
    note: "New information",
    revision: closed.history!.length,
  });
  expect(flagged.status).toBe("Closed");
  expect(allowed(flagged)).toEqual([]);
});
test("transfer requires a valid different department and a reason", () => {
  for (const department of ["unknown", g.department])
    expect(() =>
      decideCase(g, {
        ...approve,
        type: "transfer",
        department,
        note: "route",
      }),
    ).toThrow();
  expect(() =>
    decideCase(g, {
      ...approve,
      type: "transfer",
      department: "Water Supply",
      note: " ",
    }),
  ).toThrow();
});
