import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { runBrowserTest } from "../scripts/run-browser-test.mjs";

async function script(body) {
  const dir = await mkdtemp(path.join(tmpdir(), "studio-runner-"));
  const file = path.join(dir, "case.mjs");
  await writeFile(file, body);
  return file;
}

test("a passing script returns", async () => {
  runBrowserTest(await script("process.exit(0)"), { timeoutMs: 5000 });
});

test("a failing script is reported with its file and exit status", async () => {
  const file = await script("process.exit(3)");
  assert.throws(
    () => runBrowserTest(file, { timeoutMs: 5000 }),
    (error) => error.message.includes(file) && error.message.includes("3")
  );
});

test("a hung script is killed at the timeout and named in the error", async () => {
  const file = await script("setInterval(() => {}, 1000)");
  const started = Date.now();
  assert.throws(
    () => runBrowserTest(file, { timeoutMs: 500 }),
    (error) => error.message.includes(file) && /did not finish/u.test(error.message)
  );
  assert.ok(Date.now() - started < 5000, "returned long before any job timeout");
});
