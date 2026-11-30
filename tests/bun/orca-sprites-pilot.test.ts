import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dir, "../..");
const SCRIPT = join(root, "scripts/orca-vm/sprites-wsl.sh");
// Captured from the real CLI; recapture when the devShell's sprite version changes.
const SPRITE_VERSION = "v0.0.1-rc48";
const SPRITE_INFO = join(root, `tests/fixtures/sprite-info-${SPRITE_VERSION}.txt`);
const SHA = "0123456789abcdef0123456789abcdef01234567";
const INSTANCE = "fixture-instance";

// 偽 sprite CLI。実行体は Bun で、呼出しを FIXTURE_LOG に 1 行 1 JSON で残す。
const FAKE_SPRITE = `#!${process.execPath}
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
if (args[0] !== "-o" || args[1] !== "fixture-org") throw new Error("unexpected org");
const env = process.env;
appendFileSync(env.FIXTURE_LOG, JSON.stringify(args) + "\\n");
const action = args[2];
if (action === "list") {
  if (existsSync(env.FIXTURE_NAME)) console.log(readFileSync(env.FIXTURE_NAME, "utf8"));
} else if (action === "create") {
  if (env.FIXTURE_CREATE_ERROR) process.exit(1);
  writeFileSync(env.FIXTURE_NAME, args.at(-1));
} else if (action === "info") {
  const name = readFileSync(env.FIXTURE_NAME, "utf8");
  process.stdout.write(readFileSync(env.FIXTURE_INFO, "utf8").replaceAll("{name}", name));
} else if (action === "config") {
  if (args.slice(3, 6).join(" ") !== "update --url-auth public") throw new Error("bad config");
} else if (action === "exec") {
  if (env.FIXTURE_GIT_MIRROR) {
    const source = args[args.indexOf("--file") + 1].split(":", 1)[0];
    const pairs = Object.fromEntries(
      args[args.indexOf("--env") + 1].split(",").map((item) => {
        const at = item.indexOf("=");
        return [item.slice(0, at), item.slice(at + 1)];
      }),
    );
    Object.assign(pairs, {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "url." + env.FIXTURE_GIT_MIRROR + ".insteadOf",
      GIT_CONFIG_VALUE_0: "https://github.com/treflebonbon/skills.git",
      HOME: env.FIXTURE_REMOTE_HOME,
    });
    const run = spawnSync("/bin/bash", [source, args.at(-1)], {
      env: { ...env, ...pairs },
      stdio: "inherit",
    });
    process.exit(run.status ?? 1);
  }
  console.log(JSON.stringify({ schemaVersion: 1, pairingCode: "fixture-pair", projectRoot: "/home/sprite/skills" }));
} else if (action === "destroy") {
  rmSync(env.FIXTURE_NAME, { force: true });
} else {
  throw new Error("unexpected action " + action);
}
`;

const gitIdentity = ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid"];
function run(cmd: string, args: string[], options: object = {}) {
  const result = spawnSync(cmd, args, { encoding: "utf8", ...options });
  if (result.status !== 0 && !("allowFail" in options)) throw new Error(result.stderr);
  return result;
}
const head = (path: string, ref: string) =>
  run("git", ["-C", path, "rev-parse", ref]).stdout.trim();

describe("sprite fixture", () => {
  test("test_fixture_matches_installed_sprite_version", () => {
    const sprite = spawnSync("sprite", ["--version"], { encoding: "utf8" });
    if (sprite.error) return console.warn("sprite CLI is not on PATH: 未確認");
    expect(sprite.stdout, "recapture tests/fixtures/sprite-info-*.txt from the real CLI").toContain(
      SPRITE_VERSION,
    );
  });
});

