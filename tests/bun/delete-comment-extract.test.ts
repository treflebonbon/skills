import { expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repository, run } from "../helpers/delete-comment-fixture";
import "../helpers/delete-comment-real";

// A stand-in ast-grep: records what it was given, finds one comment, and can fail on demand.
function fakeTools(failOn = "") {
  const bin = fs.mkdtempSync(join(tmpdir(), "delete-comment-bin-"));
  for (const tool of ["git", "node", "cat", "grep"])
    fs.symlinkSync(Bun.which(tool)!, join(bin, tool));
  const log = join(bin, "stdin.log");
  fs.writeFileSync(
    join(bin, "ast-grep"),
    `#!/bin/sh
[ "$1" = --version ] && { echo fake; exit 0; }
source=$(cat)
printf '%s\\n' "$source" >>"${log}"
if [ -n "${failOn}" ]; then
  printf '%s' "$*" | grep -q "kind: ${failOn}" && printf '%s' "$source" | grep -q BOOM && { echo parse failed >&2; exit 3; }
fi
printf '%s' "$*" | grep -q "kind: ERROR" || echo '{"text":"// c","range":{"start":{"line":0},"end":{"line":0}}}'
`,
    { mode: 0o755 },
  );
  return {
    bin,
    env: { ...process.env, PATH: bin },
    read: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : ""),
  };
}

function listed(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) {
  const result = run(cwd, args, env);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

test("stops with a distinct exit code for bad arguments, a bad ref and a missing ast-grep", () => {
  const { directory } = repository({ "a.ts": "// a\n" });
  const tools = fakeTools();
  const unknown = run(directory, ["--nope"], tools.env);
  expect(unknown.status).toBe(2);
  expect(unknown.stderr).toContain("--nope");
  const badRef = run(directory, ["--ref", "no-such-ref"], tools.env);
  expect(badRef.status).toBe(1);
  expect(badRef.stdout).toBe("");
  expect(badRef.stderr).toContain("git が失敗しました");
  expect(run(directory, ["--ref", "HEAD"], tools.env).status).toBe(0);
  fs.renameSync(join(tools.bin, "ast-grep"), join(tools.bin, "ast-grep.off"));
  const missing = run(directory, [], tools.env);
  expect(missing.status).toBe(2);
  expect(missing.stderr).toContain("ast-grep");
  expect(missing.stdout).toBe("");
});

test("excluding the root excludes everything without reading a file", () => {
  const { directory } = repository({ "a.ts": "// SECRET\n", "v/x.ts": "// SECRET\n" });
  for (const root of [".", "./"]) {
    const tools = fakeTools();
    const out = listed(directory, tools.env, "--exclude", root);
    expect([out.files, out.excluded]).toEqual([[], ["a.ts", "v/x.ts"]]);
    expect(tools.read()).toBe("");
  }
  const tools = fakeTools();
  expect(listed(directory, tools.env, "--exclude", "./v/").excluded).toEqual(["v/x.ts"]);
  expect(tools.read()).toContain("SECRET");
});

test("a failed comment scan and a failed diagnosis are reported apart", () => {
  const { directory } = repository({ "a.ts": "// a\n", "bad.ts": "// BOOM\n" });
  const extraction = listed(directory, fakeTools("comment").env);
  expect(extraction.files.map((f: any) => f.path)).toEqual(["a.ts"]);
  expect(extraction.failed).toEqual([{ path: "bad.ts", reason: "parse failed" }]);
  const diagnosis = listed(directory, fakeTools("ERROR").env);
  expect(diagnosis.failed).toEqual([]);
  expect(
    diagnosis.files.map((f: any) => [
      f.path,
      f.syntaxErrorNodes,
      f.diagnosisError,
      f.comments.length,
    ]),
  ).toEqual([
    ["a.ts", 0, null, 1],
    ["bad.ts", null, "parse failed", 1],
  ]);
  expect(diagnosis.totals).toEqual({ files: 2, comments: 2, commentLines: 2 });
});
