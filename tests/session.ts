import type { Page } from "@playwright/test";

type Role = "citizen" | "officer" | "approver" | "admin";

/** HTTP-mode tests: pretend a user of `role` is signed in (the backend enforces real permissions). */
export async function signIn(page: Page, role: Role) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          name: "Test " + role,
          phone: "+91 ******0001",
          aadhaar: role === "citizen" ? "XXXX-XXXX-1234" : null,
          role,
          department: role === "officer" ? "Water Supply" : null,
        },
      },
    }),
  );
}

export async function signedOut(page: Page) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: null } }),
  );
}
