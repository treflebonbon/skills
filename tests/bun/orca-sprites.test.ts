import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dir, "../..");
const SCRIPT = join(root, "scripts/orca-vm/sprites-wsl.sh");
// Captured from the real CLI; recapture when the devShell's sprite version changes.
const SPRITE_VERSION = "v0.0.1-rc48";
const SPRITE_INFO = join(root, `tests/fixtures/sprite-info-${SPRITE_VERSION}.txt`);
const INSTANCE = "fixture-instance";

// 偽 sprite CLI。実行体は Bun で、呼出しを FIXTURE_LOG に 1 行 1 JSON で残す。
const FAKE_SPRITE = `#!${process.execPath}
import { appendFileSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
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
  if (env.FIXTURE_REMOTE_HOME) {
    const files = args.flatMap((a, i) => (args[i - 1] === "--file" ? [a.split(":")] : []));
    // Uploads land in the fake Sprite's home so the test never writes to the host's /tmp.
    const uploaded = Object.fromEntries(
      files.map(([src, dst]) => [dst, join(env.FIXTURE_REMOTE_HOME, basename(dst))]),
    );
    for (const [src, dst] of files) copyFileSync(src, uploaded[dst]);
    const pairs = Object.fromEntries(
      args[args.indexOf("--env") + 1].split(",").map((item) => {
        const at = item.indexOf("=");
        return [item.slice(0, at), item.slice(at + 1)];
      }),
    );
    const run = spawnSync("/bin/bash", [files[0][0], args.at(-1)], {
      env: { ...env, ...pairs, ORCA_BUNDLE: uploaded[pairs.ORCA_BUNDLE] ?? pairs.ORCA_BUNDLE, HOME: env.FIXTURE_REMOTE_HOME },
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
const commit = (repo: string, message: string) =>
  run("git", ["-C", repo, ...gitIdentity, "commit", "--quiet", "--allow-empty", "-m", message]);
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
describe.skipIf(process.platform !== "linux")("orca sprites", () => {
  let dir: string, config: string, log: string, env: Record<string, string>, SHA: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sprites-"));
    run("git", ["init", "-q", "-b", "main", dir]);
    commit(dir, "base");
    SHA = head(dir, "HEAD");
    config = join(dir, ".git/orca-sprites.json");
    writeFileSync(config, JSON.stringify({ org: "fixture-org" }));
    log = join(dir, "sprite.log");
    const mock = join(dir, "sprite");
    writeFileSync(mock, FAKE_SPRITE, { mode: 0o700 });
    env = {
      ...(process.env as Record<string, string>),
      ORCA_VM_INSTANCE_ID: INSTANCE,
      ORCA_RECIPE_ID: "sprites-wsl",
      ORCA_REPO_PATH: dir,
      ORCA_REPO_REF_HEAD: SHA,
      ORCA_SPRITES_CLI: mock,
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
    recipeId: "sprites-wsl",
    instanceId: INSTANCE,
    recipeResult,
  });
  test("test_create_provisions_one_named_sprite_and_emits_pairing_result", () => {
    const result = invoke("create");
    expect(result.status, result.stderr).toBe(0);
    const data = JSON.parse(result.stdout);
    const name = data.userData.resourceId;
    expect(name).toMatch(/^orca-skills-[a-f0-9]{22}$/);
    expect(data.pairingCode).toBe("fixture-pair");
    expect(result.stderr).not.toContain("fixture-pair");
    const made = calls();
    expect(made.map((call) => call[2])).toEqual(["list", "create", "info", "exec", "config"]);
    expect(made[1]!.at(-1)).toBe(name);
    expect(made[3]!.join(" ")).toContain(`ORCA_BASE_SHA=${SHA}`);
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

  const remote = () => {
    const home = join(dir, "remote-home");
    mkdirSync(home);
    return {
      home,
      extra: { FIXTURE_REMOTE_HOME: home, PATH: `${stubCurl()}:${process.env.PATH}` },
    };
  };
  // Orca サーバの取得は本テストの対象外なので、curl は失敗させて以降を省く。
  const stubCurl = () => {
    const stub = join(dir, "stub-bin");
    mkdirSync(stub, { recursive: true });
    writeFileSync(join(stub, "curl"), "#!/bin/sh\nexit 22\n", { mode: 0o700 });
    return stub;
  };

  test("test_unpushed_branches_reach_the_sprite_and_the_project_root_is_detached", () => {
    run("git", ["-C", dir, "switch", "-q", "-c", "feature"]);
    commit(dir, "unpushed");
    run("git", ["-C", dir, "tag", "v1"]);
    run("git", ["-C", dir, "remote", "add", "origin", "https://user:secret@github.com/o/r.git"]);
    const { home, extra } = remote();
    invoke("create", undefined, { ORCA_REPO_REF_HEAD: head(dir, "HEAD"), ...extra });
    const clone = join(home, "skills");
    expect(head(clone, "HEAD")).toBe(head(dir, "HEAD"));
    // Orca refuses a workspace on a branch that is checked out in the project root.
    expect(run("git", ["-C", clone, "branch", "--show-current"]).stdout.trim()).toBe("");
    expect(head(clone, "refs/heads/feature")).toBe(head(dir, "HEAD"));
    expect(head(clone, "refs/heads/main")).toBe(SHA);
    expect(head(clone, "v1")).toBe(head(dir, "HEAD"));
    expect(run("git", ["-C", clone, "remote", "get-url", "origin"]).stdout.trim()).toBe(
      "https://github.com/o/r.git",
    );
  });

  test("test_default_base_stays_on_the_selected_sha_after_the_branch_moves", () => {
    const { home, extra } = remote();
    invoke("create", undefined, extra);
    const clone = join(home, "skills");
    commit(dir, "moved");
    run("git", [
      "-C",
      clone,
      "fetch",
      "--quiet",
      "--no-tags",
      dir,
      "+refs/heads/main:refs/remotes/origin/main",
    ]);
    expect(head(clone, "refs/remotes/origin/main")).toBe(head(dir, "HEAD"));
    expect(head(clone, "refs/remotes/origin/HEAD")).toBe(SHA);
  });

  test("test_selected_remote_branch_tip_reaches_the_sprite", () => {
    commit(dir, "remote only");
    const tip = head(dir, "HEAD");
    run("git", ["-C", dir, "update-ref", "refs/remotes/origin/feature", tip]);
    run("git", ["-C", dir, "reset", "-q", "--hard", SHA]);
    const { home, extra } = remote();
    invoke("create", undefined, { ORCA_REPO_REF_HEAD: tip, ...extra });
    expect(head(join(home, "skills"), "refs/heads/orca-base")).toBe(tip);
  });

  test("test_unknown_base_sha_is_rejected_before_any_sprite_exists", () => {
    const result = invoke("create", undefined, { ORCA_REPO_REF_HEAD: "f".repeat(40) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("base SHA is not in this repository");
    expect(existsSync(log), "an unknown base SHA must never call Sprite").toBe(false);
  });

  test("test_no_credential_reaches_the_sprite", () => {
    run("git", ["-C", dir, "remote", "add", "origin", "https://user:p@ss@github.com/o/r.git"]);
    const secrets = {
      GH_TOKEN: "gh-secret",
      ANTHROPIC_API_KEY: "an-secret",
      OPENAI_API_KEY: "oa-secret",
      SPRITE_TOKEN: "sp-secret",
    };
    expect(invoke("create", undefined, secrets).status).toBe(0);
    const exec = calls().find((a) => a[2] === "exec")!;
    const keys = exec[exec.indexOf("--env") + 1]!.split(",").map((item) => item.split("=", 1)[0]);
    expect(keys.sort()).toEqual(["ORCA_BASE_SHA", "ORCA_BUNDLE", "ORCA_ORIGIN_URL", "SPRITES_URL"]);
    const sent = exec.join("\n");
    for (const value of [...Object.values(secrets), "user:p@ss", "ss@"])
      expect(sent).not.toContain(value);
  });

  test("test_stash_and_missing_origin_are_not_delivered", () => {
    writeFileSync(join(dir, "wip.txt"), "wip");
    run("git", ["-C", dir, "add", "wip.txt"]);
    run("git", ["-C", dir, ...gitIdentity, "stash", "--quiet"]);
    const { home, extra } = remote();
    invoke("create", undefined, extra);
    const clone = join(home, "skills");
    expect(
      run("git", ["-C", clone, "rev-parse", "--verify", "refs/stash"], { allowFail: true }).status,
    ).not.toBe(0);
    expect(run("git", ["-C", clone, "remote"]).stdout.trim()).toBe("");
  });

  test("test_each_orca_instance_gets_its_own_sprite", () => {
    expect(invoke("create").status).toBe(0);
    expect(invoke("create", undefined, { ORCA_VM_INSTANCE_ID: "second" }).status).toBe(0);
    expect(existsSync(join(dir, `.git/orca-sprites-state-${INSTANCE}.json`))).toBe(true);
    expect(existsSync(join(dir, ".git/orca-sprites-state-second.json"))).toBe(true);
  });

  test.each([
    ["https://github.com/o/r.git?token=abc", "origin URL contains a query or fragment"],
    ["https://github.com/o/r.git#abc", "origin URL contains a query or fragment"],
  ])("test_origin_url_%s_is_rejected", (url, message) => {
    run("git", ["-C", dir, "remote", "add", "origin", url]);
    const result = invoke("create");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(existsSync(log), "a rejected origin URL must never call Sprite").toBe(false);
  });

  test.each([
    ["ssh://git@github.com/o/r.git", "ssh://git@github.com/o/r.git"],
    ["ssh://git:pw@github.com/o/r.git", "ssh://git@github.com/o/r.git"],
    ["https://token@github.com/o/r.git", "https://github.com/o/r.git"],
  ])("test_origin_url_%s_keeps_only_a_username_for_ssh", (url, expected) => {
    run("git", ["-C", dir, "remote", "add", "origin", url]);
    invoke("create");
    const exec = calls().find((a) => a[2] === "exec")!;
    expect(exec[exec.indexOf("--env") + 1]).toContain(`ORCA_ORIGIN_URL=${expected}`);
  });

  test("test_origin_url_with_a_comma_is_rejected_before_any_sprite_exists", () => {
    run("git", ["-C", dir, "remote", "add", "origin", "https://github.com/o/r,x.git"]);
    const result = invoke("create");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("origin URL contains a comma");
    expect(existsSync(log), "a rejected origin URL must never call Sprite").toBe(false);
  });

  test("test_ambiguous_creation_failure_keeps_the_sprite_identity_for_recovery", () => {
    const result = invoke("create", undefined, { FIXTURE_CREATE_ERROR: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("creation outcome could not be confirmed");
    const state = JSON.parse(
      readFileSync(join(dir, `.git/orca-sprites-state-${INSTANCE}.json`), "utf8"),
    );
    expect(state.name).toBe(calls()[1]!.at(-1));
    expect(calls().map((a) => a[2])).not.toContain("destroy");
    expect(invoke("create").stderr).toContain("already has an active or unconfirmed Sprite");
  });
});
