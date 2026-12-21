import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { join } = path;
const root = fileURLToPath(new URL("../", import.meta.url));
const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: "inherit", ...options });

export async function installPlaywright(engines, env = process.env, execute = run) {
  // Keep npm's installation outside the skill tree: chezmoi deploys every skill file.
  const dir = await mkdtemp(join(tmpdir(), "domain-studio-browser-"));
  await Promise.all(
    ["package.json", "package-lock.json"].map((file) => cp(join(root, file), join(dir, file))),
  );
  execute("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: dir,
  });
  execute(
    join(dir, "node_modules/.bin/playwright"),
    ["install", ...(env.CI ? ["--with-deps"] : []), ...engines],
    { cwd: dir },
  );
  return join(dir, "node_modules/playwright/index.mjs");
}

// Playwright はモジュールの読み込み時にブラウザの配置先を決める。
export function configureNixPlaywright(engines, env = process.env, store = "/nix/store") {
  if (
    env.PRODUCT_GUIDE_PLAYWRIGHT_MODULE ||
    env.STUDIO_PLAYWRIGHT_MODULE ||
    env.CI ||
    (!env.IN_NIX_SHELL && !process.execPath.startsWith(store + "/")) ||
    !existsSync(store)
  )
    return;
  const explicit = env.PLAYWRIGHT_BROWSERS_PATH;
  if (explicit && !explicit.startsWith(store + "/")) return;
  const entries = readdirSync(store).filter((name) => /^[0-9a-z]{32}-/.test(name));
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const version = lock.packages["node_modules/playwright-core"].version;
  const bundles = entries.filter(
    (name) =>
      name.slice(33) === "playwright-browsers" && (!explicit || join(store, name) === explicit),
  );
  for (const core of entries) {
    if (core.slice(33) !== "playwright-core-" + version) continue;
    const modulePath = join(store, core, "index.mjs");
    if (!existsSync(modulePath)) continue;
    let browsers;
    try {
      browsers = JSON.parse(readFileSync(join(store, core, "browsers.json"), "utf8"))?.browsers;
    } catch {
      // 同じ版が複数ある場合、読み込めない候補を飛ばして次を試す。
      continue;
    }
    if (!Array.isArray(browsers)) continue;
    const required = [...engines, "chromium-headless-shell"].map((name) => {
      const revision = browsers.find((browser) => browser?.name === name)?.revision;
      return revision && /^\d+$/.test(revision) && name.replaceAll("-", "_") + "-" + revision;
    });
    const bundle = bundles.find((name) =>
      required.every((dir) => dir && existsSync(join(store, name, dir))),
    );
    if (!bundle) continue;
    env.PLAYWRIGHT_BROWSERS_PATH = join(store, bundle);
    if (engines.includes("webkit")) {
      const vendor = "share/glvnd/egl_vendor.d/50_mesa.json";
      const mesa = entries.find(
        (name) =>
          /^mesa-\d/.test(name.slice(33)) &&
          existsSync(join(store, name, vendor)) &&
          existsSync(join(store, name, "lib/dri")),
      );
      if (mesa) {
        env.__EGL_VENDOR_LIBRARY_FILENAMES ??= join(store, mesa, vendor);
        env.LIBGL_DRIVERS_PATH ??= join(store, mesa, "lib/dri");
        env.LIBGL_ALWAYS_SOFTWARE ??= "1";
        env.EGL_PLATFORM ??= "surfaceless";
        env.WEBKIT_DISABLE_COMPOSITING_MODE ??= "1";
      }
    }
    console.log("Nix の Playwright", version, env.PLAYWRIGHT_BROWSERS_PATH);
    return modulePath;
  }
}

// ホームに書き込めない環境でも Firefox がプロファイルを初期化できるようにする。
export function nixBrowserEnv(dir, env = process.env) {
  return {
    ...env,
    HOME: dir,
    XDG_CACHE_HOME: join(dir, "cache"),
    XDG_CONFIG_HOME: join(dir, "config"),
    XDG_DATA_HOME: join(dir, "data"),
  };
}

export async function checkBrowsers(engines, launch) {
  for (const engine of engines) {
    try {
      const browser = await launch(engine);
      try {
        // WebKit は起動後、最初のページ作成で描画ライブラリを読み込む。
        const page = await browser.newPage();
        await page.evaluate(() => document.readyState);
      } finally {
        await browser.close();
      }
      console.log(engine, "起動確認成功");
    } catch (cause) {
      throw new Error(
        `${engine} の起動確認に失敗しました。ブラウザと共有ライブラリを確認してください（docs/verification.md）。\n${cause.message}`,
        { cause },
      );
    }
  }
}