// sprites-wsl.sh は WSL（Linux）専用で flock を使うため、macOS では実行しない（skip は成功の証拠にしない）。
describe.skipIf(process.platform !== "linux")("orca sprites pilot", () => {
  let dir: string, config: string, log: string, env: Record<string, string>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sprites-pilot-"));
    run("git", ["init", "-q", dir]);
    config = join(dir, ".git/orca-sprites-pilot.json");
    writeFileSync(config, JSON.stringify({ org: "fixture-org", ref: "refs/heads/main", sha: SHA }));
    log = join(dir, "sprite.log");
    const mock = join(dir, "sprite");
    writeFileSync(mock, FAKE_SPRITE, { mode: 0o700 });
    env = {
      ...(process.env as Record<string, string>),
      ORCA_VM_INSTANCE_ID: INSTANCE,
      ORCA_RECIPE_ID: "sprites-wsl-pilot",
      ORCA_REPO_PATH: dir,
      ORCA_REPO_REF_HEAD: SHA,
      ORCA_SPRITES_PILOT_CLI: mock,
      FIXTURE_LOG: log,
      FIXTURE_NAME: join(dir, "mock-name"),
      FIXTURE_INFO: SPRITE_INFO,
    };
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const invoke = (mode: string, payload?: object, extra: Record<string, string> = {}) =>
    spawnSync("/bin/bash", [SCRIPT, mode], {
      cwd: dir,
      env: { ...env, ORCA_VM_MODE: mode, ...extra },
      input: payload === undefined ? "" : JSON.stringify(payload),
      encoding: "utf8",
      timeout: 15000,
    });
  const calls = (): string[][] =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const payload = (mode: string, recipeResult: object) => ({
    schemaVersion: 1,
    mode,
    recipeId: "sprites-wsl-pilot",
    instanceId: INSTANCE,
    recipeResult,
  });
  const publicRepo = () => {
    const repo = join(dir, "public");
    mkdirSync(repo);
    run("git", ["init", "-q", "-b", "main", repo]);
    return repo;
  };
  const commit = (repo: string, message: string) =>
    run("git", ["-C", repo, ...gitIdentity, "commit", "--quiet", "--allow-empty", "-m", message]);

  test("test_create_provisions_one_named_sprite_and_emits_pairing_result", () => {
    const result = invoke("create");
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout);
    const name = data.userData.resourceId;
    expect(name).toMatch(/^orca-skills-pilot-[a-f0-9]{16}$/);
    expect(data.pairingCode).toBe("fixture-pair");
    expect(result.stderr).not.toContain("fixture-pair");
    const made = calls();
    expect(made.map((call) => call[2])).toEqual(["list", "create", "info", "exec", "config"]);
    expect(made[1]!.at(-1)).toBe(name);
    expect(made[3]!.join(" ")).toContain(`PILOT_REF=refs/heads/main,PILOT_SHA=${SHA}`);
  });

  test("test_requested_base_sha_must_match_the_pilot_target", () => {
    const result = invoke("create", undefined, { ORCA_REPO_REF_HEAD: "f".repeat(40) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("requested Orca base SHA differs");
    expect(existsSync(log), "a different base SHA must never call Sprite").toBe(false);
  });

  test("test_same_sprite_suspends_resumes_and_is_confirmed_removed", () => {
    const data = JSON.parse(invoke("create").stdout);
    const name = data.userData.resourceId;
    for (const mode of ["suspend", "resume", "destroy"]) {
      const response = invoke(mode, payload(mode, data));
      expect(response.status, response.stderr).toBe(0);
      if (mode === "resume") expect(JSON.parse(response.stdout)).toEqual(data);
    }
    const made = calls();
    expect(made.filter((a) => a[2] === "exec").map((a) => a.at(-1))).toEqual([
      "create",
      "suspend",
      "resume",
    ]);
    expect(made.filter((a) => a[2] === "destroy")).toEqual([
      ["-o", "fixture-org", "destroy", "--force", name],
    ]);
    expect(made.at(-1)).toEqual(["-o", "fixture-org", "list", "--prefix", name]);
    expect(existsSync(join(dir, "mock-name"))).toBe(false);
  });

  test("test_foreign_resource_in_payload_is_rejected_before_sprite_access", () => {
    const data = JSON.parse(invoke("create").stdout);
    const history = calls();
    data.userData.resourceId = "someone-elses-sprite";
    const response = invoke("destroy", payload("destroy", data));
    expect(response.status).toBe(1);
    expect(response.stderr).toContain("lifecycle payload names a different Sprite");
    expect(calls()).toEqual(history);
  });

  test("test_remote_sha_mismatch_destroys_only_this_sprite_before_public_access", () => {
    const repo = publicRepo();
    commit(repo, "fixture");
    const home = join(dir, "remote-home");
    mkdirSync(home);
    const result = invoke("create", undefined, {
      FIXTURE_GIT_MIRROR: pathToFileURL(repo).href,
      FIXTURE_REMOTE_HOME: home,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("public Git ref does not match the approved target SHA");
    expect(result.stderr).toContain("Sprite setup failed");
    expect(result.stdout).toBe("");
    const made = calls();
    const name = made[1]!.at(-1);
    expect(made.map((call) => call[2])).toEqual([
      "list",
      "create",
      "info",
      "exec",
      "list",
      "info",
      "destroy",
      "list",
    ]);
    expect(made.at(-2)!.at(-1)).toBe(name);
    expect(existsSync(join(dir, "mock-name"))).toBe(false);
    expect(existsSync(join(dir, ".git/orca-sprites-pilot-state.json"))).toBe(false);
  });

  test("test_default_base_stays_on_the_approved_sha_after_the_branch_moves", () => {
    const repo = publicRepo();
    commit(repo, "approved");
    const approved = head(repo, "HEAD");
    writeFileSync(
      config,
      JSON.stringify({ org: "fixture-org", ref: "refs/heads/main", sha: approved }),
    );
    const stub = join(dir, "stub-bin");
    mkdirSync(stub);
    writeFileSync(join(stub, "curl"), "#!/bin/sh\nexit 22\n", { mode: 0o700 });
    const home = join(dir, "remote-home");
    mkdirSync(home);
    invoke("create", undefined, {
      ORCA_REPO_REF_HEAD: approved,
      FIXTURE_GIT_MIRROR: pathToFileURL(repo).href,
      FIXTURE_REMOTE_HOME: home,
      PATH: `${stub}:${process.env.PATH}`,
    });
    const clone = join(home, "skills");
    commit(repo, "unapproved");
    // Orca refreshes a remote-tracking default base this way before creating a workspace.
    run("git", [
      "-C",
      clone,
      "fetch",
      "--quiet",
      "--no-tags",
      repo,
      "+refs/heads/main:refs/remotes/origin/main",
    ]);
    expect(head(clone, "refs/remotes/origin/main")).toBe(head(repo, "HEAD"));
    expect(head(clone, "refs/remotes/origin/HEAD")).toBe(approved);
  });

  test("test_ambiguous_creation_failure_keeps_the_trial_identity_for_recovery", () => {
    const result = invoke("create", undefined, { FIXTURE_CREATE_ERROR: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("creation outcome could not be confirmed");
    const state = JSON.parse(readFileSync(join(dir, ".git/orca-sprites-pilot-state.json"), "utf8"));
    expect(state.name).toBe(calls()[1]!.at(-1));
    expect(calls().map((a) => a[2])).not.toContain("destroy");
    expect(invoke("create").stderr).toContain("already has an active or unconfirmed Sprite");
  });
});
