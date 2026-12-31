import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const script = resolve(root, "skills/delete-comment/scripts/extract-comments.mjs");
const fixtures = resolve(root, "skills/delete-comment/evals/files");
const astGrep = Bun.which("ast-grep");

function repository(files: Record<string, string>) {
  const directory = fs.mkdtempSync(join(tmpdir(), "delete-comment-"));
  for (const [path, content] of Object.entries(files)) {
    fs.mkdirSync(join(directory, path, ".."), { recursive: true });
    fs.writeFileSync(join(directory, path), content);
  }
  const git = (...args: string[]) => {
    const result = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd: directory, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "seed");
  return { directory, git };
}

const run = (cwd: string, args: string[], env = process.env) =>
  spawnSync("node", [script, ...args], { cwd, encoding: "utf8", env });

function report(cwd: string, ...args: string[]) {
  const result = run(cwd, args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

const fixture = (name: string, files: string[]) =>
  Object.fromEntries(
    files.map((file) => [
      `src/${file}`,
      fs.readFileSync(join(fixtures, name, "src", file), "utf8"),
    ]),
  );

test.skipIf(!astGrep)("parser-recovery: counts facts and never hides syntax errors", () => {
  const { directory, git } = repository(
    fixture("parser-recovery", ["badge.tsx", "format.ts", "limit.ts", "status.ts"]),
  );
  const out = report(directory, "src");
  expect(out.revision).toBe(git("rev-parse", "HEAD"));
  expect(out.files.map((f: any) => [f.path, f.language, f.syntaxErrorNodes > 0])).toEqual([
    ["src/badge.tsx", "Tsx", false],
    ["src/format.ts", "TypeScript", false],
    ["src/limit.ts", "TypeScript", true],
    ["src/status.ts", "TypeScript", false],
  ]);
  for (const file of out.files) expect(file.comments.map((c: any) => c.line)).toEqual([1]);
  expect(out.totals).toEqual({ files: 4, comments: 4, commentLines: 4 });
  expect(git("status", "--porcelain")).toBe("");
});

test.skipIf(!astGrep)("literal paths, --direct, --exclude, symlinks and unsupported files", () => {
  const { directory, git } = repository({
    "*/a.ts": "// a\n/* b\n c */ const x = 1; // d\n",
    "*/sub/deep.ts": "// deep\n",
    "*/note.py": "# py\n",
    "*/skip/gen.ts": "// gen\n",
    "*/ignored.ts": "// ast-grep-ignore\n// hidden\n",
    "other/o.ts": "// other\n",
  });
  fs.symlinkSync("a.ts", join(directory, "*/link.ts"));
  git("add", "-A");
  git("commit", "-qm", "link");
  const out = report(directory, "--direct", "*");
  expect(out.files.map((f: any) => f.path)).toEqual(["*/a.ts", "*/ignored.ts"]);
  expect(out.files[0].comments.map((c: any) => [c.line, c.endLine])).toEqual([
    [1, 1],
    [2, 3],
    [3, 3],
  ]);
  expect(out.files[0].commentLines).toBe(3);
  expect(out.files[1].astGrepIgnore).toBe(true);
  expect(out.unsupported).toEqual(["*/note.py"]);
  expect(out.nonRegular).toEqual(["*/link.ts"]);
  const excluded = report(directory, "--exclude", "*/skip", "--exclude", "*/ignored.ts", "*");
  expect(excluded.files.map((f: any) => f.path)).toEqual(["*/a.ts", "*/sub/deep.ts"]);
  expect(excluded.excluded).toEqual(["*/ignored.ts", "*/skip/gen.ts"]);
  // --ref reads the named commit, not HEAD or the working tree.
  const first = git("rev-list", "--max-parents=0", "HEAD");
  expect(report(directory, "--ref", first, "*").nonRegular).toEqual([]);
});

test("stops with a distinct exit code for bad arguments, a bad ref and a missing ast-grep", () => {
  const { directory } = repository({ "a.ts": "// a\n" });
  const unknown = run(directory, ["--nope"]);
  expect(unknown.status).toBe(2);
  expect(unknown.stderr).toContain("--nope");
  const badRef = run(directory, ["--ref", "no-such-ref"]);
  expect(badRef.status).toBe(1);
  expect(badRef.stdout).toBe("");
  expect(badRef.stderr).toContain("git が失敗しました");
  expect(run(directory, ["--ref", "HEAD"]).status).toBe(0);
  const bin = fs.mkdtempSync(join(tmpdir(), "delete-comment-bin-"));
  for (const tool of ["git", "node"]) fs.symlinkSync(Bun.which(tool)!, join(bin, tool));
  const missing = run(directory, [], { ...process.env, PATH: bin });
  expect(missing.status).toBe(2);
  expect(missing.stderr).toContain("ast-grep");
  expect(missing.stdout).toBe("");
});

test("one file the parser rejects is reported and the rest are still listed", () => {
  const { directory } = repository({ "a.ts": "// a\n", "bad.ts": "// BOOM\n", "v/x.ts": "// x\n" });
  const bin = fs.mkdtempSync(join(tmpdir(), "delete-comment-bin-"));
  for (const tool of ["git", "node", "cat", "grep"])
    fs.symlinkSync(Bun.which(tool)!, join(bin, tool));
  fs.writeFileSync(
    join(bin, "ast-grep"),
    '#!/bin/sh\n[ "$1" = --version ] && { echo fake; exit 0; }\ngrep -q BOOM && { echo parse failed >&2; exit 3; }\nexit 0\n',
    { mode: 0o755 },
  );
  const result = run(directory, ["--exclude", "./v/"], { ...process.env, PATH: bin });
  expect(result.status, result.stderr).toBe(0);
  const out = JSON.parse(result.stdout);
  expect(out.files.map((f: any) => f.path)).toEqual(["a.ts"]);
  expect(out.failed).toEqual([{ path: "bad.ts", reason: "parse failed" }]);
  expect(out.excluded).toEqual(["v/x.ts"]);
});
