#!/usr/bin/env node
// Reads a dogfood report.md into finding candidates (JSON). Read-only.
// It never guesses: an ambiguous value is null, with a warning and the raw block.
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
const FIELD = new RegExp(
  `^(?:- )?(?:\\*\\*)?(${Object.keys(FIELDS).join("|")}):(?:\\*\\*)?[ \\t]*(.*)$`,
  "i",
);
const FINDING = /^###\s+((?:ISSUE-|Finding\s+|Bug\s+)(\d+)):\s*(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/u;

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
const report = path.join(root, "report.md");

// Header: after the title, up to the first heading of any level.
let start = lines.findIndex((line) => line.trim());
if (/^#\s/u.test(lines[start])) start += 1;
const end = lines.findIndex((line, index) => index >= start && HEADING.test(line));
const header = lines.slice(start, end === -1 ? lines.length : end);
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
const evidenceStatus = status("Evidence status", EVIDENCE_STATUSES);
let runStatus = status("Run status", RUN_STATUSES);
// Missing or inconsistent status makes the run unknown.
if (evidenceStatus === "unknown" || (runStatus === "completed" && failures.length))
  runStatus = "unknown";

const evidenceWarnings = [];
const isFile = (entry) => {
  try {
    return statSync(path.isAbsolute(entry) ? entry : `${root}/${entry}`).isFile();
  } catch {
    return false;
  }
};
// realpathSync.native resolves "link/.." as the OS does; path.resolve would fold it first.
const evidence = (entry) => {
  const raw = path.isAbsolute(entry) ? entry : `${root}/${entry}`;
  let real;
  let reason;
  try {
    real = realpathSync.native(raw);
    const within = path.relative(root, real);
    const stat = statSync(real);
    if (within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within))
      reason = "outside the evidence root";
    else if (!stat.isFile() || !stat.size) reason = "not a nonempty regular file";
  } catch {
    reason = "missing";
  }
  if (reason) {
    evidenceWarnings.push({ entry, reason });
    return;
  }
  const lexical = path.resolve(root, entry);
  try {
    if (realpathSync.native(lexical) === real) return path.relative(root, lexical);
  } catch {
    /* the folded path does not exist */
  }
  evidenceWarnings.push({ entry, reason: "shown as the resolved file" });
  return path.relative(root, real);
};
const target = (item) =>
  item.match(/^!?\[[^\]]*\]\((.*)\)$/u)?.[1] ?? item.replace(/^`(.*)`$/u, "$1");
// Split on ", " outside brackets, so link targets stay whole.
const split = (value) => {
  const items = [""];
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (!depth && char === "," && value[index + 1] === " ") items.push("");
    else items[items.length - 1] += char;
  }
  return items.map((item) => item.trim()).filter(Boolean);
};
const entries = (value) =>
  value.split("\n").flatMap((line) => {
    const item = line.trim().replace(/^[-*]\s+/u, "");
    if (!item) return [];
    const parts = split(item);
    // A name that exists as written wins over reading the line as a list.
    if (isFile(target(item))) {
      if (parts.length > 1 && parts.every((part) => isFile(target(part))))
        evidenceWarnings.push({ entry: item, reason: "reads as one file or a list; check report.md" });
      return [target(item)];
    }
    return parts.flatMap((part) => {
      const name = target(part);
      const names = name.split(",").map((piece) => piece.trim());
      return !isFile(name) && names.length > 1 && names.every(isFile) ? names : [name];
    });
  });

const parseWarnings = [];
const findings = [];
const collected = [];

