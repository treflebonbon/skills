// Runs one browser test script. A script that hangs (for example in browser.close())
// is killed at the timeout and named, instead of waiting for the CI job's own limit.
import { spawnSync } from "node:child_process";

export function runBrowserTest(file, { env = process.env, timeoutMs = 180_000 } = {}) {
  console.log(`running ${file}`);
  const result = spawnSync(process.execPath, [file], {
    env,
    killSignal: "SIGKILL",
    stdio: "inherit",
    timeout: timeoutMs,
  });
  if (result.error?.code === "ETIMEDOUT")
    throw new Error(`${file} did not finish within ${timeoutMs} ms and was killed`);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${file} exited with ${result.status ?? result.signal}`);
}
