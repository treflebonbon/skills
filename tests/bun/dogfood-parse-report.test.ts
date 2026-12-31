import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "../../skills/dogfood/scripts/parse-report.mjs");
const run = (...args: string[]) => spawnSync("node", [script, ...args], { encoding: "utf8" });

function output(report: string) {
  const directory = fs.mkdtempSync(join(tmpdir(), "dogfood-parse-"));
  const root = join(directory, "out");
  fs.mkdirSync(join(root, "screenshots"), { recursive: true });
  fs.writeFileSync(join(root, "screenshots/a.png"), "png");
  fs.writeFileSync(join(root, "screenshots/empty.png"), "");
  fs.writeFileSync(join(directory, "outside.png"), "png");
  fs.symlinkSync(join(directory, "outside.png"), join(root, "screenshots/link.png"));
  fs.writeFileSync(join(root, "report.md"), report);
  return root;
}

function parsed(root: string) {
  const result = run(root);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

test("normalizes aliases, keeps prose, drops evidence outside the root and does not write", () => {
  const report = `# Report

Run status: completed
Evidence status: partial
Attempt directory: attempts/attempt-x
Warning: video: missing
    second line

## Collected evidence

- [screenshots/a.png](screenshots/a.png)

## Findings

### Bug 001: Hidden button
Severity: P0
Category: visual
URL: http://localhost/signup
Steps to reproduce:
1. Open /signup
2. Scroll
Evidence: screenshots/a.png, ../outside.png, screenshots/link.png, screenshots/empty.png, screenshots/none.png

### Finding 002: Prose only
The page looks broken.

## Notes
Severity: High
`;
  const root = output(report);
  const out = parsed(root);
  expect([out.runStatus, out.evidenceStatus, out.attemptDirectory]).toEqual([
    "completed",
    "partial",
    "attempts/attempt-x",
  ]);
  expect(out.warnings).toEqual(["video: missing\nsecond line"]);
  expect(out.findings.map((f: any) => [f.id, f.title, f.severity, f.path])).toEqual([
    ["Bug 001", "Hidden button", "Critical", "runner"],
    ["Finding 002", "Prose only", null, "runner"],
  ]);
  expect(out.findings[0].repro_steps).toEqual(["Open /signup", "Scroll"]);
  expect(out.findings[0].evidence).toEqual(["screenshots/a.png"]);
  expect(out.findings[0].evidence_root).toBe(fs.realpathSync(root));
  expect(out.findings[0].source_report).toBe(join(fs.realpathSync(root), "report.md"));
  expect(out.findings[1].description).toBe("The page looks broken.");
  expect(out.evidenceWarnings.map((w: any) => w.entry)).toEqual([
    "../outside.png",
    "screenshots/link.png",
    "screenshots/empty.png",
    "screenshots/none.png",
  ]);
  expect(out.collectedEvidence).toEqual(["screenshots/a.png"]);
  expect(fs.readFileSync(join(root, "report.md"), "utf8")).toBe(report);
});

test("legacy, contradictory and unrecognized statuses are unknown", () => {
  for (const header of [
    "",
    "Run status: done\nEvidence status: fine",
    "Run status: completed\nFailure: cleanup: boom",
    "Run status: completed\nRun status: failed",
  ]) {
    const out = parsed(output(`# Report\n${header}\n\n## Findings\n\nNo findings recorded.\n`));
    expect([header, out.runStatus, out.findings]).toEqual([header, "unknown", []]);
  }
  const failed = parsed(output("Run status: failed\nEvidence status: unavailable\n"));
  expect([failed.runStatus, failed.evidenceStatus]).toEqual(["failed", "unavailable"]);
});

test("stops on a missing or empty report and on bad arguments", () => {
  expect(run().stderr).toContain("usage:");
  expect(run().status).toBe(2);
  const missing = run(tmpdir() + "/no-such-dogfood-output");
  expect([missing.status, missing.stderr.includes("report.md を読めません")]).toEqual([1, true]);
  const empty = run(output(""));
  expect(empty.status).toBe(1);
  expect(empty.stdout).toBe("");
  expect(empty.stderr).toContain("report.md が空です");
});

test("prose, fenced code and later field-like lines do not corrupt a finding", () => {
  const root = output(`Run status: completed
Evidence status: complete

## Findings

### ISSUE-001: a
**Severity:** High
URL: http://localhost/real
Steps to reproduce:

\`\`\`sh
# start server
\`\`\`
Actual: boom
URL: http://from-log
Evidence: screenshots/a.png

Also happens on Safari, not Chrome.
`);
  const [finding] = parsed(root).findings;
  expect(finding.severity).toBe("High");
  expect(finding.url).toBe("http://localhost/real");
  expect(finding.repro_steps).toEqual(["\`\`\`sh", "# start server", "\`\`\`"]);
  expect(finding.actual).toBe("boom\nURL: http://from-log");
  expect(finding.evidence).toEqual(["screenshots/a.png"]);
  expect(finding.description).toBe("Also happens on Safari, not Chrome.");
  expect(parsed(root).evidenceWarnings).toEqual([]);
});

test("source_report uses the dogfood-output form for a dogfood worktree", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "dogfood-parse-"));
  const root = join(directory, "dogfood-output/20261231T000000Z");
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(join(root, "report.md"), "## Findings\n\n### ISSUE-001: a\nSeverity: Low\n");
  expect(parsed(root).findings[0].source_report).toBe("dogfood-output/20261231T000000Z/report.md");
});
