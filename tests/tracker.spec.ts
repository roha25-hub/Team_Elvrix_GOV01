import { test, expect } from "@playwright/test";
import { mockService } from "../src/services/mock";
import { signIn } from "./session";
test.beforeEach(async ({ page }) => {
  await signIn(page, "citizen");
  await page.route("**/api/v1/grievances?*", async (route) =>
    route.fulfill({ json: await mockService.list("citizen") }),
  );
});
test("search, recover, filter and review evidence", async ({ page }) => {
  await page.goto("/citizen");
  await expect(page.getByText("CR-1048", { exact: false })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("searchbox").fill("unknown");
  await page.getByText("Clear filters").click();
  await page
    .getByLabel("Department", { exact: true })
    .selectOption({ label: "Water Supply" });
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Department", { exact: true }).selectOption("");
  await page.getByRole("button", { name: /^Closed/ }).click();
  const row = page.getByRole("button", { name: /Missed garbage/ });
  await row.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Ward officer");
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});
test("workspace navigation and route recovery", async ({ page }) => {
  await page.unroute("**/api/v1/auth/me");
  await signIn(page, "admin");
  await page.goto("/officer");
  await expect(page.getByRole("listitem")).toHaveCount(4);
  const departments = page.getByRole("combobox", { name: "Department" });
  await expect(departments).toContainText("Water Supply");
  await expect(departments).not.toContainText("Solid Waste Management");
  await page.getByRole("button", { name: /Unconfirmed/ }).click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  const toggle = page.getByRole("button", { name: "Navigation" });
  if (await toggle.isVisible()) await toggle.click();
  await expect(
    page.getByRole("navigation", { name: "Officer navigation" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Agent Command Center" }).click();
  await expect(page.getByRole("status")).toContainText("No agent feed");
  await page.getByText("Review outstanding work").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Outstanding work",
  );
  // Citizen pages are for citizen accounts: staff are sent to their own dashboard.
  await page.goto("/citizen");
  await expect(page).toHaveURL(/\/admin$/);
  await page.unroute("**/api/v1/auth/me");
  await signIn(page, "citizen");
  await page.goto("/missing");
  await page.getByText("Return to Citizen Portal").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "My grievances",
  );
});

test("loading, failure, retry and empty response", async ({ page }) => {
  let recovered = false;
  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/grievances?*", async (route) => {
    await paused;
    if (recovered) return route.fulfill({ json: [] });

    return route.fulfill({ status: 503 });
  });
  await page.goto("/citizen");
  await expect(page.getByRole("status")).toBeVisible();
  release();
  await expect(page.getByRole("alert")).toBeVisible();
  recovered = true;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No grievances yet.")).toBeVisible();
});
