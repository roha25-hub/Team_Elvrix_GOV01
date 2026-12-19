import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";

/** Browsers are installed inside node_modules (PLAYWRIGHT_BROWSERS_PATH=0, see playwright.config.ts). */
function localChromium(): string | undefined {
  const root = join("node_modules", "playwright-core", ".local-browsers");
  if (!existsSync(root)) return undefined;
  for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium"))) {
    for (const exe of [
      join(root, dir, "chrome-headless-shell-win64", "chrome-headless-shell.exe"),
      join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell"),
      join(root, dir, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
      join(root, dir, "chrome-headless-shell-mac-x64", "chrome-headless-shell"),
    ])
      if (existsSync(exe)) return exe;
  }
  return undefined;
}
export default async function setup() {
  const server = await createServer({
    cacheDir: "node_modules/.vite-http-test",
    define: {
      "import.meta.env.VITE_USE_MOCKS": JSON.stringify("false"),
      "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api/v1"),
    },
    server: { host: "127.0.0.1", port: 5181, strictPort: true },
  });
  const demo = await createServer({
    cacheDir: "node_modules/.vite-demo",
    define: { "import.meta.env.VITE_USE_MOCKS": JSON.stringify("true") },
    server: { host: "127.0.0.1", port: 5182, strictPort: true },
  });
  await Promise.all([server.listen(), demo.listen()]);
  // Warm up: the first page load compiles every module on demand (~30 s on a cold
  // cache in a synced folder). Do it once here so no test starts against a cold server.
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ executablePath: localChromium() });
  try {
    const page = await browser.newPage();
    for (const port of [5181, 5182]) {
      for (const path of ["/", "/officer", "/agents"]) {
        await page.goto(`http://127.0.0.1:${port}${path}`, { timeout: 120_000 });
      }
    }
  } finally {
    await browser.close();
  }
  return async () => {
    await Promise.all([server.close(), demo.close()]);
  };
}
