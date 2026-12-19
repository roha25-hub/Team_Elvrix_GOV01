import { test, expect, vi, afterEach } from "vitest";
import { mockService } from "@/services/mock";
import { httpService } from "@/services/http";
import { grievance } from "@/types/grievance";
afterEach(() => {
  vi.unstubAllGlobals();
});
test("closure requires confirmed ownership, evidence, completed work and approval", async () => {
  const closed = (await mockService.list("citizen")).find(
    (g) => g.status === "Closed",
  );
  expect(grievance.safeParse(closed).success).toBe(true);
  for (const patch of [
    { confirmed: false },
    { approvedBy: null },
    { evidence: " " },
    { outstanding: ["inspect"] },
  ])
    expect(grievance.safeParse({ ...closed, ...patch }).success).toBe(false);
});
test("requests a scoped list and accepts an empty response", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json([]));
  vi.stubGlobal("fetch", fetch);
  expect(await httpService("/api/").list("officer")).toEqual([]);
  expect(fetch).toHaveBeenCalledWith(
    "/api/grievances?workspace=officer",
    expect.anything(),
  );
});
test("rejects errors and malformed payloads", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([{}])),
  );
  const api = httpService("/api");
  await expect(api.list("citizen")).rejects.toThrow("503");
  await expect(api.list("citizen")).rejects.toThrow();
});
