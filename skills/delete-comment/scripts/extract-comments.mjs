#!/usr/bin/env node
// Lists TS/JS comments of one committed revision as JSON facts. Read-only.
// Usage: extract-comments.mjs [--ref <rev>] [--direct] [--exclude <path>]... [<scope>]
// Exit codes: 0 listed (a failed comment scan is in `failed`, a failed syntax diagnosis
// is the file's `diagnosisError`), 1 git failure,
// 2 bad arguments or a missing command.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";

const LANGUAGES = {
  ".ts": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".tsx": "Tsx",
  ".js": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".jsx": "JavaScript",
};

const stop = (code, message) => {
  process.stderr.write(`extract-comments: ${message}\n`);
  process.exit(code);
};

const run = (command, args, input, onFailure = (message) => stop(1, message)) => {
  const result = spawnSync(command, args, { input, maxBuffer: 256 * 1024 * 1024 });
  if (result.error?.code === "ENOENT") stop(2, `${command} がありません`);
  if (result.status !== 0)
    return onFailure(`${command} が失敗しました: ${result.stderr ?? result.error}`);
  return result.stdout.toString("utf-8");
};

let options;
try {
  options = parseArgs({
    allowPositionals: true,
    options: {
      ref: { type: "string" },
      direct: { type: "boolean" },
      exclude: { type: "string", multiple: true },
    },
  });
  if (options.positionals.length > 1) throw new Error("対象パスは 1 つです");
} catch (error) {
  stop(2, error.message);
}
const { ref = "HEAD", direct = false, exclude = [] } = options.values;
const scope = options.positionals[0] ?? ".";

const parser = run("ast-grep", ["--version"]).trim();
const top = run("git", ["rev-parse", "--show-toplevel"]).trim();
const git = (...args) => run("git", ["-C", top, "--literal-pathspecs", ...args]);
const revision = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
const entries = git("ls-tree", "-r", "-z", "--full-tree", revision, "--", scope)
  .split("\0")
  .filter(Boolean)
  .map((entry) => {
    const tab = entry.indexOf("\t");
    const [mode, , blob] = entry.slice(0, tab).split(" ");
    return { mode, blob, path: entry.slice(tab + 1) };
  });

const prefix = path.posix.normalize(scope).replace(/\/$/, "");
const inside = (file, directory) => file === directory || file.startsWith(`${directory}/`);
const isDirect = (file) =>
  !direct || file === prefix || !(prefix === "." ? file : file.slice(prefix.length + 1)).includes("/");

const scan = (language, kind, source) =>
  run(
    "ast-grep",
    [
      "scan",
      "--stdin",
      "--json=stream",
      "--inline-rules",
      `{id: x, language: ${language}, severity: hint, rule: {kind: ${kind}}}`,
    ],
    source,
    (message) => {
      throw new Error(message.replace(/^.*?が失敗しました: /u, "").trim());
    },
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const report = {
  revision,
  scope,
  parser,
  totals: { files: 0, comments: 0, commentLines: 0 },
  files: [],
  unsupported: [],
  nonRegular: [],
  excluded: [],
  failed: [],
};
const excluded = exclude.map((item) => path.posix.normalize(item).replace(/\/$/, ""));
for (const entry of entries) {
  if (!isDirect(entry.path)) continue;
  if (excluded.some((item) => item === "." || inside(entry.path, item))) {
    report.excluded.push(entry.path);
    continue;
  }
  if (entry.mode !== "100644" && entry.mode !== "100755") {
    report.nonRegular.push(entry.path);
    continue;
  }
  const language = LANGUAGES[path.extname(entry.path)];
  if (!language) {
    report.unsupported.push(entry.path);
    continue;
  }
  const source = git("cat-file", "blob", entry.blob);
  let comments;
  try {
    comments = scan(language, "comment", source).map((match) => ({
      line: match.range.start.line + 1,
      endLine: match.range.end.line + 1,
      text: match.text,
    }));
  } catch (error) {
    report.failed.push({ path: entry.path, reason: error.message });
    continue;
  }
  let syntaxErrorNodes = null;
  let diagnosisError = null;
  try {
    syntaxErrorNodes = scan(language, "ERROR", source).length;
  } catch (error) {
    diagnosisError = error.message;
  }
  const lines = new Set();
  for (const { line, endLine } of comments)
    for (let number = line; number <= endLine; number += 1) lines.add(number);
  report.files.push({
    path: entry.path,
    language,
    syntaxErrorNodes,
    diagnosisError,
    astGrepIgnore: source.includes("ast-grep-ignore"),
    commentLines: lines.size,
    comments,
  });
  report.totals.files += 1;
  report.totals.comments += comments.length;
  report.totals.commentLines += lines.size;
}
console.log(JSON.stringify(report, null, 1));
