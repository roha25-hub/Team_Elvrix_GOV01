import { test, expect } from "@playwright/test";
import { mockService } from "../src/services/mock";
import { signIn, signedOut } from "./session";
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
test("HTTP mode submits a report to the API", async ({ page }) => {
  await signIn(page, "citizen");
  const [sample] = await mockService.list("citizen");
  let sent: Record<string, unknown> | undefined;
  await page.route("**/api/v1/reports", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      json: { ...sample, id: "CR-2001", title: "Pothole", linked: false },
    });
  });
  await page.route("**/api/v1/grievances?*", (route) =>
    route.fulfill({ json: [{ ...sample, id: "CR-2001", title: "Pothole" }] }),
  );
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Report an Issue", exact: true })
    .click();
  await page.getByLabel("Category").selectOption("road");
  await page.getByLabel("Issue title").fill("Pothole");
  await page.getByLabel("Location").fill("Sample road");
  await page.getByLabel("Description").fill("Near bus stop");
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page).toHaveURL(/created=CR-2001/);
  expect(sent).toMatchObject({
    category: "road",
    title: "Pothole",
    location: "Sample road",
    description: "Near bus stop",
  });
});

test("protected pages send signed-out visitors to sign in", async ({ page }) => {
  await signedOut(page);
  await page.goto("/officer");
  await expect(page).toHaveURL(/\/login\?next=%2Fofficer/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
});

test("registration verifies the phone with an OTP", async ({ page }) => {
  await signedOut(page);
  let otpRequest: Record<string, unknown> | undefined;
  await page.route("**/api/v1/auth/otp/request", async (route) => {
    otpRequest = route.request().postDataJSON();
    await route.fulfill({
      json: {
        challengeId: "c1",
        phone: "+91 ******3210",
        expiresInSeconds: 300,
        devCode: "123456",
      },
    });
  });
  await page.route("**/api/v1/auth/otp/verify", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "u1",
          name: "Asha Patil",
          phone: "+91 ******3210",
          aadhaar: "XXXX-XXXX-0123",
          role: "citizen",
          department: null,
        },
      },
    }),
  );
  await page.route("**/api/v1/grievances?*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Asha Patil");
  await page.getByRole("textbox", { name: "Mobile number" }).fill("9876543210");
  await page.getByLabel("Aadhaar number").fill("234567890123");
  await expect(page.getByLabel("Aadhaar number")).toHaveValue("2345 6789 0123");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send verification code" }).click();
  await expect(page.getByText("Your code is 123456")).toBeVisible();
  await page.getByLabel("6-digit code").fill("123456");
  await page.getByRole("button", { name: "Verify and create account" }).click();
  await expect(page).toHaveURL(/\/citizen$/);
  expect(otpRequest).toMatchObject({
    purpose: "register",
    phone: "9876543210",
    name: "Asha Patil",
    aadhaar: "234567890123",
    consent: true,
  });
});
