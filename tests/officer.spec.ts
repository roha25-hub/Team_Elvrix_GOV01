import { test, expect, type Page } from "@playwright/test";
import { mockService } from "../src/services/mock";
import { signIn } from "./session";
const demo = "http://127.0.0.1:5182/officer";
async function confirm(
  page: Page,
  name: string,
  note?: string,
  department?: string,
) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (department)
    await dialog.getByLabel("Receiving department").selectOption(department);
  if (note) await dialog.getByRole("textbox").fill(note);
  if (await dialog.getByRole("checkbox").count())
    await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: /^Confirm / }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Demo saved");
}
test("counts, search, filters, assignment, transfer and acceptance persist", async ({
  page,
}) => {
  await page.goto(demo);
  await expect(
    page.getByRole("button", { name: /Pending assignments/ }),
  ).toContainText("2");
  await page.getByRole("searchbox").fill("pipe");
  await page.getByLabel("Priority").selectOption("High");
  await page.getByLabel("Status", { exact: true }).selectOption("Under review");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: /Leaking water/ }).click();
  await expect(page.getByText("Uncertain")).toBeVisible();
  await confirm(page, "Assign to me");
  await confirm(
    page,
    "Transfer department",
    "Street damage near the pipeline",
    "Roads & Transport",
  );
  await expect(page.getByText("Assignment · Unassigned")).toBeVisible();
  await confirm(page, "Accept ownership");
  await page.reload();
  await expect(
    page.getByText("Ownership confirmed", { exact: true }),
  ).toBeVisible();
  await page.getByText("Back to queue", { exact: false }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("pipe");
  await page.getByText("Clear filters").click();
  await expect(
    page.getByRole("button", { name: /Unconfirmed ownership/ }),
  ).toContainText("0");
  await expect(
    page.getByRole("button", { name: /Leaking water/ }),
  ).toContainText("Roads & Transport");
});
test("evidence review, cancellation, rejection, resubmission and closure sync to citizen", async ({
  page,
}) => {
  await page.goto(demo + "/CR-1036");
  await expect(page.getByAltText("Illustrative lit pathway")).toBeVisible();
  await page.getByRole("button", { name: "Approve closure" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("button", { name: "Approve closure" }),
  ).toBeFocused();
  await confirm(page, "Reject closure", "Verify after dark");
  await expect(
    page.getByRole("button", { name: "Approve closure" }),
  ).toHaveCount(0);
  await confirm(page, "Request evidence", "Need inspection details");
  await confirm(page, "Submit resolution", "All six lamps tested after dark.");
  await confirm(page, "Approve closure");
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await confirm(page, "Recommend reopening", "New fault reported");
  await expect(
    page.getByRole("button", { name: "Recommend reopening" }),
  ).toHaveCount(0);
  await page.goto("http://127.0.0.1:5182/citizen/CR-1036");
  await expect(page.getByText("Verified and approved")).toBeVisible();
  await expect(
    page.getByText("All six lamps tested after dark.", { exact: true }),
  ).toBeVisible();
});
test("dispute review requires corrective work", async ({ page }) => {
  await page.goto(demo + "?queue=disputes");
  await page.getByRole("button", { name: /Damaged park/ }).click();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  await confirm(page, "Review dispute", "Inspect the loose panel");
  await expect(page.getByText("In progress", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve closure" }),
  ).toHaveCount(0);
});
test("HTTP mode respects denied reads and offers only role-appropriate decisions", async ({
  page,
}) => {
  await signIn(page, "officer");
  let allowed = false;
  await page.route("**/api/v1/grievances?*", async (route) => {
    expect(route.request().method()).toBe("GET");
    if (!allowed) return route.fulfill({ status: 403 });
    return route.fulfill({ json: await mockService.list("officer") });
  });
  await page.goto("/officer/CR-1036");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  allowed = true;
  await page.getByRole("button", { name: "Retry" }).click();
  // Officers can return a case for more evidence, but only approvers can close it.
  await expect(
    page.getByRole("button", { name: "Request evidence" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve closure" }),
  ).toHaveCount(0);
});
