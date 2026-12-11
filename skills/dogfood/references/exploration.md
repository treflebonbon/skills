---

metadata:
  depends_on: "skills/dogfood/SKILL.md"
  topics: "dogfood, exploration, internal-browser"
  source: "human"
---

# Exploration Path

The runner inspects only the target's initial page. The exploration path covers what it cannot: navigation and interaction. It is non-deterministic, so it is opt-in (`--explore`); the streak rule is in `SKILL.md`.

## Browser selection

Use the internal browser of the runtime you are running in. Decide by which tool is actually available, not by guessing the product:

1. An internal browser (Orca ADE, Claude Desktop, ChatGPT Desktop). Required capabilities: open a URL, interact with the page, take a screenshot, read console messages. Orca: follow the `orca-cli` skill's browser commands.
2. Otherwise `playwright-cli` (load the official third-party skill).
3. Neither available: stop and say so. Never fall back to an unverified browser.

Product-specific procedures are added here only after they are verified. Claude Desktop and ChatGPT Desktop are unverified, so use the capabilities above and nothing more.

## Evidence

Per visited page, collect into `explore/` under the evidence root (`explore/NN-<slug>.png`, `explore/console.log`, `explore/urls.txt`) and list each file under `Collected evidence` in `report.md`:

- Screenshot
- Console errors
- Visited URL

Network logs and video are optional, only when the browser supports them. If a required item cannot be collected, set `Evidence status: partial` and add a warning. Do not invent evidence.

## Rules

- Append findings to the same `report.md` with `Path: explore`, using the finding block contract in [report-parsing.md](report-parsing.md).
- Follow the sign-in and destructive-control guardrails in `SKILL.md`.
