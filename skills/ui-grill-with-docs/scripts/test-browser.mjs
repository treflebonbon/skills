// Drives a generated question sheet in a real browser: cards, keys, answers, jump, copy, reload, narrow, dark.
// With UI_GRILL_PLAYWRIGHT_MODULE set, uses that Playwright as is (offline).
// Otherwise installs the Playwright pinned in package-lock.json into a temporary directory
// outside the skill tree and installs its Chromium (network required).
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { join } = path;
const root = fileURLToPath(new URL("../", import.meta.url));
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: "inherit", ...options });

let playwright = process.env.UI_GRILL_PLAYWRIGHT_MODULE;
if (!playwright) {
  const dir = await mkdtemp(join(tmpdir(), "ui-grill-browser-"));
  await Promise.all(["package.json", "package-lock.json"].map((file) => cp(join(root, file), join(dir, file))));
  run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir });
  run(join(dir, "node_modules/.bin/playwright"), ["install", ...(process.env.CI ? ["--with-deps"] : []), "chromium"], { cwd: dir });
  playwright = join(dir, "node_modules/playwright/index.mjs");
}
const { chromium } = await import(pathToFileURL(playwright).href);

const work = await mkdtemp(join(tmpdir(), "ui-grill-sheet-"));
const sheet = join(work, "sheet.html");
run(join(root, "../../lib/bun/run"), ["run", join(root, "scripts/sheet.ts"), "generate", join(root, "examples/round.json"), sheet]);
const url = pathToFileURL(sheet).href;

const browser = await chromium.launch({ executablePath: process.env.UI_GRILL_CHROMIUM || undefined });
const visible = (page) => page.$$eval("fieldset[data-card]", (sets) => sets.filter((s) => !s.hidden).map((s) => s.dataset.card));
let failures = 0;
async function check(name, body) {
  try {
    await body();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`not ok - ${name}\n${error.stack}`);
  }
}

const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
const page = await context.newPage();
await page.goto(url);

await check("shows one card at a time, with its figure and mockup", async () => {
  assert.deepEqual(await visible(page), ["layout"]);
  assert.equal(await page.locator("#prev").isDisabled(), true);
  const img = page.locator("fieldset[data-card=layout] .figure img");
  assert.ok(await img.evaluate((node) => node.complete && node.naturalWidth > 0), "figure image decoded");
  assert.match(await page.locator("fieldset[data-card=layout] figcaption").first().innerText(), /利用者が一覧から詳細へ/);
  assert.equal(await page.locator("fieldset[data-card=layout] .comparison").count(), 1);
  assert.match(await page.locator("fieldset[data-card=layout]").innerText(), /選ぶと: 名前を読み比べやすい/);
});

await check("moves between cards with buttons, the list, and arrow keys", async () => {
  await page.click("#next");
  assert.deepEqual(await visible(page), ["fields"]);
  await page.click("[data-nav=concerns]");
  assert.deepEqual(await visible(page), ["concerns"]);
  assert.equal(await page.locator("#next").isDisabled(), true);
  await page.click("#prev");
  await page.keyboard.press("ArrowLeft");
  assert.deepEqual(await visible(page), ["layout"]);
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await visible(page), ["fields"]);
});

await check("arrow keys stay native in text fields, radios, and during IME composition", async () => {
  await page.click("[data-nav=concerns]");
  await page.focus("#note-2");
  await page.keyboard.press("ArrowLeft");
  assert.deepEqual(await visible(page), ["concerns"]);
  await page.click("[data-nav=layout]");
  await page.focus("fieldset[data-card=layout] input[type=radio]");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await visible(page), ["layout"]);
  await page.evaluate(() => {
    document.activeElement.blur();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", isComposing: true, bubbles: true }));
  });
  assert.deepEqual(await visible(page), ["layout"]);
});

await check("keeps answers across cards, jumps from the card on screen, and focuses the target", async () => {
  await page.click("[data-nav=layout]");
  await page.check("fieldset[data-card=layout] input[value=list]");
  await page.click("[data-nav=concerns]");
  await page.fill("#note-2", "在庫の遅れが心配");
  await page.click("[data-nav=layout]");
  assert.equal(await page.isChecked("fieldset[data-card=layout] input[value=list]"), true);
  await page.click("#jump");
  assert.deepEqual(await visible(page), ["fields"], "next unanswered after the displayed card");
  assert.equal(await page.evaluate(() => document.activeElement.closest("fieldset").dataset.card), "fields");
  assert.match(await page.locator("#progress").innerText(), /3問中2問/);
});

await check("copies every card's answers as Markdown", async () => {
  await page.click("#copy");
  await page.waitForFunction(() => document.getElementById("copy-status").textContent.includes("コピーしました"));
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, await page.inputValue("#markdown"));
  assert.match(copied, /## Q1\. 一覧のレイアウト/);
  assert.match(copied, /- リスト表示/);
  assert.match(copied, /## Q2\. 一覧に載せる情報[\s\S]*回答: 未回答/);
  assert.match(copied, /在庫の遅れが心配/);
  assert.doesNotMatch(copied, /選ぶと|consequence|<svg|data:image/);
});

await check("restores answers after a reload", async () => {
  await page.reload();
  assert.equal(await page.isChecked("fieldset[data-card=layout] input[value=list]"), true);
  assert.equal(await page.inputValue("#note-2"), "在庫の遅れが心配");
  assert.match(await page.locator("#save-status").innerText(), /復元/);
});

await check("figures stay legible in dark mode", async () => {
  await page.emulateMedia({ colorScheme: "dark" });
  const background = await page.locator("fieldset[data-card=layout] .figure img").evaluate((n) => getComputedStyle(n).backgroundColor);
  assert.equal(background, "rgb(255, 255, 255)");
  await page.emulateMedia({ colorScheme: "light" });
});

await check("collapses the card list and avoids horizontal scroll on a narrow screen", async () => {
  const narrow = await browser.newPage({ viewport: { width: 400, height: 800 } });
  await narrow.goto(url);
  assert.equal(await narrow.locator("#card-list").evaluate((n) => n.open), false);
  assert.equal(await narrow.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await narrow.locator("#card-list > summary").click();
  await narrow.click("[data-nav=fields]");
  assert.deepEqual(await visible(narrow), ["fields"]);
  await narrow.close();
});

await check("tells the human how to copy by hand when the clipboard is refused", async () => {
  const denied = await (await browser.newContext()).newPage();
  await denied.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
  });
  await denied.goto(url);
  await denied.click("#copy");
  await denied.waitForFunction(() => document.getElementById("copy-status").textContent.includes("自動コピーできません"));
  assert.equal(await denied.evaluate(() => document.activeElement.id), "markdown");
});

await check("shows an error instead of a form when the data is incomplete", async () => {
  const brokenPath = join(work, "broken.html");
  writeFileSync(brokenPath, readFileSync(sheet, "utf8").replace(/"context":\[[^\]]*\]/, '"context":[]'));
  const broken = await browser.newPage();
  await broken.goto(pathToFileURL(brokenPath).href);
  assert.equal(await broken.locator("#load-error").isVisible(), true);
  assert.equal(await broken.locator("fieldset").count(), 0);
  await broken.close();
});

await browser.close();
if (failures) {
  console.error(`${failures} browser check(s) failed`);
  process.exit(1);
}
