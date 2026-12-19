import { defineConfig } from "@playwright/test";
process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
const baseURL = "http://127.0.0.1:5181";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  use: { baseURL, reducedMotion: "reduce" },
  globalSetup: "./tests/server.ts",
  projects: [
    { name: "desktop" },
    { name: "mobile", use: { viewport: { width: 360, height: 800 } } },
  ],
});
