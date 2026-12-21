import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  configureNixPlaywright,
  checkBrowsers,
  nixBrowserEnv,
  installPlaywright,
} from "../scripts/playwright.mjs";

const engines = ["chromium", "firefox", "webkit"];
const version = createRequire(import.meta.url)("../package-lock.json").packages[
  "node_modules/playwright-core"
].version;

test("Nix では固定版の全ブラウザを選び、明示された描画設定は維持する", () => {
  const store = mkdtempSync(join(tmpdir(), "guide-store-"));
  const core = join(store, "a".repeat(32) + "-playwright-core-" + version);
  const browsers = join(store, "c".repeat(32) + "-playwright-browsers");
  const mesa = join(store, "d".repeat(32) + "-mesa-26.0");
  const vendor = "share/glvnd/egl_vendor.d/50_mesa.json";
  for (const [prefix, metadata] of [
    ["0", "{"],
    ["1", "{}"],
    ["2", '{"browsers":[]}'],
  ]) {
    const incomplete = join(store, prefix.repeat(32) + "-playwright-core-" + version);
    mkdirSync(incomplete);
    writeFileSync(join(incomplete, "index.mjs"), "");
    writeFileSync(join(incomplete, "browsers.json"), metadata);
  }
  mkdirSync(core);
  writeFileSync(join(core, "index.mjs"), "");
  const names = ["chromium", "chromium-headless-shell", "firefox", "webkit"];
  writeFileSync(
    join(core, "browsers.json"),
    JSON.stringify({
      browsers: names.map((name, i) => ({ name, revision: String(i + 1) })),
    }),
  );
  for (const dir of [join(store, "b".repeat(32) + "-playwright-browsers"), browsers]) {
    for (const child of ["chromium-1", "chromium_headless_shell-2", "firefox-3", "webkit-0"])
      mkdirSync(join(dir, child), { recursive: true });
  }
  mkdirSync(join(mesa, "lib/dri"), { recursive: true });
  mkdirSync(join(mesa, "share/glvnd/egl_vendor.d"), { recursive: true });
  writeFileSync(join(mesa, vendor), "");
  const env = { IN_NIX_SHELL: "impure", EGL_PLATFORM: "custom" };
  assert.equal(configureNixPlaywright(engines, env, store), undefined);
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, undefined);
  mkdirSync(join(browsers, "webkit-4"));
  for (const option of [
    { PRODUCT_GUIDE_PLAYWRIGHT_MODULE: "/custom" },
    { STUDIO_PLAYWRIGHT_MODULE: "/custom" },
    { CI: "true" },
    { PLAYWRIGHT_BROWSERS_PATH: "/custom" },
  ]) {
    const override = { ...env, ...option };
    assert.equal(configureNixPlaywright(engines, override, store), undefined);
    assert.deepEqual(override, { ...env, ...option });
  }
  assert.equal(configureNixPlaywright(engines, env, store), join(core, "index.mjs"));
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, browsers);
  assert.equal(env.__EGL_VENDOR_LIBRARY_FILENAMES, join(mesa, vendor));
  assert.equal(env.LIBGL_DRIVERS_PATH, join(mesa, "lib/dri"));
  assert.equal(env.EGL_PLATFORM, "custom");
});

test("WebKit のページ作成失敗を本検査前に報告し、起動したブラウザを閉じる", async () => {
  const closed = [];
  await assert.rejects(
    checkBrowsers(engines, async (engine) => ({
      async newPage() {
        if (engine === "webkit") throw new Error("libxslt.so.1");
        return { evaluate: async () => "complete" };
      },
      async close() {
        closed.push(engine);
      },
    })),
    /webkit.*libxslt\.so\.1/is,
  );
  assert.deepEqual(closed, engines);
});

test("起動できないブラウザがあれば原因を残し、以降を実行しない", async () => {
  const attempted = [];
  await assert.rejects(
    checkBrowsers(engines, async (engine) => {
      attempted.push(engine);
      throw new Error("起動失敗");
    }),
    /chromium.*起動失敗/s,
  );
  assert.deepEqual(attempted, ["chromium"]);
});

test("CI だけが一時ディレクトリで OS 依存も導入する", async () => {
  for (const env of [{ CI: "true" }, {}]) {
    const calls = [];
    const modulePath = await installPlaywright(engines, env, (file, args, { cwd }) =>
      calls.push({ file, args, cwd }),
    );
    const cwd = calls[0].cwd;
    assert.equal(modulePath, join(cwd, "node_modules/playwright/index.mjs"));
    assert.deepEqual(calls, [
      { file: "npm", args: ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd },
      {
        file: join(cwd, "node_modules/.bin/playwright"),
        args: ["install", ...(env.CI ? ["--with-deps"] : []), ...engines],
        cwd,
      },
    ]);
  }
});

test("Nix のブラウザだけが一時ホームを使い、描画設定は引き継ぐ", () => {
  const env = {
    HOME: "/readonly",
    XDG_CONFIG_HOME: "/readonly/config",
    EGL_PLATFORM: "surfaceless",
  };
  const dir = mkdtempSync(join(tmpdir(), "guide-home-"));
  assert.deepEqual(nixBrowserEnv(dir, env), {
    HOME: dir,
    XDG_CONFIG_HOME: join(dir, "config"),
    XDG_CACHE_HOME: join(dir, "cache"),
    XDG_DATA_HOME: join(dir, "data"),
    EGL_PLATFORM: "surfaceless",
  });
  assert.equal(env.HOME, "/readonly");
});
