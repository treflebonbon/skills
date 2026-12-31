import { expect, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { fixture, report, repository, run } from "./delete-comment-fixture";

const astGrep = Bun.which("ast-grep");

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
