import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const run = resolve(root, "lib/bun/run");

// Each test file makes temporary directories; run alone, it must leave none behind.
for (const file of ["ui-grill-sheet.test.ts", "ui-grill-tikz.test.ts"]) {
  test(`${file}_removes_the_temporary_directories_it_creates`, () => {
    const scratch = mkdtempSync(join(tmpdir(), "ui-grill-hygiene-"));
    try {
      const p = Bun.spawnSync([run, "test", resolve(root, "tests/bun", file)], {
        cwd: root,
        env: { ...process.env, TMPDIR: scratch },
        stderr: "pipe",
        stdout: "pipe",
      });
      expect(p.exitCode, p.stderr.toString()).toBe(0);
      expect(readdirSync(scratch)).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 120_000);
}
