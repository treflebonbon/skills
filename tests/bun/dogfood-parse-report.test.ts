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
  // Two URL lines: neither is chosen; the raw block keeps both.
  expect(finding.url).toBe(null);
  expect(finding.warnings.join()).toContain("url");
  expect(finding.repro_steps).toEqual(["\`\`\`sh", "# start server", "\`\`\`"]);
  expect(finding.actual).toBe("boom\nURL: http://from-log");
  expect(finding.evidence).toEqual(["screenshots/a.png"]);
  expect(finding.description).toBe("Also happens on Safari, not Chrome.");
  expect(parsed(root).evidenceWarnings).toEqual([]);
});

const header =
  "# Playwright Dogfood Report\n\nRun status: completed\nEvidence status: complete\n\n";

test("body text never becomes the header status, and conflicting statuses are unknown", () => {
  const body = parsed(
    output("### Finding 001: 本文\nRun status: completed\nEvidence status: complete\n"),
  );
  expect([body.runStatus, body.evidenceStatus]).toEqual(["unknown", "unknown"]);
  for (const report of [
    "Run status: completed\nEvidence status: complete\nEvidence status: partial\n## Findings\n",
    "Run status: completed\n## Findings\n",
  ])
    expect(parsed(output(report)).runStatus).toBe("unknown");
});

test("a published multi-line annotation stays whole in Actual", async () => {
  const { DogfoodResult } = await import("../../skills/dogfood/references/dogfood-result.mjs");
  const directory = fs.mkdtempSync(join(tmpdir(), "dogfood-parse-"));
  const result = await DogfoodResult.start({
    output: join(directory, "out"),
    target: "about:blank",
  });
  result.inspectionCompleted = true;
  fs.writeFileSync(join(result.attemptDir, "a.png"), "png");
  await result.retainFile("a.png");
  const comment = "項目欄\nExpected: 空欄\n\n```\n### ISSUE-002: 例\nEvidence: x.png\n\n補足";
  const actual = `Comment: ${comment}\nCoordinates: x=1, y=2, width=3, height=4\nViewport: 10x20`;
  for (const title of ["一つ目", "二つ目"])
    result.findings.push({
      title,
      category: "visual",
      severity: "Medium",
      summary: "例",
      actual,
      evidence: ["a.png"],
    });
  await result.publish("completed");
  for (const root of [result.outputRoot, result.attemptDir]) {
    const out = parsed(root);
    expect(
      out.findings.map((f: any) => [f.title, f.actual, f.expected, f.evidence.length]),
    ).toEqual([
      ["一つ目", actual, null, 1],
      ["二つ目", actual, null, 1],
    ]);
    expect(out.evidenceWarnings).toEqual([]);
  }
});

test("fences of either marker hide examples, and an unclosed fence is reported", () => {
  const out = parsed(
    output(
      `${header}## Findings\n\n~~~~md\n~~~\n### Finding 001: 例\nSeverity: P0\n~~~~\n\n### Finding 002: 本物\nSeverity: Low\n`,
    ),
  );
  expect(out.findings.map((f: any) => f.id)).toEqual(["Finding 002"]);
  const open = parsed(output(`${header}## Findings\n\n\`\`\`\n### Finding 001: 例\n`));
  expect(open.findings).toEqual([]);
  expect(open.parseWarnings.join()).toContain("閉じていないコードフェンス");
});

test("a paragraph after a blank line is not merged into a field", () => {
  const [finding] = parsed(
    output(`${header}## Findings\n\n### Finding 001: a\nSummary: 要約\n\n補足の段落です。\n`),
  ).findings;
  expect([finding.summary, finding.description]).toEqual(["要約", "補足の段落です。"]);
  expect(finding.raw).toContain("補足の段落です。");
});

test("evidence resolves like the OS does and keeps names with commas and brackets", () => {
  const root = output(
    `${header}## Findings\n\n### Finding 001: a\nEvidence: [図](図(1).png), a,b.png, way/../other\n`,
  );
  const outside = join(root, "..", "elsewhere");
  fs.mkdirSync(join(outside, "dir"), { recursive: true });
  fs.writeFileSync(join(outside, "other"), "out");
  fs.writeFileSync(join(root, "other"), "in");
  fs.symlinkSync(join(outside, "dir"), join(root, "way"));
  for (const name of ["図(1).png", "a,b.png"]) fs.writeFileSync(join(root, name), "x");
  const out = parsed(root);
  expect(out.findings[0].evidence).toEqual(["図(1).png", "a,b.png"]);
  expect(out.evidenceWarnings).toEqual([
    { entry: "way/../other", reason: "outside the evidence root" },
  ]);
});

test("free text without the heading shape is only warned about", () => {
  const out = parsed(output(`${header}## Findings\n\nThe submit button is hidden.\n`));
  expect(out.findings).toEqual([]);
  expect(out.parseWarnings.join()).toContain("見出し形式でない本文");
  expect(parsed(output(`${header}## Findings\n\nNo findings recorded.\n`)).parseWarnings).toEqual(
    [],
  );
});

test("a hand-written finding in the documented shape is not read as a runner block", () => {
  const { findings } = parsed(
    output(`${header}## Findings

### ISSUE-001: a
Severity: High
Category: visual
URL: http://localhost/x
Summary: s
Expected: e
Actual: a
Steps to reproduce:
1. one
Evidence: screenshots/a.png
Path: explore

### Finding 002: b
Severity: Low
Evidence: screenshots/a.png
`),
  );
  expect(findings.map((f: any) => f.id)).toEqual(["ISSUE-001", "Finding 002"]);
  const [first] = findings;
  expect([first.summary, first.expected, first.actual, first.repro_steps, first.path]).toEqual([
    "s",
    "e",
    "a",
    ["one"],
    "explore",
  ]);
});

test("field-like lines inside a runner-shaped Actual are kept and warned about", () => {
  const [finding] = parsed(
    output(`${header}## Findings

### ISSUE-001: a
Severity: High
Category: visual
URL: http://localhost/x
Summary: s
Actual: a
Steps to reproduce:
1. one
Evidence: screenshots/a.png
`),
  ).findings;
  expect(finding.actual).toBe("a\nSteps to reproduce:\n1. one");
  expect(finding.warnings.join()).toContain("actual");
});
