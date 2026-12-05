import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyRuntime } from "../../lib/bun/raw-isolation.ts";

test("raw runtime copies the dependencies required to start isolated Codex", async () => {
  const output = mkdtempSync(join(tmpdir(), "raw-isolation-"));
  try {
    copyRuntime(output, [], { github: null });
    const runtime = join(output, "runtime/lib/bun");
    const result = await Bun.build({
      entrypoints: [join(runtime, "raw-inner.ts"), join(runtime, "raw-with-env.ts")],
      target: "bun",
    });
    expect(result.success).toBe(true);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
