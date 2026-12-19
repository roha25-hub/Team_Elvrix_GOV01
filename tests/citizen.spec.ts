import { test, expect } from "@playwright/test";
test.use({
  baseURL: "http://127.0.0.1:5182",
  permissions: ["geolocation"],
  geolocation: { latitude: 18.52, longitude: 73.85 },
});
test("report, locate, attach, track, review and reopen with new evidence", async ({
  page,
}) => {
  await page.goto("/report");
  const photo = page.locator("input[type=file]");
  await page.getByLabel("Category").selectOption("road");
  await page.getByLabel("Issue title").fill("Footpath damage");
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByLabel("Location", { exact: true })).toHaveValue(
    "18.52000, 73.85000",
  );
  await page.getByLabel("Description").fill("Steps broken next to the park.");
  await photo.setInputFiles({
    name: "bad.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("no image"),
  });
  await expect(page.getByRole("alert")).toContainText("could not be read");
  await page.getByText("Remove photo").click();
  await photo.setInputFiles("src/assets/metro.webp");
  await expect(page.getByAltText("Selected evidence preview")).toBeVisible();
  await page.getByRole("button", { name: "Create demo report" }).click();
  await expect(page.getByRole("status")).toContainText("Demo report DEMO-");
  const id = new URL(page.url()).searchParams.get("created")!;
  await page.getByRole("combobox", { name: "Category" }).selectOption("road");
  await page
    .getByRole("combobox", { name: "Status" })
    .selectOption("Under review");
  await page.getByRole("searchbox").fill(id);
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: /Footpath damage/ }).click();
  await page.getByText("View full details").click();
  await expect(page.getByAltText("Original report evidence")).toBeVisible();
  await expect(page.getByText("Simulated Agent")).toBeVisible();
  await page.getByRole("button", { name: "Simulate resolution" }).click();
  await expect(
    page.getByText("Ownership confirmed", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Dispute reason").fill("   ");
  await page.getByRole("button", { name: "Submit demo dispute" }).click();
  await expect(page.getByLabel("Dispute reason")).toBeFocused();
  await page.getByLabel("Dispute reason").fill("Steps are still broken.");
  await photo.setInputFiles({
    name: "dispute.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  await expect(page.getByAltText("Selected evidence preview")).toBeVisible();
  await page.getByRole("button", { name: "Submit demo dispute" }).click();
  await expect(page.getByRole("status")).toContainText("Demo dispute saved");
  await page.reload();
  await expect(page.getByText("Reopened", { exact: true })).toBeVisible();
  await expect(page.getByText("Steps are still broken.")).toBeVisible();
  await expect(page.getByAltText("Dispute evidence")).toBeVisible();
  await expect(page.getByText(/Resolution disputed/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Submit demo dispute" }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto("/officer");
  await expect(
    page.getByRole("button", { name: /Footpath damage/ }),
  ).toContainText("Reopened");
});
test("closed sample reopens once without losing prior approval history", async ({
  page,
}) => {
  await page.goto("/citizen");
  await page.getByRole("button", { name: /Missed garbage/ }).click();
  await page.getByRole("link", { name: "Dispute resolution" }).click();
  await page.getByLabel("Dispute reason").fill("Waste remains at the curb");
  await page.getByRole("button", { name: "Submit demo dispute" }).click();
  await expect(page.getByText("Reopened", { exact: true })).toBeVisible();
  await expect(page.getByText(/Closure approved by/)).toBeVisible();
  await page.goto("/citizen");
  await page.getByRole("searchbox").fill("CR-1029");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toContainText("Reopened");
});
test("location denial and a failed save preserve input for retry", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() },
    });
    const save = Storage.prototype.setItem;
    let first = true;
    Storage.prototype.setItem = function (key, value) {
      if (first && key.startsWith("civicresolve.demo.")) {
        first = false;
        throw new DOMException("Full", "QuotaExceededError");
      }
      save.call(this, key, value);
    };
  });
  await page.goto("/report");
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByRole("alert")).toContainText("Location unavailable");
  await page.getByLabel("Category").selectOption("park");
  await page.getByLabel("Location", { exact: true }).fill("Example location");
  await page.getByLabel("Issue title").fill("Loose fence");
  await page.getByLabel("Description").fill("One broken panel");
  const submit = page.getByRole("button", { name: "Create demo report" });
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("Could not save");
  await expect(page.getByLabel("Description")).toHaveValue("One broken panel");
  await submit.click();
  await page.getByRole("link", { name: "View case" }).click();
  await expect(
    page.getByRole("heading", { name: "Loose fence" }),
  ).toBeVisible();
});
