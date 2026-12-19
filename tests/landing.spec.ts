import { test, expect } from "@playwright/test";
test("landing, workflow navigation and tracking", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Every grievance deserves a verified resolution.",
  );
  const toggle = page.getByRole("button", { name: "Navigation" });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole("navigation").getByText("How it works").click();
  await expect(page.locator("#workflow")).toBeInViewport();
  await page.getByRole("link", { name: "Track My Grievance" }).click();
  await expect(page).toHaveURL(/\/citizen$/);
});
test("demo reports can be tracked and opened after reload", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5182/");
  await expect(page.getByText("Demo mode")).toBeVisible();
  await page.getByRole("link", { name: "Report water supply" }).click();
  await expect(page.getByLabel("Category")).toHaveValue("water");
  await page.getByLabel("Issue title").fill("Tap leaking");
  await page.getByLabel("Location").fill("Sample park");
  await page.getByLabel("Description").fill("Water running since Monday");
  await page.getByRole("button", { name: "Create demo report" }).click();
  await expect(page.getByRole("status")).toContainText("Demo report DEMO-");
  const id = new URL(page.url()).searchParams.get("created")!;
  await page.reload();
  await page.getByRole("searchbox").fill(id);
  await page.getByRole("button", { name: /Tap leaking/ }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Water running since Monday",
  );
});
test("HTTP mode provides a local draft without submitting", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Report an Issue", exact: true })
    .click();
  await page.getByLabel("Category").selectOption("road");
  await page.getByLabel("Issue title").fill("Pothole");
  await page.getByLabel("Location").fill("Sample road");
  await page.getByLabel("Description").fill("Near bus stop");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download draft" }).click();
  expect((await download).suggestedFilename()).toBe("civicresolve-draft.txt");
});
