#!/usr/bin/env node
// Reads a dogfood report.md into finding candidates (JSON). Read-only.
// Usage: parse-report.mjs <directory containing report.md>
// Exit codes: 0 parsed, 1 report missing or empty, 2 bad arguments.
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

const RUN_STATUSES = ["completed", "failed", "running", "retryable"];
const EVIDENCE_STATUSES = ["complete", "partial", "unavailable"];
const SEVERITIES = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
const PRIORITIES = { p0: "Critical", p1: "High", p2: "Medium", p3: "Low" };
const FIELDS = {
  severity: "severity",
  category: "category",
  url: "url",
  summary: "summary",
  expected: "expected",
  actual: "actual",
  "steps to reproduce": "steps",
  evidence: "evidence",
  path: "path",
};
const SINGLE_LINE = new Set(["severity", "category", "url", "path"]);
const FIELD = new RegExp(`^(?:- )?(?:\\*\\*)?(${Object.keys(FIELDS).join("|")}):(?:\\*\\*)?[ \\t]*(.*)$`, "i");
const FINDING = /^###\s+((?:ISSUE-|Finding\s+|Bug\s+)\d+):\s*(.*)$/;

const stop = (code, message) => {
  process.stderr.write(`parse-report: ${message}\n`);
  process.exit(code);
};

if (process.argv.length !== 3) stop(2, "usage: parse-report.mjs <output directory>");
let root;
let text;
try {
  root = realpathSync(process.argv[2]);
  text = readFileSync(path.join(root, "report.md"), "utf-8");
} catch (error) {
  stop(1, `report.md を読めません: ${error.message}`);
}
if (!text.trim()) stop(1, "report.md が空です");
const lines = text.split(/\r?\n/u);

const firstSection = lines.findIndex((line) => line.startsWith("## "));
const header = firstSection === -1 ? lines : lines.slice(0, firstSection);
const values = (name) =>
  header.filter((line) => line.startsWith(`${name}: `)).map((line) => line.slice(name.length + 2).trim());
const messages = (pattern) => {
  const found = [];
  let open = false;
  for (const line of header) {
    const match = line.match(pattern);
    if (match) found.push(match[1]);
    else if (open && line.startsWith("    ")) found[found.length - 1] += `\n${line.slice(4)}`;
    else open = false;
    if (match) open = true;
  }
  return found;
};
const status = (name, allowed) => {
  const found = [...new Set(values(name))];
  return found.length === 1 && allowed.includes(found[0]) ? found[0] : "unknown";
};

const warnings = messages(/^Warnings?: (.*)$/u);
const failures = messages(/^Failure: (.*)$/u);
let runStatus = status("Run status", RUN_STATUSES);
if (runStatus === "completed" && failures.length) runStatus = "unknown";

const evidenceWarnings = [];
const evidence = (entry) => {
  const target = path.resolve(root, entry);
  let reason;
  try {
    const within = path.relative(root, realpathSync(target));
    const stat = statSync(target);
    if (within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within))
      reason = "outside the evidence root";
    else if (!stat.isFile() || !stat.size) reason = "not a nonempty regular file";
  } catch {
    reason = "missing";
  }
  if (!reason) return path.relative(root, target);
  evidenceWarnings.push({ entry, reason });
};
const entries = (value) =>
  value
    .split(/[,\n]/u)
    .map((item) => item.trim().replace(/^[-*]\s+/u, ""))
    .map((item) => item.match(/\]\(([^)]*)\)/u)?.[1] ?? item.replaceAll("`", ""))
    .filter(Boolean);

const findings = [];
const collected = [];
let finding;
let field;
let section = "";
let fenced = false;
for (const line of lines) {
  // Inside a code fence a "#" is not a heading and "Name:" is not a field.
  const inside = fenced;
  if (/^\s*```/u.test(line)) fenced = !fenced;
  const heading = !inside && line.match(/^(#{1,3})\s+(.*)$/u);
  if (heading) {
    const match = line.match(FINDING);
    finding = match && { id: match[1], title: match[2].trim(), fields: {}, prose: [] };
    if (finding) findings.push(finding);
    if (heading[1] === "##") section = heading[2].trim();
    field = undefined;
    continue;
  }
  if (!finding) {
    if (section === "Collected evidence") collected.push(...entries(line));
    continue;
  }
  const found = !inside && line.match(FIELD);
  // The first occurrence wins: a later "URL: ..." inside Actual is quoted text.
  const match = found && !(FIELDS[found[1].toLowerCase()] in finding.fields) && found;
  // Evidence continues only as a list; prose after it belongs to the description.
  if (!match && field === "evidence" && line.trim() && !/^\s*[-*]\s/u.test(line)) field = undefined;
  if (match) {
    field = FIELDS[match[1].toLowerCase()];
    finding.fields[field] = match[2];
  } else if (field && !SINGLE_LINE.has(field)) {
    finding.fields[field] += `\n${line}`;
  } else {
    finding.prose.push(line);
  }
}

const report = path.join(root, "report.md");
// A dogfood worktree report is cited without the local home path.
const marker = report.lastIndexOf(`${path.sep}dogfood-output${path.sep}`);
const sourceReport = marker === -1 ? report : report.slice(marker + 1);
console.log(
  JSON.stringify(
    {
      report,
      evidenceRoot: root,
      runStatus,
      evidenceStatus: status("Evidence status", EVIDENCE_STATUSES),
      attemptDirectory: values("Attempt directory")[0] ?? null,
      warnings,
      failures,
      findings: findings.map(({ id, title, fields, prose }) => {
        const value = (name) => fields[name]?.trim() || null;
        const severity = value("severity")?.toLowerCase();
        return {
          id,
          title,
          severity: SEVERITIES[severity] ?? PRIORITIES[severity] ?? value("severity"),
          category: value("category"),
          url: value("url"),
          summary: value("summary"),
          expected: value("expected"),
          actual: value("actual"),
          repro_steps: (value("steps") ?? "")
            .split("\n")
            .map((step) => step.trim().replace(/^(?:\d+[.)]|[-*])\s+/u, ""))
            .filter(Boolean),
          evidence: entries(fields.evidence ?? "")
            .map(evidence)
            .filter(Boolean),
          path: value("path") ?? "runner",
          description: prose.join("\n").trim() || null,
          evidence_root: root,
          source_report: sourceReport,
        };
      }),
      collectedEvidence: collected.map(evidence).filter(Boolean),
      evidenceWarnings,
    },
    null,
    1,
  ),
);
