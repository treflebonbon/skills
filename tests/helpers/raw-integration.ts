// raw-codex-integration.bats の host 側 scenario。引数は scenario 名と RAW_BASE。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { lineReader } from "./app-server-rpc.ts";

const [scenario, baseArg] = process.argv.slice(2) as [string, string];
const base = baseArg;
const work = join(base, "work");
const sessions = join(base, "state/devshell-env/sessions");
const environment = {
  ...process.env,
  HOME: join(base, "home"),
  CODEX_HOME: join(base, "home/.codex"),
  XDG_STATE_HOME: join(base, "state"),
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isRelativeTo = (child: string, parent: string) =>
  child === parent || child.startsWith(parent + sep);

function run(command: string, args: string[], cwd: string, timeout: number) {
  return spawnSync(command, args, { cwd, env: environment, encoding: "utf8", timeout });
}

async function configRpc() {
  const hostConfig = readFileSync(join(base, "home/.codex/config.toml"));
  const log = Bun.file(join(base, "config-rpc.log"));
  const process_ = Bun.spawn(
    [
      join(base, "bin/codex-worktree"),
      '--config=model_reasoning_effort="xh\\u0069gh"',
      "app-server",
    ],
    { cwd: work, env: environment, stdin: "pipe", stdout: "pipe", stderr: log },
  );
  const next = lineReader(process_.stdout);
  async function rpc(id: number, method: string, params: unknown) {
    process_.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    process_.stdin.flush();
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const response = await next(deadline - Date.now());
      assert(response, readFileSync(join(base, "config-rpc.log"), "utf8"));
      if (response.id === id) return response;
    }
    throw new Error("raw app-server response timed out");
  }
  try {
    assert(
      "result" in
        (await rpc(1, "initialize", {
          clientInfo: { name: "raw-trust-test", version: "1" },
          capabilities: { experimentalApi: true },
        })),
    );
    const key = "projects." + JSON.stringify(join(base, "repo")) + ".trust_level";
    let response = await rpc(2, "config/batchWrite", {
      edits: [{ keyPath: key, value: "trusted", mergeStrategy: "replace" }],
      reloadUserConfig: true,
    });
    assert("result" in response, JSON.stringify(response));
    const config = (await rpc(3, "config/read", { includeLayers: false })).result.config;
    assert.equal(config.projects[join(base, "repo")].trust_level, "trusted");
    assert.equal(config.model_reasoning_effort, "xhigh");
    assert.equal(config.default_permissions, "dotfiles-secure");
    assert.equal(config.model_provider, "isolated");
    assert.equal(config.model_providers.isolated.base_url, "http://127.0.0.1:8123/v1");
    assert.equal(config.features.network_proxy, true);
    assert.equal(config.approval_policy, "on-request");
    assert.equal(config.approvals_reviewer, "auto_review");
    const started = (await rpc(6, "thread/start", { cwd: work, model: "gpt-6-luna" })).result;
    assert.deepEqual(
      [started.model, started.reasoningEffort, started.modelProvider, started.cwd],
      ["gpt-6-luna", "xhigh", "isolated", work],
    );
    response = await rpc(4, "config/batchWrite", {
      edits: [
        {
          keyPath: "permissions.dotfiles-secure",
          value: { extends: ":workspace", filesystem: { ":root": "write" } },
          mergeStrategy: "replace",
        },
      ],
      reloadUserConfig: true,
    });
    assert("result" in response, JSON.stringify(response));
    const checked = await rpc(5, "config/read", { includeLayers: false });
    assert(
      (checked.error?.message ?? "").includes("conflicts with a config-defined profile"),
      "onboarding config write replaced the required profile",
    );
    assert(readFileSync(join(base, "home/.codex/config.toml")).equals(hostConfig));
    const line = readFileSync(join(base, "config-rpc.log"), "utf8")
      .split("\n")
      .find((entry) => entry.includes("isolated session "))!;
    const session = line.split("isolated session ", 2)[1]!.trim();
    assert(isRelativeTo(session, sessions));
    assert(!existsSync(join(session, "config/auth.json")));
    // 独自 cleanup patch の撤去後は Codex が空の mask を残し得る（ADR-0045 2026-10-23）。秘密値の持込みだけを拒否する。
    const dotenv = join(session, "root", work.replace(/^\//, ""), ".env");
    const mask = lstatSync(dotenv, { throwIfNoEntry: false });
    // 参照先のない symlink も lstat で見つかり、isFile() が false なので拒否される。
    assert(!mask || (mask.isFile() && mask.size === 0), dotenv);
    console.log("SESSION_TRUST_SAVED_POLICY_FIXED");
  } finally {
    process_.stdin.end();
    const stopped = await Promise.race([
      process_.exited.then(() => true),
      sleep(30_000).then(() => false),
    ]);
    if (!stopped) {
      process_.kill("SIGKILL");
      await process_.exited;
      throw new Error("config-rpc did not exit within 30 s after stdin closed");
    }
  }
}

async function liveSnapshot() {
  const child = Bun.spawn(
    [
      "bash",
      "-c",
      'exec "$@" 2>&1',
      "_",
      join(base, "bin/codex-worktree"),
      "sandbox",
      "--",
      "bash",
      "task.sh",
    ],
    { cwd: work, env: environment, stdout: "pipe", timeout: 30_000 },
  );
  const decoder = new TextDecoder();
  let output = "";
  let pending = "";
  for await (const chunk of child.stdout) {
    const text = decoder.decode(chunk, { stream: true });
    output += text;
    pending += text;
    for (let newline = pending.indexOf("\n"); newline >= 0; newline = pending.indexOf("\n")) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      if (line.trim() === "LIVE_READY") {
        writeFileSync(join(work, "data.txt"), "dummy-late-replacement");
        writeFileSync(join(work, "late.txt"), "dummy-late-addition");
      }
    }
  }
  const status = await child.exited;
  assert(status !== 0 && output.includes("LIVE_BOUNDARY_OK"), output);
  assert(output.includes("host input changed"), output);
  assert(!output.includes("dummy-late"));
  assert.equal(readFileSync(join(work, "data.txt"), "utf8"), "dummy-late-replacement");
  console.log("live snapshot and host conflict checks passed");
}

// Python の glob と同じく、存在しない directory は空として扱う。
const entries = (directory: string) =>
  new Set(existsSync(directory) ? readdirSync(directory).map((name) => join(directory, name)) : []);

function git(args: string[], cwd = work) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

async function interruptAndCleanup() {
  const devshell = join(base, "bin/devshell-env");
  const argv = [join(base, "bin/codex-worktree"), "sandbox", "--"];
  for (const [mode, exitCode] of [
    ["interrupt", 143],
    ["cleanup-failure", 17],
  ] as const) {
    const before = entries(sessions);
    const existing = new Set(readdirSync("/tmp").filter((name) => name.startsWith("cxi-")));
    const logPath = join(base, `${mode}.log`);
    const log = () => readFileSync(logPath, "utf8");
    let moved: string | undefined;
    const process_ = Bun.spawn(
      ["bash", "-c", 'exec >"$1" 2>&1; shift; exec "$@"', "_", logPath, ...argv, "bash", "task.sh"],
      { cwd: work, env: environment },
    );
    try {
      const deadline = Date.now() + 90_000;
      let marker: string | undefined;
      while (Date.now() < deadline) {
        for (const session of entries(sessions)) {
          if (before.has(session)) continue;
          const candidate = join(session, "root", work.replace(/^\//, ""), "signal-ready");
          if (existsSync(candidate) && statSync(candidate).isFile()) marker = candidate;
        }
        if (marker || process_.exitCode !== null || process_.signalCode !== null) break;
        await sleep(50);
      }
      assert(marker && process_.exitCode === null && process_.signalCode === null, log());
      const gates = readdirSync("/tmp")
        .filter((name) => name.startsWith("cxi-") && !existing.has(name))
        .map((name) => join("/tmp", name))
        .filter((path) => {
          try {
            return statSync(join(path, "dependencies/service.sock")).isSocket();
          } catch {
            return false;
          }
        });
      assert(gates.length, log());
      if (mode === "interrupt") {
        const running = [...entries(sessions)].find((path) => isRelativeTo(marker!, path))!;
        const locked = run(devshell, ["return", "--session", running], work, 15_000);
        assert(
          locked.status === 1 && locked.stderr.includes("locked by another raw session"),
          JSON.stringify(locked),
        );
        const competing = run(argv[0]!, [...argv.slice(1), "true"], work, 15_000);
        assert(
          competing.status === 1 && competing.stderr.includes("locked by another raw session"),
          JSON.stringify(competing),
        );
        process_.kill("SIGTERM");
      } else {
        assert.equal(gates.length, 1, String(gates));
        const gate = gates[0]!;
        moved = join("/tmp", "moved-" + gate.split("/").pop());
        renameSync(gate, moved);
        writeFileSync(join(marker.replace(/signal-ready$/, ""), "finish-task"), "");
      }
      const status = await Promise.race([process_.exited, sleep(20_000).then(() => "timeout")]);
      assert.equal(status, exitCode, log());
      assert(
        gates.every((path) => !existsSync(path)),
        String(gates),
      );
      if (mode === "cleanup-failure") assert(log().includes("gateway cleanup failed"), log());
      assert(!log().includes("returned HEAD"), log());
      assert(existsSync(marker) && !existsSync(join(work, "signal-ready")));
      assert.equal(readFileSync(join(work, "source.txt"), "utf8"), "host source\n");
      if (mode === "cleanup-failure") await verifyRecovery(marker, devshell);
      const retried = run(argv[0]!, [...argv.slice(1), "true"], work, 90_000);
      assert.equal(retried.status, 0, JSON.stringify(retried));
      assert(retried.stdout.includes("returned HEAD"), JSON.stringify(retried));
    } finally {
      if (process_.exitCode === null) {
        process_.kill("SIGKILL");
        await process_.exited;
      }
      if (moved) rmSync(moved, { recursive: true, force: true });
    }
  }
}

async function verifyRecovery(marker: string, devshell: string) {
  const session = [...entries(sessions)].find((path) => isRelativeTo(marker, path))!;
  const hostHead = git(["rev-parse", "HEAD"]);
  const reject = (reason: string, target = session, cwd = work) => {
    const current = git(["rev-parse", "HEAD"]);
    const rejected = run(devshell, ["return", "--session", target], cwd, 60_000);
    assert(
      rejected.status === 1 && rejected.stderr.includes(reason),
      reason + JSON.stringify(rejected),
    );
    assert.equal(readFileSync(join(work, "source.txt"), "utf8"), "host source\n");
    assert.equal(git(["rev-parse", "HEAD"]), current);
  };
  const result = join(session, "result");
  for (const [name, reason] of [
    ["exit-code", "result export incomplete"],
    ["codex-started", "initialization incomplete"],
  ] as const) {
    renameSync(join(result, name), join(result, name + ".saved"));
    reject(reason);
    renameSync(join(result, name + ".saved"), join(result, name));
  }
  chmodSync(session, 0o755);
  reject("session must be private");
  chmodSync(session, 0o700);
  symlinkSync(session, join(base, "session-link"));
  reject("ENOTDIR", join(base, "session-link"));
  git(["worktree", "add", "-qb", "other", join(base, "other"), "task"]);
  const admitted = run(
    devshell,
    ["admit", "--git-head", hostHead.trim(), "--", "flake.nix"],
    join(base, "other"),
    60_000,
  );
  assert.equal(admitted.status, 0, JSON.stringify(admitted));
  reject("session belongs to another worktree", session, join(base, "other"));
  git(["commit", "-q", "--allow-empty", "-m", "test: host moved"]);
  reject("host branch changed");
  git(["reset", "-q", "--soft", "HEAD~1"]);
  git(["switch", "-qc", "moved"]);
  reject("host branch changed");
  git(["switch", "-q", "task"]);
  chmodSync(join(work, "task.sh"), 0o755);
  reject("host input changed");
  chmodSync(join(work, "task.sh"), 0o644);
  git(["update-index", "--chmod=+x", "task.sh"]);
  reject("host index changed");
  git(["update-index", "--chmod=-x", "task.sh"]);
  writeFileSync(join(work, "signal-ready"), "host only\n");
  reject("unapproved host file");
  unlinkSync(join(work, "signal-ready"));
  const inputs = join(base, "state/devshell-env/inputs");
  const policy = readdirSync(inputs)
    .filter((name) => name.endsWith(".json"))
    .map((name) => join(inputs, name))
    .find((path) => JSON.parse(readFileSync(path, "utf8")).root === realpathSync(work))!;
  const saved = readFileSync(policy);
  const approval = JSON.parse(saved.toString());
  approval.files["task.sh"].executable = true;
  writeFileSync(policy, JSON.stringify(approval));
  reject("input approval changed");
  writeFileSync(policy, saved);
  const returned = run(devshell, ["return", "--session", session], work, 60_000);
  assert(
    returned.status === 0 && returned.stdout.includes("returned HEAD"),
    JSON.stringify(returned),
  );
  assert.equal(git(["log", "-1", "--format=%s"]), "test: interrupted result\n");
  assert.equal(git(["diff", "--cached", "--name-only"]), "");
  assert.equal(readFileSync(join(work, "source.txt"), "utf8"), "host source\nisolated edit\n");
  assert(statSync(join(work, "signal-ready")).isFile());
  const again = run(devshell, ["return", "--session", session], work, 60_000);
  assert(again.status === 1 && again.stderr.includes("host branch changed"), JSON.stringify(again));
}

const scenarios = {
  "config-rpc": configRpc,
  "live-snapshot": liveSnapshot,
  interrupt: interruptAndCleanup,
};
await scenarios[scenario as keyof typeof scenarios]();
