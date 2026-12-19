import { expect, test } from "@playwright/test";

const demo = "http://127.0.0.1:5182/";
const views = [
  ["", ".cover"],
  ["report", ".report form"],
  ["citizen", "button.row"],
  ["citizen/CR-1036", ".timeline"],
  ["citizen/CR-1012", ".timeline"],
  ["citizen/missing", ".state h1"],
  ["officer", "button.ops-row"],
  ...["pending", "ownership", "evidence", "disputes", "work", "closed"].map(
    (q) => ["officer?queue=" + q, ".ops-toolbar"],
  ),
  ["officer/CR-1036", ".ops-pair"],
  ["officer/CR-1043", ".ops-pair"],
  ["officer/missing", ".state h1"],
  ["agents", ".cc-flow"],
  ["agents?view=map", ".cc-pin"],
  ["agents?view=analytics", ".cc-chart"],
  ["agents?view=audit", ".cc-audit"],
  ["missing", ".state h1"],
];

test("routes fit the viewport and controls stay within reach", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const widths =
    info.project.name === "mobile" ? [320, 375, 390] : [768, 1024, 1440, 1920];
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [route, selector] of views) {
    await page.goto(demo + route);
    await page.locator(selector).first().waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 768 ? 800 : 1000 });
      const problems = await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const issues: string[] = [];
        if (document.documentElement.scrollWidth > innerWidth)
          issues.push("page width " + document.documentElement.scrollWidth);
        for (const el of document.querySelectorAll<HTMLElement>(
          "a,button,select,input,textarea,h1,h2",
        )) {
          if (el.closest(".leaflet-container,.sr-only") || !el.offsetWidth)
            continue;
          const box = el.getBoundingClientRect();
          // Workflow buttons draw connectors outside their own borders.
          const range = document.createRange();
          range.selectNodeContents(el);
          const content = range.getBoundingClientRect();
          if (
            box.left < -1 ||
            box.right > innerWidth + 1 ||
            (el.matches("button,h1,h2") &&
              (content.right > box.right + 2 || content.left < box.left - 2))
          ) {
            issues.push(
              el.tagName +
                " " +
                el.className +
                " " +
                (el.innerText || el.ariaLabel || "").slice(0, 32),
            );
          }
        }
        return issues;
      });
      expect.soft(problems, route + " @ " + width).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

for (const workspace of ["citizen", "officer"]) {
  test(
    workspace + " evidence can be enlarged, zoomed and dismissed by keyboard",
    async ({ page }) => {
      await page.goto(demo + workspace + "/CR-1036");
      const trigger = page.getByRole("button", { name: /Enlarge/ }).first();
      await trigger.focus();
      await page.keyboard.press("Enter");
      const viewer = page.getByRole("dialog");
      await expect(viewer).toContainText("Generated demo");
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expect
        .poll(() =>
          viewer
            .locator(".viewer-frame")
            .evaluate((e) => e.scrollWidth > e.clientWidth),
        )
        .toBe(true);
      await viewer.getByRole("button", { name: "Zoom out" }).click();
      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(trigger).toBeFocused();
    },
  );
}
