// Runs the browser workflows (tests/browser.mjs, tests/browser-real-content.mjs).
// With STUDIO_PLAYWRIGHT_MODULE set, uses that Playwright as is (offline).
// Otherwise installs the Playwright pinned in package-lock.json into a temporary
// directory, like build.mjs, and installs its Chromium (network required).
import path from "node:path";
import { fileURLToPath } from "node:url";

import { installPlaywright } from "./playwright.mjs";
import { runBrowserTest } from "./run-browser-test.mjs";

const { join } = path;
const root = fileURLToPath(new URL("../", import.meta.url));
const playwright = process.env.STUDIO_PLAYWRIGHT_MODULE || (await installPlaywright(["chromium"]));
for (const test of ["tests/browser.mjs", "tests/browser-real-content.mjs"]) {
  try {
    runBrowserTest(join(root, test), {
      env: { ...process.env, STUDIO_PLAYWRIGHT_MODULE: playwright },
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
