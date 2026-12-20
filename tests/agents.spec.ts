import { test, expect } from "@playwright/test";
import { mockService } from "../src/services/mock";
import { signIn } from "./session";
const demo = "http://127.0.0.1:5182/agents";
test("inspect all eight stages, uncertainty, retry and approval", async ({
  page,
}) => {
  await page.goto(demo);
  await expect(page.getByText(/Simulated execution/)).toBeVisible();
  const stages = page.locator(".cc-path button");
  await expect(stages).toHaveCount(8); // 7 workflow stages + Watchdog check
  for (const button of await stages.all()) {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".cc-inspector h2")).toHaveText(
      await button.innerText(),
    );
  }
  await page.locator(".event-inspect").last().click();
  await expect(page.locator(".cc-inspector")).toBeFocused();
  await expect(page.locator(".cc-inspector h2")).toHaveText(
    await page.locator(".event-inspect").last().innerText(),
  );
  await page.getByRole("searchbox").fill("CR-1043");
  await expect(page.locator(".cc-state")).toHaveText("Uncertain");
  await page.getByRole("searchbox").fill("CR-1012");
  await expect(page.locator(".cc-inspector")).toContainText(
    "No automatic retry",
  );
  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: /CR-1036/ }).click();
  await expect(page.locator(".cc-actions")).toContainText(
    "Closure approval pending",
  );
  await page.getByRole("link", { name: "Open case" }).click();
  await expect(page).toHaveURL(/officer\/CR-1036/);
  await expect(
    page.getByRole("heading", { name: "Evidence verification" }),
  ).toBeVisible();
});
test("map filters and marker navigation work during tile failure", async ({
  page,
}) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await page.goto(demo + "?view=map");
  await expect(
    page.getByRole("heading", { name: "Civic intelligence map" }),
  ).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("status")).toContainText(
    "Map tiles unavailable",
    { timeout: 8500 },
  );
  await page.getByText("Retry tiles").click();
  await expect(page.getByText("Retry tiles")).toBeVisible();
  await page.getByLabel("Category").selectOption("water");
  await page.getByLabel("Status", { exact: true }).selectOption("Closed");
  await expect(page.getByText("No matching cases.")).toBeVisible();
  await page.getByText("Clear filters").click();
  await page.getByLabel("Status", { exact: true }).selectOption("Under review");
  await expect(page.locator(".cc-pin")).toHaveCount(1);
  await page.getByRole("button", { name: /^Locate / }).click();
  await expect(page.getByText("Open case CR-1043")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Open case CR-1043")).toBeHidden();
  await expect(page.getByRole("button", { name: /^Locate / })).toBeFocused();
  await page.locator(".cc-pin").click();
  await page.getByText("Open case CR-1043").click();
  await expect(page).toHaveURL(/officer\/CR-1043/);
});
test("demo audit and workload reflect case changes", async ({ page }) => {
  await page.goto(demo + "?view=audit");
  await expect(page.getByText(/Illustrative audit/)).toBeVisible();
  await page.getByLabel("Event type").selectOption("Transition rejected");
  await expect(page.locator(".cc-audit article")).toHaveCount(1);
  await page.getByRole("link", { name: "CR-1043" }).click();
  await expect(page.locator(".cc-state")).toHaveText("Uncertain");
  await page.getByRole("link", { name: "Open case" }).click();
  await page.getByRole("button", { name: "Accept ownership" }).click();
  await page.getByRole("button", { name: "Confirm accept ownership" }).click();
  await expect(page.getByRole("status")).toContainText("Demo saved");
  await page.goto(demo + "?view=analytics");
  await expect(
    page
      .locator(".cc-numbers div")
      .filter({ hasText: "Unconfirmed ownership" }),
  ).toContainText("0");
  await expect(
    page.locator(".cc-numbers div").filter({ hasText: "Outstanding actions" }),
  ).toContainText("7");
});
test("API mode never creates execution or security events and respects actual records", async ({
  page,
}) => {
  const [g] = await mockService.list("officer");
  await signIn(page, "approver");
  let feed = false;
  await page.route("**/api/v1/grievances?*", (r) =>
    r.fulfill({
      json: [
        {
          ...g,
          agent: undefined,
          history: [],
          ...(feed
            ? {
                execution: {
                  activeStep: "routing",
                  state: "Failed",
                  events: [
                    {
                      step: "routing",
                      state: "Failed",
                      summary: "Directory timeout",
                      retry: "Manual review",
                    },
                  ],
                },
                auditEvents: [
                  {
                    kind: "Execution failed",
                    at: "2026-12-19",
                    summary: "Directory unreachable",
                  },
                ],
              }
            : {}),
        },
      ],
    }),
  );
  await page.goto("/agents");
  await expect(page.locator(".cc-state")).toHaveText("No execution data");
  await expect(page.getByText(/No agent feed/)).toBeVisible();
  await page.getByText("Security & audit").click();
  await expect(page.getByText(/No audit events/)).toBeVisible();
  feed = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("Directory unreachable")).toBeVisible();
  await page.getByRole("link", { name: "Execution", exact: true }).click();
  await expect(page.locator(".cc-inspector")).toContainText(
    "Directory timeout",
  );
  await expect(page.locator(".cc-events li")).toHaveCount(1);
  await expect(page.getByText("Demo mode")).toHaveCount(0);
  await page.getByText("Civic map").click();
  await expect(page.getByText(/No coordinates supplied/)).toBeVisible();
});
test("route changes leave content visible with motion enabled", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(demo);
  await page.getByText("Review outstanding work").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Outstanding work",
  );
  await page
    .getByRole("button", { name: "Navigation" })
    .isVisible()
    .then(async (visible) => {
      if (visible)
        await page.getByRole("button", { name: "Navigation" }).click();
    });
  await page.getByRole("link", { name: "Citizen Portal" }).click();
  await expect(
    page.getByRole("heading", { name: "My grievances" }),
  ).toBeVisible();
  await expect(page.locator("main")).toHaveCSS("opacity", "1");
  await expect(page.locator("main>div").first()).toHaveCSS("opacity", "1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
