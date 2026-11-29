import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { resolve, basename } from "node:path";
import corpus from "../fixtures/quality-python.json";

const root = resolve(import.meta.dir, "../..");
test("package 契約は旧 corpus の12拒否と正常な配布物を区別し、Python を起動しない", () => {
  fs.mkdirSync("/tmp/codex", { recursive: true, mode: 0o700 });
  const info = fs.lstatSync("/tmp/codex");
  if (!info.isDirectory() || info.uid !== process.getuid!())
    throw Error("/tmp/codex は実行ユーザー所有の通常 directory が必要です");
  const directory = fs.realpathSync(fs.mkdtempSync("/tmp/codex/quality-contract-50-"));
  try {
    const payload = resolve(directory, "payload"),
      bin = resolve(directory, "bin");
    fs.cpSync(root, payload, {
      recursive: true,
      filter: (path) =>
        ![".git", "node_modules", ".env"].includes(basename(path)) &&
        !basename(path).startsWith(".env."),
    });
    fs.mkdirSync(bin);
    for (const name of ["python", "python3"])
      fs.writeFileSync(resolve(bin, name), '#!/bin/sh\necho "Python 起動を検出" >&2\nexit 87\n', {
        mode: 0o700,
      });
    for (const args of [
      ["init", "-q"],
      ["add", "--force", "--all"],
    ]) {
      const git = spawnSync("git", args, { cwd: payload, encoding: "utf8" });
      expect(git.status, git.stderr).toBe(0);
    }
    const run = (name?: string) =>
      spawnSync(
        resolve(payload, "lib/bun/run"),
        [
          "test",
          resolve(payload, "tests/bun/package-contract.test.ts"),
          ...(name ? ["--test-name-pattern", "^" + name + "$"] : []),
        ],
        {
          cwd: directory,
          // CLAUDECODE があると bun test は case ごとの (pass) 行を出さない
          env: { ...process.env, CLAUDECODE: undefined, PATH: bin + ":" + process.env.PATH },
          encoding: "utf8",
          timeout: 30_000,
        },
      );
    const storePathTest = "test_release_source_contains_no_fixed_nix_store_paths";
    const valid = run();
    expect(valid.status, valid.stderr).toBe(0);
    expect(valid.stderr).toContain("(pass) " + storePathTest);
    const reasons: Record<string, string> = {
      "manifest-version": ".claude-plugin/plugin.json version",
      "marketplace-policy": "Codex policy",
      "release-manifest": "release manifest",
      "release-jsonpath": "JSON path",
      "formatter-lock": "formatter lock",
      registry: "registry",
      integrity: "integrity",
      license: "package license",
      "markdown-link": "markdown link",
      "skill-name": "marp name",
      "explicit-invocation": "pr-screenshots explicit invocation",
      "quality-node": "quality entry",
    };
    const readmePath = resolve(payload, "README.md"),
      readme = fs.readFileSync(readmePath);
    try {
      fs.appendFileSync(readmePath, `\n/nix/store/${"0".repeat(32)}-fixture\n`);
      const fixedPath = run(storePathTest);
      expect(fixedPath.status, fixedPath.stderr).toBe(1);
      expect(fixedPath.stderr).toContain("error: README.md");
      fs.writeFileSync(readmePath, readme);

      for (const removed of [
        ["orca", "peer", "refactor"].join("-"),
        ["bin/prepare", "file", "safety"].join("-"),
      ]) {
        fs.appendFileSync(readmePath, "\n" + removed + "\n");
        const rejected = run("test_no_dangling_references_to_removed_parts");
        expect(rejected.status, rejected.stderr).toBe(1);
        expect(rejected.stderr).toContain("dangling reference in README.md");
        fs.writeFileSync(readmePath, readme);
      }
      const control = run("test_no_dangling_references_to_removed_parts");
      expect(control.status, control.stderr).toBe(0);
    } finally {
      fs.writeFileSync(readmePath, readme);
    }
    const removedPath = "docs/" + ["orca", "peer", "refactor"].join("-") + ".md";
    const git = (...args: string[]) => {
      const result = spawnSync("git", args, { cwd: payload, encoding: "utf8" });
      expect(result.status, result.stderr).toBe(0);
    };
    fs.writeFileSync(resolve(payload, removedPath), "x\n");
    git("add", "--force", removedPath);
    const named = run("test_no_dangling_references_to_removed_parts");
    expect(named.status, named.stderr).toBe(1);
    expect(named.stderr).toContain("dangling reference in path " + removedPath);
    git("rm", "-qf", removedPath);
    const clean = run("test_no_dangling_references_to_removed_parts");
    expect(clean.status, clean.stderr).toBe(0);
    for (const item of corpus.mutations.cases) {
      const path = resolve(payload, item.path),
        before = fs.readFileSync(path);
      try {
        fs.writeFileSync(path, item.utf8);
        const rejected = run(item.test);
        expect(rejected.status, item.name + "\n" + rejected.stderr).toBe(1);
        expect(rejected.stderr, item.name).toContain(reasons[item.name]!);
        expect(rejected.stderr).not.toContain("Python 起動を検出");
      } finally {
        fs.writeFileSync(path, before);
      }
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