// The runner writes exactly Severity, Category, URL, Summary, Actual, Evidence. Its Actual
// holds raw annotation text (headings, fences, "Name:" lines), so read it by that shape.
const runnerHead = (index, number) => {
  const match = lines[index]?.match(FINDING);
  return (
    match &&
    match[1].startsWith("ISSUE-") &&
    (number === undefined || Number(match[2]) === number) &&
    /^Severity: (Critical|High|Medium|Low)$/u.test(lines[index + 1] ?? "") &&
    lines[index + 2]?.startsWith("Category: ") &&
    lines[index + 3]?.startsWith("URL: ") &&
    lines[index + 4]?.startsWith("Summary: ") &&
    // The runner's summary is one line, so anything else in between is not its block.
    lines[index + 5]?.startsWith("Actual: ") &&
    match
  );
};
const runnerBlock = (index) => {
  const match = runnerHead(index);
  if (!match) return;
  const next = Number(match[2]) + 1;
  const actual = index + 5;
  for (let at = actual + 1; at < lines.length && !runnerHead(at, next); at += 1) {
    if (!lines[at].startsWith("Evidence: ")) continue;
    let after = at + 1;
    while (after < lines.length && !lines[after].trim()) after += 1;
    const closes =
      after === lines.length ||
      /^##\s/u.test(lines[after]) ||
      Number(lines[after].match(FINDING)?.[2]) === next;
    if (!closes) continue;
    const join = (from, to, label) =>
      [lines[from].slice(label.length), ...lines.slice(from + 1, to)].join("\n");
    return {
      end: at,
      finding: {
        id: match[1],
        title: match[3].trim(),
        fields: {
          severity: lines[index + 1].slice(10),
          category: lines[index + 2].slice(10),
          url: lines[index + 3].slice(5),
          summary: lines[index + 4].slice(9),
          actual: join(actual, at, "Actual: "),
          evidence: lines[at].slice(10),
        },
        prose: [],
        // Kept whole in Actual; said so, because it may also be a field or another finding.
        warnings: lines.slice(actual + 1, at).some((line) => FIELD.test(line) || FINDING.test(line))
          ? ["actual に項目名や指摘の見出しに読める行があります。raw を確認してください"]
          : [],
        raw: lines.slice(index, at + 1).join("\n"),
      },
    };
  }
};

let finding;
let field;
let pause = false;
let section = "";
let fence;
const close = () => {
  finding = undefined;
  field = undefined;
};
for (let index = 0; index < lines.length; index += 1) {
  const line = lines[index];
  const marker = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/u);
  const inside = Boolean(fence);
  if (!fence && marker) fence = { mark: marker[1], line: index + 1 };
  else if (
    fence &&
    marker &&
    marker[1][0] === fence.mark[0] &&
    marker[1].length >= fence.mark.length &&
    !marker[2].trim()
  )
    fence = undefined;

  if (!inside) {
    const block = runnerBlock(index);
    if (block) {
      findings.push(block.finding);
      index = block.end;
      close();
      continue;
    }
  }
  const heading = !inside && line.match(HEADING);
  if (heading && heading[1].length <= 3) {
    close();
    const match = line.match(FINDING);
    if (match) {
      finding = { id: match[1], title: match[3].trim(), fields: {}, prose: [], warnings: [], raw: line };
      findings.push(finding);
      pause = false;
    }
    if (heading[1].length === 2) section = heading[2].trim();
    continue;
  }
  if (!finding) {
    if (section === "Collected evidence") collected.push(...entries(line));
    else if (section === "Findings" && line.trim() && line.trim() !== "No findings recorded.")
      parseWarnings.push(`見出し形式でない本文があります（line ${index + 1}）: ${line.trim()}`);
    continue;
  }
  finding.raw += `\n${line}`;
  const match = !inside && line.match(FIELD);
  const name = match && FIELDS[match[1].toLowerCase()];
  if (match && !(name in finding.fields)) {
    field = name;
    pause = false;
    finding.fields[field] = match[2];
    continue;
  }
  if (match) finding.warnings.push(`${name} が 2 回あるため判断していません`);
  if (match) finding.fields[name] = { ambiguous: finding.fields[name] };
  if (!line.trim()) pause = true;
  // After a blank line, only a list or a fence clearly continues a multiline field.
  else if (
    field &&
    pause &&
    !inside &&
    !marker &&
    !/^\s*(?:[-*]|\d+[.)])\s/u.test(line)
  )
    field = undefined;
  if (field === "evidence" && line.trim() && !/^\s*[-*]\s/u.test(line)) field = undefined;
  if (field && !SINGLE_LINE.has(field) && typeof finding.fields[field] === "string")
    finding.fields[field] += `\n${line}`;
  else finding.prose.push(line);
}
if (fence)
  parseWarnings.push(
    `閉じていないコードフェンス（line ${fence.line}）があり、以降の見出しを候補にしていません`,
  );

console.log(
  JSON.stringify(
    {
      report,
      evidenceRoot: root,
      runStatus,
      evidenceStatus,
      attemptDirectory: values("Attempt directory")[0] ?? null,
      warnings,
      failures,
      parseWarnings,
      findings: findings.map(({ id, title, fields, prose, warnings: notes, raw }) => {
        const value = (name) =>
          typeof fields[name] === "string" ? fields[name].trim() || null : null;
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
          evidence: entries(value("evidence") ?? "")
            .map(evidence)
            .filter(Boolean),
          path: "path" in fields ? value("path") : "runner",
          description: prose.join("\n").trim() || null,
          warnings: notes,
          raw: raw.trimEnd(),
          evidence_root: root,
          source_report: report,
        };
      }),
      collectedEvidence: collected.map(evidence).filter(Boolean),
      evidenceWarnings,
    },
    null,
    1,
  ),
);
