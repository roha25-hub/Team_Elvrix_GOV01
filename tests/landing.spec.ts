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
test("AI Snap drafts a report from one photo and submits it", async ({
  page,
}) => {
  await signIn(page, "citizen");
  const [sample] = await mockService.list("citizen");
  let snapType = "";
  let sent: Record<string, unknown> | undefined;
  await page.route("**/api/v1/reports/snap*", async (route) => {
    snapType = route.request().headers()["content-type"];
    await route.fulfill({
      json: {
        category: "light",
        categoryLabel: "Street lights",
        title: "Street light not working",
        description: "The street light is off at night.",
        photoShows: "a street light pole at night",
        location: "Ramdaspeth, Nagpur, Maharashtra",
        lat: 21.1466,
        lng: 79.0849,
        locationSource: "photo",
        takenAt: "2026-12-20T04:14:34+05:30",
        warnings: [],
        photo: "data:image/jpeg;base64,/9j/4AAQ",
        token: "signed.token",
      },
    });
  });
  await page.route("**/api/v1/reports", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      json: { ...sample, id: "CR-2002", linked: false },
    });
  });
  await page.goto("/report");
  await expect(page.getByRole("button", { name: "AI Snap" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // tiny valid JPEG
  const jpeg = Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDymiiiukk//9k=",
    "base64",
  );
  await page
    .getByLabel("Evidence photo")
    .setInputFiles({ name: "light.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await expect(page.getByText("Location from the photo's GPS")).toBeVisible();
  await expect(page.getByLabel("Issue title")).toHaveValue(
    "Street light not working",
  );
  expect(snapType).toBe("image/jpeg");
  await page.getByRole("button", { name: "Submit report" }).click();
  await expect(page).toHaveURL(/created=CR-2002/);
  expect(sent).toMatchObject({
    category: "light",
    location: "Ramdaspeth, Nagpur, Maharashtra",
    lat: 21.1466,
    lng: 79.0849,
    snapToken: "signed.token",
  });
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
  await page.getByRole("button", { name: "Fill the form" }).click();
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

test("protected pages send signed-out visitors to sign in", async ({
  page,
}) => {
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
  await page.getByLabel("Email").fill("asha@example.com");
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
    email: "asha@example.com",
    consent: true,
  });
});
test("sign-in says where the emailed code went", async ({ page }) => {
  await signedOut(page);
  await page.route("**/api/v1/auth/otp/request", (route) =>
    route.fulfill({
      json: {
        challengeId: "c2",
        phone: "+91 ******3210",
        expiresInSeconds: 300,
        channel: "email",
        sentTo: "as••••@example.com",
      },
    }),
  );
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Mobile number" }).fill("9876543210");
  await page.getByRole("button", { name: "Send verification code" }).click();
  await expect(
    page.getByText(/We emailed a 6-digit code to as••••@example.com/),
  ).toBeVisible();
  await expect(page.locator(".auth-dev")).toHaveCount(0);
});
