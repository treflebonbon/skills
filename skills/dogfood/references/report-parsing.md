---

metadata:
  depends_on: "skills/dogfood/SKILL.md"
  topics: "dogfood, report, parsing"
  source: "human"
---

# Report Parsing

`node <skill-dir>/scripts/parse-report.mjs <directory containing report.md>` reads a report into JSON without changing it: run and evidence status, warnings, failures, finding candidates, validated evidence paths and `evidenceWarnings`. That directory is the evidence root (`dogfood-output/<session>/`, an `attempts/<id>/` directory, or an external resumed output). Exit 1 means `report.md` is missing or empty: stop.

## Status

- `completed`: new runs may enter candidate review. `Evidence status` `partial` or `unavailable` is warning-only completion: show every warning before reviewing candidates, even with no supplementary files.
- `failed`, `running`, `retryable`: stop automatic review. Explicit `--resume` may review recorded candidates, keeping the status; it never finishes or reruns that attempt.
- `unknown` (legacy, external or contradictory header): explicit `--resume` may review its candidates; do not infer success or rewrite the source report.

Only a newly executed, completed cycle with complete evidence and no warnings counts toward the consecutive-zero condition in `SKILL.md`; reviewing saved reports never adds a cycle. WSL2 video is unsupported, not missing evidence.

## Candidates

Show every `evidenceWarnings` entry and keep the finding. `source_report` is the `dogfood-output/<session>/...` form for a dogfood worktree and absolute only outside one. Keep the `description` prose as it is; never invent a missing field. Evidence stays as paths relative to that root. For a normal dogfood worktree, render the familiar `dogfood-output/<session>/...` path; for an external resumed output, give its absolute evidence root in the Issue source section.

If `findings` is empty, report both statuses and stop before opening issues — unless the report body describes findings outside the block format below, in which case read them as candidates under the same rules. For failed, unfinished, or unknown runs, say that no findings were recorded, not that the target passed or loaded. A completed run with evidence warnings is not a clean zero-finding cycle.

## Finding Block Contract

Write appended findings in this shape (`### Finding 001:` and `### Bug 001:` are also read):

```text
### ISSUE-001: Submit button is hidden on mobile
Severity: High
Category: visual
URL: http://localhost:3000/signup
Summary: ...
Expected: ...
Actual: ...
Steps to reproduce:
1. ...
Evidence: screenshots/signup-mobile.png
Path: explore
```

- `Severity`: `Critical`, `High`, `Medium`, or `Low` (resumed P0/P1/P2/P3 are read as those four).
- `Category`: `visual`, `functional`, `ux`, `content`, `perf`, `console`, `network`, or `a11y`.
- `Evidence`: comma-separated paths relative to that root. Root reports refer to `attempts/<id>/...`; a report inside an attempt refers to its own directory.
- `Path`: `runner` (default) or `explore`. Missing required exploration evidence (see `exploration.md`) makes `Evidence status: partial` with a warning.

Annotation-generated blocks use the same contract: each rectangle defaults to `Medium` / `visual`, uses its frame URL, keeps the full comment, coordinates and viewport in `Actual`, and cites the annotated PNG, ARIA snapshot and `annotations/response.json`. Overall feedback without a rectangle is one candidate; an empty submission creates none.
